// Black-ice risk from weather. Ice forms when pavement is wet and near or below freezing,
// especially at night, after rain or snow, and when melted snow refreezes.
// Bridges lose heat from above and below, so they freeze first: one level higher than roads.

export type IceLevel = "low" | "moderate" | "high" | "severe";
export const ICE_LEVELS: IceLevel[] = ["low", "moderate", "high", "severe"];

export const ICE_LABEL: Record<IceLevel, string> = {
  low: "Low",
  moderate: "Moderate",
  high: "High",
  severe: "Severe",
};

export type IceRisk = { score: number; level: IceLevel; reasons: string[] };

export type IceInput = {
  tempC: number;
  dewPointC: number;
  maxTempLast12C: number;
  precipLast12Mm: number;
  snowLast12Cm: number;
  snowDepthM: number;
  isDay: boolean;
  weatherCode: number;
};

const FREEZING_PRECIP = new Set([56, 57, 66, 67]); // freezing drizzle, freezing rain

export function iceRisk(w: IceInput): IceRisk {
  const reasons: string[] = [];
  let score = 0;
  const t = w.tempC;

  if (t > 4) {
    return { score: 0, level: "low", reasons: ["It's well above freezing, so ice is unlikely."] };
  }

  if (t >= -3 && t <= 1) {
    score += 40;
    reasons.push("The temperature is right around freezing, when ice is slickest.");
  } else if (t > 1) {
    score += 15;
    reasons.push("It's just above freezing; shaded spots and bridges can still ice.");
  } else if (t >= -9) {
    score += 25;
    reasons.push("It's below freezing, so any water on the ground turns to ice.");
  } else {
    score += 10;
    reasons.push("It's very cold. Ice is less slick, but snow stays hard-packed.");
  }

  if (FREEZING_PRECIP.has(w.weatherCode)) {
    score += 45;
    reasons.push("Freezing rain or drizzle is falling and coats surfaces in ice.");
  } else if (w.precipLast12Mm > 0.2 || w.snowLast12Cm > 0) {
    score += 30;
    reasons.push("Rain or snow fell in the last 12 hours, so roads and sidewalks are wet.");
  }

  if (w.snowDepthM > 0.01 && w.maxTempLast12C > 0 && t <= 0) {
    score += 20;
    reasons.push("Snow melted earlier today and is refreezing.");
  } else if (w.snowDepthM > 0.01) {
    score += 10;
    reasons.push("Snow on the ground can melt and refreeze on paths.");
  }

  if (t - w.dewPointC <= 2 && t <= 1) {
    score += 10;
    reasons.push("The air is close to its dew point, so frost can form.");
  }

  if (!w.isDay && t <= 2) {
    score += 10;
    reasons.push("It's dark, so the sun isn't warming the pavement.");
  }

  score = Math.min(100, score);
  return { score, level: levelFor(score), reasons };
}

export function levelFor(score: number): IceLevel {
  if (score >= 70) return "severe";
  if (score >= 45) return "high";
  if (score >= 20) return "moderate";
  return "low";
}

/** Bridges and overpasses freeze before the roads around them. */
export function bridgeLevel(level: IceLevel): IceLevel {
  return ICE_LEVELS[Math.min(ICE_LEVELS.length - 1, ICE_LEVELS.indexOf(level) + 1)];
}

export function weatherLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 2) return "Partly cloudy";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code === 56 || code === 57) return "Freezing drizzle";
  if (code >= 51 && code <= 55) return "Drizzle";
  if (code === 66 || code === 67) return "Freezing rain";
  if (code >= 61 && code <= 65) return "Rain";
  if (code >= 71 && code <= 75) return code === 75 ? "Heavy snow" : "Snow";
  if (code === 77) return "Snow grains";
  if (code >= 80 && code <= 82) return "Rain showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code >= 95) return "Thunderstorm";
  return "Unknown";
}

export function isSnowCode(code: number) {
  return (code >= 71 && code <= 77) || code === 85 || code === 86;
}

export type WeatherAlert = {
  id: string;
  event: string; // "Winter Storm Warning"
  headline: string;
  severity: string; // Extreme | Severe | Moderate | Minor | Unknown
  ends: string | null;
  instruction: string | null;
  winter: boolean;
};

export type Conditions = {
  simulated: boolean;
  updatedAt: number;
  tempF: number;
  weather: string;
  snowing: boolean;
  snowLast12In: number;
  snowDepthIn: number;
  windMph: number;
  isDay: boolean;
  ice: IceRisk;
  alerts: WeatherAlert[];
};

const WINTER_WORDS = /winter|snow|blizzard|ice|freez|frost|cold|chill|sleet/i;
export function isWinterAlert(event: string) {
  return WINTER_WORDS.test(event);
}

export const cToF = (c: number) => Math.round(c * 9 / 5 + 32);
export const cmToIn = (cm: number) => Math.round((cm / 2.54) * 10) / 10;
