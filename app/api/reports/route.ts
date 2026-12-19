import { NextResponse } from "next/server";
import { isHazardType } from "@/lib/hazards";
import { createReport, listReports, storageMode } from "@/lib/store";

export const dynamic = "force-dynamic";

const MAX_PHOTO_CHARS = 600_000; // ~450 KB image; the app shrinks photos before sending
const MAX_NOTE = 140;

// Light per-visitor limit so one person can't flood the map
const recent = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now();
  const times = (recent.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  times.push(now);
  recent.set(ip, times);
  return times.length > 20;
}

// GET /api/reports?bbox=minLng,minLat,maxLng,maxLat
export async function GET(req: Request) {
  const bboxParam = new URL(req.url).searchParams.get("bbox");
  const bbox = bboxParam?.split(",").map(Number);
  try {
    let reports = await listReports();
    if (bbox && bbox.length === 4 && bbox.every(Number.isFinite)) {
      const [minLng, minLat, maxLng, maxLat] = bbox;
      reports = reports.filter((r) => r.lng >= minLng && r.lng <= maxLng && r.lat >= minLat && r.lat <= maxLat);
    }
    return NextResponse.json({ reports, storage: storageMode() });
  } catch {
    return NextResponse.json({ error: "Couldn't load hazard reports." }, { status: 502 });
  }
}

// POST /api/reports  { type, lng, lat, note?, photo? (data:image/jpeg;base64,...) }
export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (tooMany(ip)) {
    return NextResponse.json({ error: "You've posted a lot of reports. Wait a few minutes and try again." }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send the report as JSON." }, { status: 400 });
  }

  const { type, lng, lat, note, photo } = body;
  if (!isHazardType(type)) return NextResponse.json({ error: "Choose what kind of hazard it is." }, { status: 400 });
  if (typeof lng !== "number" || typeof lat !== "number" || Math.abs(lng) > 180 || Math.abs(lat) > 90) {
    return NextResponse.json({ error: "Tap the map where the hazard is." }, { status: 400 });
  }
  if (note !== undefined && (typeof note !== "string" || note.length > MAX_NOTE)) {
    return NextResponse.json({ error: `Keep the note under ${MAX_NOTE} characters.` }, { status: 400 });
  }
  if (
    photo !== undefined &&
    (typeof photo !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(photo) || photo.length > MAX_PHOTO_CHARS)
  ) {
    return NextResponse.json({ error: "That photo is too large or isn't an image. Try another one." }, { status: 400 });
  }

  try {
    const report = await createReport({
      type,
      lng,
      lat,
      note: typeof note === "string" ? note.trim().slice(0, MAX_NOTE) : undefined,
      photo: typeof photo === "string" ? photo : undefined,
    });
    return NextResponse.json({ report }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Couldn't save the report. Try again in a moment." }, { status: 502 });
  }
}
