// Hazard report storage (server only).
// With Upstash Redis env vars set (free tier, or Vercel's Upstash integration), reports are shared
// by everyone and survive restarts. Without them, reports live in server memory: fine for local dev.

import { HAZARDS, type Hazard, type HazardType } from "./hazards";

const REPORTS_KEY = "clearway:reports";
const photoKey = (id: string) => `clearway:photo:${id}`;

type Stored = Hazard;

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis<T = unknown>(command: (string | number)[]): Promise<T> {
  const cfg = redisConfig()!;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok || data.error) throw new Error(data.error || `Redis error ${res.status}`);
  return data.result as T;
}

// In-memory fallback, kept on globalThis so dev hot reloads don't wipe it
type Memory = { reports: Map<string, Stored>; photos: Map<string, { data: string; expiresAt: number }> };
const g = globalThis as unknown as { __clearwayMemory?: Memory };
const memory: Memory = (g.__clearwayMemory ??= { reports: new Map(), photos: new Map() });

export function storageMode(): "redis" | "memory" {
  return redisConfig() ? "redis" : "memory";
}

export async function listReports(): Promise<Hazard[]> {
  const now = Date.now();
  let all: Stored[];
  if (redisConfig()) {
    const flat = await redis<string[] | null>(["HGETALL", REPORTS_KEY]);
    all = [];
    for (let i = 1; flat && i < flat.length; i += 2) {
      try {
        all.push(JSON.parse(flat[i]));
      } catch {
        /* skip a corrupt entry */
      }
    }
    const expired = all.filter((r) => r.expiresAt <= now).map((r) => r.id);
    if (expired.length) await redis(["HDEL", REPORTS_KEY, ...expired]).catch(() => {});
  } else {
    all = [...memory.reports.values()];
    for (const r of all) if (r.expiresAt <= now) memory.reports.delete(r.id);
  }
  return all.filter((r) => r.expiresAt > now);
}

export async function getReport(id: string): Promise<Hazard | null> {
  if (redisConfig()) {
    const raw = await redis<string | null>(["HGET", REPORTS_KEY, id]);
    const r: Hazard | null = raw ? JSON.parse(raw) : null;
    return r && r.expiresAt > Date.now() ? r : null;
  }
  const r = memory.reports.get(id);
  return r && r.expiresAt > Date.now() ? r : null;
}

async function save(r: Hazard) {
  if (redisConfig()) await redis(["HSET", REPORTS_KEY, r.id, JSON.stringify(r)]);
  else memory.reports.set(r.id, r as Stored);
}

export async function createReport(input: {
  type: HazardType;
  lng: number;
  lat: number;
  note?: string;
  photo?: string; // data URL
}): Promise<Hazard> {
  const now = Date.now();
  const id = crypto.randomUUID().slice(0, 12);
  const ttlMs = HAZARDS[input.type].ttlHours * 3600_000;
  const report: Hazard = {
    id,
    type: input.type,
    lng: +input.lng.toFixed(6),
    lat: +input.lat.toFixed(6),
    note: input.note || undefined,
    hasPhoto: Boolean(input.photo),
    createdAt: now,
    expiresAt: now + ttlMs,
    confirms: 0,
  };
  if (input.photo) {
    if (redisConfig()) await redis(["SET", photoKey(id), input.photo, "PX", ttlMs + 3600_000]);
    else memory.photos.set(id, { data: input.photo, expiresAt: report.expiresAt });
  }
  await save(report);
  return report;
}

/** "Still there": counts the confirmation and keeps the report alive longer. */
export async function confirmReport(id: string): Promise<Hazard | null> {
  const r = await getReport(id);
  if (!r) return null;
  const ttlMs = HAZARDS[r.type].ttlHours * 3600_000;
  r.confirms += 1;
  r.expiresAt = Math.max(r.expiresAt, Date.now() + ttlMs);
  await save(r);
  return r;
}

export async function removeReport(id: string): Promise<void> {
  if (redisConfig()) {
    await redis(["HDEL", REPORTS_KEY, id]);
    await redis(["DEL", photoKey(id)]).catch(() => {});
  } else {
    memory.reports.delete(id);
    memory.photos.delete(id);
  }
}

/** "It's cleared": removes the report unless several people recently said it's still there. */
export async function clearReport(id: string): Promise<{ removed: boolean; report: Hazard | null }> {
  const r = await getReport(id);
  if (!r) return { removed: true, report: null };
  if (r.confirms <= 1) {
    await removeReport(id);
    return { removed: true, report: null };
  }
  r.confirms -= 1;
  await save(r);
  return { removed: false, report: r };
}

export async function getPhoto(id: string): Promise<string | null> {
  if (redisConfig()) return redis<string | null>(["GET", photoKey(id)]);
  const p = memory.photos.get(id);
  return p && p.expiresAt > Date.now() ? p.data : null;
}
