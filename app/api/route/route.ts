import { NextResponse } from "next/server";
import { MISSING_KEY_MESSAGE, MODES, PROFILE, isLngLat, orsBase, orsKey, type Mode } from "@/lib/ors";

// POST /api/route
// body: { mode: "drive" | "walk" | "wheelchair", start: [lng, lat], end: [lng, lat], avoid?: GeoJSON Polygon | MultiPolygon }
// `avoid` is where hazard reports (icy patches, buried curb ramps...) will plug in later.

type RouteRequest = {
  mode?: unknown;
  start?: unknown;
  end?: unknown;
  avoid?: unknown;
};

type OrsStep = { instruction: string; distance: number; duration: number };

function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function isAvoidGeometry(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const g = value as { type?: unknown; coordinates?: unknown };
  return (g.type === "Polygon" || g.type === "MultiPolygon") && Array.isArray(g.coordinates);
}

// Turn ORS error codes into something a person can act on
function friendlyError(mode: Mode, code: number | undefined, fallback: string): string {
  const way = mode === "drive" ? "road" : mode === "walk" ? "sidewalk or path" : "wheelchair-accessible path";
  switch (code) {
    case 2010:
      return `One of your points isn't close to a ${way}. Move it closer to a street and try again.`;
    case 2009:
      return `No ${mode === "drive" ? "driving" : mode === "walk" ? "walking" : "wheelchair"} route connects these two points. Try moving them or switching modes.`;
    case 2004:
      return "These points are too far apart for this mode. Pick points closer together.";
    default:
      return fallback;
  }
}

export async function POST(req: Request) {
  const key = orsKey();
  if (!key) return fail(MISSING_KEY_MESSAGE, 500);

  let body: RouteRequest;
  try {
    body = await req.json();
  } catch {
    return fail("Send the route request as JSON.");
  }

  const mode = body.mode as Mode;
  if (!MODES.includes(mode)) return fail("Choose drive, walk or wheelchair.");
  if (!isLngLat(body.start) || !isLngLat(body.end)) return fail("Set both a start and a destination.");
  if (body.avoid !== undefined && !isAvoidGeometry(body.avoid)) {
    return fail("Areas to avoid must be a GeoJSON Polygon or MultiPolygon.");
  }

  const options: Record<string, unknown> = {};
  if (mode === "wheelchair") options.avoid_features = ["steps"];
  if (body.avoid) options.avoid_polygons = body.avoid;

  const payload: Record<string, unknown> = {
    coordinates: [body.start, body.end],
    instructions: true,
  };
  if (Object.keys(options).length > 0) payload.options = options;

  let res: Response;
  try {
    res = await fetch(`${orsBase()}/v2/directions/${PROFILE[mode]}/geojson`, {
      method: "POST",
      headers: {
        Authorization: key,
        "Content-Type": "application/json",
        Accept: "application/json, application/geo+json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  } catch {
    return fail("Couldn't reach the routing service. Check your internet connection and try again.", 502);
  }

  const data = await res.json().catch(() => null);

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      return fail("The routing service rejected the API key. Check ORS_API_KEY in .env.local.", 502);
    }
    if (res.status === 429) {
      return fail("Too many route requests in a short time. Wait a minute and try again.", 429);
    }
    const code: number | undefined = data?.error?.code;
    const message: string = data?.error?.message || "The routing service couldn't build this route.";
    return fail(friendlyError(mode, code, message), 422);
  }

  const feature = data?.features?.[0];
  if (!feature?.geometry) return fail(friendlyError(mode, 2009, "No route found."), 422);

  const summary = feature.properties?.summary ?? {};
  const steps: OrsStep[] = (feature.properties?.segments ?? []).flatMap(
    (segment: { steps?: OrsStep[] }) =>
      (segment.steps ?? []).map((s) => ({
        instruction: s.instruction,
        distance: s.distance,
        duration: s.duration,
      })),
  );

  return NextResponse.json({
    mode,
    geometry: feature.geometry, // GeoJSON LineString, [lng, lat] pairs
    distance: summary.distance ?? 0, // meters
    duration: summary.duration ?? 0, // seconds
    steps,
  });
}
