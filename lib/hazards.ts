import type { Mode } from "./ors";
import { circleRing, distanceToLine, type LngLat } from "./geo";

export type HazardType = "ice" | "unplowed" | "sidewalk" | "ramp" | "stuck" | "wire";

export const HAZARD_TYPES: HazardType[] = ["ice", "unplowed", "sidewalk", "ramp", "stuck", "wire"];

type HazardMeta = {
  label: string;
  hint: string;
  affects: Mode[];
  radius: number; // meters routes keep away from the pin
  ttlHours: number; // reports fade out on their own; winter hazards don't last
  icon: string; // SVG path data on a 24x24 grid, drawn as strokes
};

export const HAZARDS: Record<HazardType, HazardMeta> = {
  ice: {
    label: "Icy patch",
    hint: "Black ice or a frozen puddle on a road or sidewalk",
    affects: ["drive", "walk", "wheelchair"],
    radius: 35,
    ttlHours: 12,
    icon: "M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5",
  },
  unplowed: {
    label: "Unplowed road",
    hint: "Snow hasn't been cleared and cars are getting stuck",
    affects: ["drive"],
    radius: 60,
    ttlHours: 24,
    icon: "M2 19h20M5 19c.8-3.4 3.4-6 7-6s6.2 2.6 7 6M7 8h.01M12 5h.01M17 8h.01",
  },
  sidewalk: {
    label: "Unshoveled sidewalk",
    hint: "Deep snow or slush that's hard to walk through",
    affects: ["walk", "wheelchair"],
    radius: 40,
    ttlHours: 24,
    icon: "M7 15c-1.5 0-2.5-1.3-2.5-3S5 8 6.5 8s2 1.8 2 3.5S8.5 15 7 15zM5.5 18h3M15 11c-1.5 0-2.5-1.3-2.5-3s.5-4 2-4 2 1.8 2 3.5S16.5 11 15 11zM13.5 14h3",
  },
  ramp: {
    label: "Blocked curb ramp",
    hint: "A plow pile or ice is covering the ramp",
    affects: ["wheelchair"],
    radius: 25,
    ttlHours: 48,
    icon: "M3 18h18M3 18l9-6h9M15 4l4 4M19 4l-4 4",
  },
  stuck: {
    label: "Stuck vehicle",
    hint: "A car or truck is blocking the lane",
    affects: ["drive"],
    radius: 30,
    ttlHours: 4,
    icon: "M5 14l1.5-4.5c.3-.9 1.1-1.5 2-1.5h7c.9 0 1.7.6 2 1.5L19 14M4 14h16v4H4zM7 18v2M17 18v2",
  },
  wire: {
    label: "Downed power line",
    hint: "Stay at least 35 feet away and call 911",
    affects: ["drive", "walk", "wheelchair"],
    radius: 60,
    ttlHours: 12,
    icon: "M13 2 4 14h7l-1 8 9-12h-7l1-8z",
  },
};

export type Hazard = {
  id: string;
  type: HazardType;
  lng: number;
  lat: number;
  note?: string;
  hasPhoto: boolean;
  createdAt: number; // ms
  expiresAt: number; // ms
  confirms: number;
  simulated?: boolean; // placed by "Simulate storm", never stored
};

export function isHazardType(value: unknown): value is HazardType {
  return typeof value === "string" && (HAZARD_TYPES as string[]).includes(value);
}

export function affects(h: Hazard, mode: Mode) {
  return HAZARDS[h.type].affects.includes(mode);
}

/** Hazards for this mode that a route passes through. */
export function hazardsOnRoute(hazards: Hazard[], mode: Mode, line: LngLat[], slack = 15): Hazard[] {
  return hazards.filter(
    (h) => affects(h, mode) && distanceToLine([h.lng, h.lat], line) <= HAZARDS[h.type].radius + slack,
  );
}

/** One GeoJSON MultiPolygon covering every hazard, for the routing "avoid" option. */
export function avoidGeometry(hazards: Hazard[]) {
  return {
    type: "MultiPolygon" as const,
    coordinates: hazards.map((h) => [circleRing([h.lng, h.lat], HAZARDS[h.type].radius + 10)]),
  };
}

export function timeAgo(ms: number, now = Date.now()): string {
  const mins = Math.round((now - ms) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return hrs === 1 ? "1 hour ago" : `${hrs} hours ago`;
}
