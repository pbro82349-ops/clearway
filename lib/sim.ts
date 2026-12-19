// "Simulate storm": a clearly labeled demo mode, so ClearWay can be shown working
// on a clear day. Nothing here is stored or shown as a real report.

import type { Conditions } from "./ice";
import { iceRisk } from "./ice";
import { distance, lineLength, pointAlong, type LngLat } from "./geo";
import type { Hazard, HazardType } from "./hazards";
import { HAZARDS } from "./hazards";
import type { Mode } from "./ors";

export function simulatedConditions(): Conditions {
  return {
    simulated: true,
    updatedAt: Date.now(),
    tempF: 25,
    weather: "Heavy snow",
    snowing: true,
    snowLast12In: 7.5,
    snowDepthIn: 9,
    windMph: 24,
    isDay: false,
    ice: iceRisk({
      tempC: -4,
      dewPointC: -5,
      maxTempLast12C: 1.5,
      precipLast12Mm: 9,
      snowLast12Cm: 19,
      snowDepthM: 0.23,
      isDay: false,
      weatherCode: 75,
    }),
    alerts: [
      {
        id: "simulated-winter-storm-warning",
        event: "Winter Storm Warning",
        headline: "Winter Storm Warning until 6 AM: heavy snow, 6 to 10 inches, gusts to 35 mph",
        severity: "Severe",
        ends: new Date(Date.now() + 10 * 3600_000).toISOString(),
        instruction:
          "Travel could be very difficult. If you must travel, keep an extra flashlight, food and water in your vehicle.",
        winter: true,
      },
    ],
  };
}

const SEEDS: Record<Mode, HazardType[]> = {
  drive: ["unplowed", "ice", "stuck"],
  walk: ["sidewalk", "ice", "wire"],
  wheelchair: ["ramp", "sidewalk", "ice"],
};

const NOTES: Partial<Record<HazardType, string>> = {
  unplowed: "Plows haven't come through yet. Two cars stuck.",
  ice: "Glare ice by the crosswalk.",
  stuck: "Delivery truck spun out, blocking the right lane.",
  sidewalk: "Snow up to my knees, nobody has shoveled.",
  ramp: "Plow pile is covering the whole ramp.",
  wire: "Line is down across the sidewalk. Called it in.",
};

/** Place a few simulated hazards along a route, away from its ends, so the detour is easy to see. */
export function seedAlongRoute(line: LngLat[], mode: Mode): Hazard[] {
  const total = lineLength(line);
  if (total < 400) return [];
  const types = SEEDS[mode];
  const fractions = total < 1200 ? [0.5] : total < 2500 ? [0.35, 0.65] : [0.28, 0.5, 0.72];
  const now = Date.now();
  const placed: Hazard[] = [];
  fractions.forEach((f, i) => {
    const at = pointAlong(line, total * f);
    // Keep them away from the start and end so there's always room to go around
    if (distance(at, line[0]) < 180 || distance(at, line[line.length - 1]) < 180) return;
    const type = types[i % types.length];
    placed.push({
      id: `sim-${mode}-${i}`,
      type,
      lng: at[0],
      lat: at[1],
      note: NOTES[type],
      hasPhoto: false,
      createdAt: now - (8 + i * 11) * 60_000,
      expiresAt: now + HAZARDS[type].ttlHours * 3600_000,
      confirms: 2 + i,
      simulated: true,
    });
  });
  return placed;
}
