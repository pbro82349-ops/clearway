// Static demo mode (GitHub Pages).
// GitHub Pages can't run the app's server routes, so when NEXT_PUBLIC_STATIC_DEMO=1 this file answers
// the app's /api/... requests right in the browser, using free services that need no API key:
//   routing:  routing.openstreetmap.de (OSRM, OpenStreetMap data)
//   search:   photon.komoot.io (OpenStreetMap data)
//   weather:  Open-Meteo + National Weather Service (same as the full app)
//   reports:  saved in this browser only (localStorage), so each visitor sees their own
// Wheelchair routes use walking paths here; the full app uses a true wheelchair profile that skips stairs.

import { getConditions } from "./conditionsCore";
import { distanceToLine, type LngLat } from "./geo";
import { HAZARDS, isHazardType, type Hazard } from "./hazards";
import type { Mode } from "./ors";

export const STATIC_DEMO = process.env.NEXT_PUBLIC_STATIC_DEMO === "1";

const OSRM: Record<Mode, string> = {
  drive: "https://routing.openstreetmap.de/routed-car/route/v1/driving",
  walk: "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
  wheelchair: "https://routing.openstreetmap.de/routed-foot/route/v1/foot",
};
const PHOTON = "https://photon.komoot.io";
const KEY = "clearway-demo-reports";

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });

// ---------- Reports (this browser only) ----------
type StoredReport = Hazard & { photo?: string };

function load(): StoredReport[] {
  try {
    const all: StoredReport[] = JSON.parse(localStorage.getItem(KEY) || "[]");
    return all.filter((r) => r.expiresAt > Date.now());
  } catch {
    return [];
  }
}
function store(all: StoredReport[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: reports just won't persist */
  }
}
const publicReport = ({ photo: _photo, ...r }: StoredReport): Hazard => r;

export function demoPhoto(id: string): string | null {
  return load().find((r) => r.id === id)?.photo ?? null;
}

// ---------- Routing ----------
type OsrmStep = {
  distance: number;
  duration: number;
  name: string;
  maneuver: { type: string; modifier?: string };
};
type OsrmRoute = {
  distance: number;
  duration: number;
  geometry: { type: "LineString"; coordinates: LngLat[] };
  legs: { steps: OsrmStep[] }[];
};

function instruction(s: OsrmStep): string {
  const road = s.name ? ` onto ${s.name}` : "";
  const dir = s.maneuver.modifier ?? "";
  switch (s.maneuver.type) {
    case "depart":
      return s.name ? `Head ${dir || "out"} on ${s.name}` : "Start";
    case "arrive":
      return "Arrive at your destination";
    case "turn":
    case "end of road":
      return dir === "straight" ? `Continue${road}` : `Turn ${dir}${road}`;
    case "new name":
    case "continue":
      return `Continue${road}`;
    case "merge":
      return `Merge${road}`;
    case "on ramp":
      return `Take the ramp${road}`;
    case "off ramp":
      return `Take the exit${road}`;
    case "fork":
      return `Keep ${dir}${road}`;
    case "roundabout":
    case "rotary":
      return `Go through the roundabout${road}`;
    default:
      return dir ? `Go ${dir}${road}` : `Continue${road}`;
  }
}

async function osrm(mode: Mode, points: LngLat[]): Promise<OsrmRoute | null> {
  const coords = points.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(";");
  const res = await fetch(`${OSRM[mode]}/${coords}?overview=full&geometries=geojson&steps=true`);
  if (!res.ok) throw new Error(res.status === 429 ? "busy" : "down");
  const data = await res.json();
  return data.code === "Ok" && data.routes?.[0] ? data.routes[0] : null;
}

type Circle = { center: LngLat; radius: number };

// Rebuild the hazard circles from the avoid polygons the page sends
function circlesFrom(avoid: unknown): Circle[] {
  const g = avoid as { type?: string; coordinates?: LngLat[][][] } | undefined;
  if (!g || g.type !== "MultiPolygon" || !Array.isArray(g.coordinates)) return [];
  return g.coordinates.map(([ring]) => {
    const pts = ring.slice(0, -1);
    const center: LngLat = [
      pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length,
    ];
    const dLat = (pts[0] ? Math.abs(pts[Math.floor(pts.length / 4)][1] - center[1]) : 0) * 111_320;
    return { center, radius: Math.max(dLat, 20) };
  });
}

const hits = (r: OsrmRoute, circles: Circle[]) =>
  circles.filter((c) => distanceToLine(c.center, r.geometry.coordinates) <= c.radius).length;

// OSRM can't "avoid an area", so try detours through points beside each hazard and keep the best one
async function routeAvoiding(mode: Mode, start: LngLat, end: LngLat, circles: Circle[]): Promise<OsrmRoute | null> {
  const plain = await osrm(mode, [start, end]);
  if (!plain || circles.length === 0 || hits(plain, circles) === 0) return plain;

  const blocking = circles.filter((c) => distanceToLine(c.center, plain.geometry.coordinates) <= c.radius);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const len = Math.hypot(dx, dy) || 1;
  const perp: LngLat = [-dy / len, dx / len];

  let best: OsrmRoute | null = null;
  let bestScore = Infinity;
  for (const offsetM of [250, 500, 900]) {
    const tries: LngLat[][] = [];
    for (const side of [1, -1]) {
      const vias = blocking.map((c): LngLat => {
        const deg = (offsetM + c.radius) / 111_320;
        return [c.center[0] + (perp[0] * deg * side) / Math.cos((c.center[1] * Math.PI) / 180), c.center[1] + perp[1] * deg * side];
      });
      // Visit detour points in order along the trip
      vias.sort((a, b) => (a[0] - start[0]) * dx + (a[1] - start[1]) * dy - ((b[0] - start[0]) * dx + (b[1] - start[1]) * dy));
      tries.push([start, ...vias, end]);
    }
    const results = await Promise.all(tries.map((pts) => osrm(mode, pts).catch(() => null)));
    for (const r of results) {
      if (!r) continue;
      const score = hits(r, circles) * 1e6 + r.duration;
      if (score < bestScore) {
        best = r;
        bestScore = score;
      }
    }
    if (best && hits(best, circles) === 0) return best;
  }
  return best && hits(best, circles) < hits(plain, circles) ? best : plain;
}

async function handleRoute(body: { mode: Mode; start: LngLat; end: LngLat; avoid?: unknown }) {
  const { mode, start, end } = body;
  if (!start || !end) return json({ error: "Set both a start and a destination." }, 400);
  try {
    const r = await routeAvoiding(mode, start, end, circlesFrom(body.avoid));
    if (!r) return json({ error: "No route connects these two points. Try moving them or switching modes." }, 422);
    const steps = r.legs
      .flatMap((l) => l.steps)
      .filter((s, i, all) => !(s.maneuver.type === "arrive" && i < all.length - 1)) // drop arrivals at detour points
      .map((s) => ({ instruction: instruction(s), distance: s.distance, duration: s.duration }));
    // Walking pace for wheelchair users is a bit slower
    const duration = mode === "wheelchair" ? r.duration * 1.15 : r.duration;
    return json({ mode, geometry: r.geometry, distance: r.distance, duration, steps });
  } catch (e) {
    return json(
      {
        error:
          (e as Error).message === "busy"
            ? "The free demo routing server is busy. Wait a moment and try again."
            : "Couldn't reach the routing service. Check your internet connection and try again.",
      },
      502,
    );
  }
}

// ---------- Address search ----------
type PhotonFeature = { geometry: { coordinates: LngLat }; properties: Record<string, string | undefined> };

function label(p: PhotonFeature["properties"]): string {
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  return [p.name, street && street !== p.name ? street : "", p.city, p.state].filter(Boolean).join(", ") || "Dropped pin";
}

async function handleGeocode(params: URLSearchParams) {
  const lat = params.get("lat");
  const lng = params.get("lng");
  try {
    if (params.get("reverse") === "1") {
      const res = await fetch(`${PHOTON}/reverse?lat=${lat}&lon=${lng}&limit=1`);
      const f: PhotonFeature | undefined = (await res.json()).features?.[0];
      const places = f ? [{ label: label(f.properties), lng: Number(lng), lat: Number(lat) }] : [];
      return json({ type: "FeatureCollection", features: [], places });
    }
    const q = params.get("q")?.trim() ?? "";
    if (q.length < 3) return json({ places: [] });
    const res = await fetch(`${PHOTON}/api?q=${encodeURIComponent(q)}&limit=5&lat=${lat}&lon=${lng}`);
    const features: PhotonFeature[] = (await res.json()).features ?? [];
    const places = features.map((f) => ({ label: label(f.properties), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
    return json({ places });
  } catch {
    return json({ error: "Address search isn't responding. Try again, or click the map instead." }, 502);
  }
}

// ---------- Router ----------
async function handle(url: URL, init?: RequestInit): Promise<Response> {
  const path = url.pathname.replace(/^.*?\/api\//, "/api/");
  const body = init?.body ? JSON.parse(String(init.body)) : {};

  if (path === "/api/route") return handleRoute(body);
  if (path === "/api/geocode") return handleGeocode(url.searchParams);

  if (path === "/api/conditions") {
    try {
      return json(await getConditions(Number(url.searchParams.get("lat")), Number(url.searchParams.get("lng"))));
    } catch {
      return json({ error: "Live weather isn't available right now." }, 502);
    }
  }

  if (path === "/api/reports" && (init?.method ?? "GET") === "GET") {
    return json({ reports: load().map(publicReport), storage: "browser" });
  }

  if (path === "/api/reports") {
    if (!isHazardType(body.type)) return json({ error: "Choose what kind of hazard it is." }, 400);
    const now = Date.now();
    const report: StoredReport = {
      id: Math.random().toString(36).slice(2, 14),
      type: body.type,
      lng: +Number(body.lng).toFixed(6),
      lat: +Number(body.lat).toFixed(6),
      note: body.note || undefined,
      hasPhoto: Boolean(body.photo),
      photo: body.photo,
      createdAt: now,
      expiresAt: now + HAZARDS[body.type as keyof typeof HAZARDS].ttlHours * 3600_000,
      confirms: 0,
    };
    store([...load(), report]);
    return json({ report: publicReport(report) }, 201);
  }

  const m = path.match(/^\/api\/reports\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const all = load();
    const r = all.find((x) => x.id === id);
    if (!r) return body.action === "clear" ? json({ removed: true, report: null }) : json({ error: "This report has already expired." }, 404);
    if (body.action === "confirm") {
      r.confirms += 1;
      r.expiresAt = Math.max(r.expiresAt, Date.now() + HAZARDS[r.type].ttlHours * 3600_000);
      store(all);
      return json({ report: publicReport(r) });
    }
    if (r.confirms <= 1) {
      store(all.filter((x) => x.id !== id));
      return json({ removed: true, report: null });
    }
    r.confirms -= 1;
    store(all);
    return json({ removed: false, report: publicReport(r) });
  }

  return json({ error: "Not available in the demo." }, 404);
}

// Answer the app's own /api/... requests in the browser; everything else goes to the network as usual
if (STATIC_DEMO && typeof window !== "undefined") {
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin === window.location.origin && /\/api\//.test(url.pathname)) return handle(url, init);
    return realFetch(input, init);
  };
}
