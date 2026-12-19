// Small geometry helpers. Coordinates are [lng, lat]; distances are meters.
// Good enough at city scale (a few km), which is all ClearWay needs.

export type LngLat = [number, number];

const M_PER_DEG_LAT = 111_320;

function mPerDegLng(lat: number) {
  return M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);
}

/** Project to flat meters around a reference latitude. */
function toXY([lng, lat]: LngLat, refLat: number): [number, number] {
  return [lng * mPerDegLng(refLat), lat * M_PER_DEG_LAT];
}

export function distance(a: LngLat, b: LngLat): number {
  const refLat = (a[1] + b[1]) / 2;
  const [ax, ay] = toXY(a, refLat);
  const [bx, by] = toXY(b, refLat);
  return Math.hypot(ax - bx, ay - by);
}

function pointSegmentDistanceXY(p: [number, number], a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Shortest distance from a point to a polyline. */
export function distanceToLine(point: LngLat, line: LngLat[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return distance(point, line[0]);
  const refLat = point[1];
  const p = toXY(point, refLat);
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const d = pointSegmentDistanceXY(p, toXY(line[i], refLat), toXY(line[i + 1], refLat));
    if (d < best) best = d;
  }
  return best;
}

export function lineLength(line: LngLat[]): number {
  let total = 0;
  for (let i = 0; i < line.length - 1; i++) total += distance(line[i], line[i + 1]);
  return total;
}

/** The point a given distance along a line, plus the index of the segment it's on. */
export function pointAlong(line: LngLat[], meters: number): LngLat {
  let remaining = meters;
  for (let i = 0; i < line.length - 1; i++) {
    const seg = distance(line[i], line[i + 1]);
    if (remaining <= seg) {
      const t = seg === 0 ? 0 : remaining / seg;
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
    }
    remaining -= seg;
  }
  return line[line.length - 1];
}

/** A circle as a closed polygon ring, for "avoid this area" requests. */
export function circleRing(center: LngLat, radius: number, sides = 12): LngLat[] {
  const ring: LngLat[] = [];
  const dLng = radius / mPerDegLng(center[1]);
  const dLat = radius / M_PER_DEG_LAT;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    ring.push([+(center[0] + Math.cos(a) * dLng).toFixed(6), +(center[1] + Math.sin(a) * dLat).toFixed(6)]);
  }
  ring.push(ring[0]);
  return ring;
}

export type BBox = [number, number, number, number]; // minLng, minLat, maxLng, maxLat

export function bboxOf(points: LngLat[], padMeters = 0): BBox {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const [lng, lat] of points) {
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
  }
  const midLat = (minLat + maxLat) / 2;
  const padLng = padMeters / mPerDegLng(midLat);
  const padLat = padMeters / M_PER_DEG_LAT;
  return [minLng - padLng, minLat - padLat, maxLng + padLng, maxLat + padLat];
}

export function inBBox([lng, lat]: LngLat, [minLng, minLat, maxLng, maxLat]: BBox) {
  return lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
}

/**
 * Pieces of `route` that run within `tolerance` meters of any of `lines`
 * (used to find where a route crosses a bridge).
 */
export function overlappingStretches(route: LngLat[], lines: LngLat[][], tolerance: number): LngLat[][] {
  const stretches: LngLat[][] = [];
  let current: LngLat[] = [];
  // Sample the route every ~8 m so short bridges aren't missed between far-apart vertices
  const samples: LngLat[] = [];
  for (let i = 0; i < route.length - 1; i++) {
    const seg = distance(route[i], route[i + 1]);
    const steps = Math.max(1, Math.ceil(seg / 8));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      samples.push([route[i][0] + (route[i + 1][0] - route[i][0]) * t, route[i][1] + (route[i + 1][1] - route[i][1]) * t]);
    }
  }
  if (route.length) samples.push(route[route.length - 1]);

  for (const p of samples) {
    const near = lines.some((l) => distanceToLine(p, l) <= tolerance);
    if (near) current.push(p);
    else if (current.length) {
      if (current.length > 1) stretches.push(current);
      current = [];
    }
  }
  if (current.length > 1) stretches.push(current);
  return stretches;
}
