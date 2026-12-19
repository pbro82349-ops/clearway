import type { Mode } from "./ors";

export type { Mode };

export type Place = {
  label: string;
  lng: number;
  lat: number;
};

export type RouteResult = {
  mode: Mode;
  geometry: { type: "LineString"; coordinates: [number, number][] };
  distance: number; // meters
  duration: number; // seconds
  steps: { instruction: string; distance: number; duration: number }[];
};

// Chicago: snowy city for demos
export const DEFAULT_CENTER: [number, number] = [41.8818, -87.6298]; // [lat, lng]

export const MODE_LABEL: Record<Mode, string> = {
  drive: "Drive",
  walk: "Walk",
  wheelchair: "Wheelchair",
};

export function formatDistance(meters: number): string {
  const miles = meters / 1609.344;
  if (miles < 0.1) return `${Math.round(meters * 3.28084)} ft`;
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.max(1, Math.round(seconds / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}
