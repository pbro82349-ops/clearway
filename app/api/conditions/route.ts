import { NextResponse } from "next/server";
import type { Conditions } from "@/lib/ice";
import { getConditions } from "@/lib/conditionsCore";

export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; data: Conditions }>();
const TEN_MIN = 10 * 60_000;

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: "Conditions need a lat and lng." }, { status: 400 });
  }

  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TEN_MIN) return NextResponse.json(hit.data);

  try {
    const data = await getConditions(lat, lng);
    cache.set(key, { at: Date.now(), data });
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: "Live weather isn't available right now." }, { status: 502 });
  }
}
