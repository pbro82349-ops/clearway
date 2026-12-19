// Shared helpers for talking to OpenRouteService (ORS).
// The API key only ever lives on the server, in ORS_API_KEY.

export type Mode = "drive" | "walk" | "wheelchair";

export const MODES: Mode[] = ["drive", "walk", "wheelchair"];

// Our modes -> ORS routing profiles
export const PROFILE: Record<Mode, string> = {
  drive: "driving-car",
  walk: "foot-walking",
  wheelchair: "wheelchair",
};

export function orsBase(): string {
  // ORS_BASE_URL lets you point at a self-hosted ORS or a local mock for testing
  return (process.env.ORS_BASE_URL || "https://api.openrouteservice.org").replace(/\/$/, "");
}

export function orsKey(): string | undefined {
  const key = process.env.ORS_API_KEY?.trim();
  return key ? key : undefined;
}

export const MISSING_KEY_MESSAGE =
  "Routing isn't set up yet. Add your OpenRouteService key to .env.local as ORS_API_KEY, then restart the dev server.";

export function isLngLat(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Math.abs(value[0]) <= 180 &&
    Math.abs(value[1]) <= 90
  );
}
