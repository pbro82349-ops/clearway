import { HAZARDS, type HazardType } from "./hazards";

/** Hazard pictogram as an SVG string, for map markers built outside React. */
export function hazardSvg(type: HazardType, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${HAZARDS[type].icon}"/></svg>`;
}
