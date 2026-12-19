import { NextResponse } from "next/server";
import { MISSING_KEY_MESSAGE, orsBase, orsKey } from "@/lib/ors";

// GET /api/geocode?q=wrigley field&lat=41.88&lng=-87.63   -> address suggestions near the map center
// GET /api/geocode?lat=41.88&lng=-87.63&reverse=1         -> the address at a clicked point

type Place = { label: string; lng: number; lat: number };

type OrsFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: { label?: string; name?: string };
};

function toPlaces(data: { features?: OrsFeature[] } | null): Place[] {
  return (data?.features ?? [])
    .filter((f) => Array.isArray(f.geometry?.coordinates))
    .map((f) => {
      const [lng, lat] = f.geometry!.coordinates!;
      return { label: f.properties?.label || f.properties?.name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lng, lat };
    });
}

export async function GET(req: Request) {
  const key = orsKey();
  if (!key) return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 500 });

  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  const hasPoint = Number.isFinite(lat) && Number.isFinite(lng) && params.has("lat") && params.has("lng");
  const reverse = params.get("reverse") === "1";

  let url: URL;
  if (reverse) {
    if (!hasPoint) return NextResponse.json({ error: "Reverse lookup needs lat and lng." }, { status: 400 });
    url = new URL(`${orsBase()}/geocode/reverse`);
    url.searchParams.set("point.lat", String(lat));
    url.searchParams.set("point.lon", String(lng));
    url.searchParams.set("size", "1");
  } else {
    if (q.length < 3) return NextResponse.json({ places: [] });
    url = new URL(`${orsBase()}/geocode/autocomplete`);
    url.searchParams.set("text", q.slice(0, 120));
    url.searchParams.set("boundary.country", "US");
    if (hasPoint) {
      url.searchParams.set("focus.point.lat", String(lat));
      url.searchParams.set("focus.point.lon", String(lng));
    }
  }

  // ORS accepts the key as a header or a query parameter; send both (this runs on the server, so it stays private)
  url.searchParams.set("api_key", key);

  try {
    const res = await fetch(url, {
      headers: { Authorization: key, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) {
      const status = res.status === 429 ? 429 : 502;
      const error =
        res.status === 401 || res.status === 403
          ? "The address search rejected the API key. Check ORS_API_KEY in .env.local."
          : "Address search isn't responding. Try again, or click the map instead.";
      return NextResponse.json({ error }, { status });
    }
    const places = toPlaces(await res.json().catch(() => null)).slice(0, 5);
    return NextResponse.json({ places });
  } catch {
    return NextResponse.json(
      { error: "Couldn't reach address search. Check your internet connection." },
      { status: 502 },
    );
  }
}
