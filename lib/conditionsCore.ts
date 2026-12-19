import {
  cToF,
  cmToIn,
  iceRisk,
  isSnowCode,
  isWinterAlert,
  weatherLabel,
  type Conditions,
  type WeatherAlert,
} from "@/lib/ice";

// Live weather (Open-Meteo, free, no key) + National Weather Service alerts, plus a black-ice score.
// Shared by the server route and the static GitHub Pages demo (both services allow browser requests).
const env = (k: string) => (typeof process !== "undefined" ? process.env?.[k] : undefined);

const NWS_HEADERS = {
  // weather.gov asks every app to identify itself (browsers ignore this header)
  ...(typeof window === "undefined" ? { "User-Agent": "ClearWay winter routing (hackathon project)" } : {}),
  Accept: "application/geo+json",
};

type OpenMeteo = {
  current: {
    time: string;
    temperature_2m: number;
    dew_point_2m: number;
    weather_code: number;
    is_day: number;
    wind_speed_10m: number;
  };
  hourly: {
    time: string[];
    temperature_2m: (number | null)[];
    precipitation: (number | null)[];
    snowfall: (number | null)[];
    snow_depth: (number | null)[];
  };
};

async function weather(lat: number, lng: number): Promise<OpenMeteo> {
  const url = new URL(env("OPEN_METEO_URL") || "https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", lat.toFixed(3));
  url.searchParams.set("longitude", lng.toFixed(3));
  url.searchParams.set("current", "temperature_2m,dew_point_2m,weather_code,is_day,wind_speed_10m");
  url.searchParams.set("hourly", "temperature_2m,precipitation,snowfall,snow_depth");
  url.searchParams.set("past_hours", "12");
  url.searchParams.set("forecast_hours", "1");
  url.searchParams.set("timezone", "GMT");
  const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  return res.json();
}

async function alerts(lat: number, lng: number): Promise<WeatherAlert[]> {
  try {
    const base = env("NWS_URL") || "https://api.weather.gov";
    const res = await fetch(`${base}/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`, {
      headers: NWS_HEADERS,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return []; // outside the US, or the service is busy: just show no alerts
    const data = await res.json();
    type P = { id: string; event: string; headline: string | null; severity: string; ends: string | null; expires: string | null; instruction: string | null };
    return ((data.features ?? []) as { properties: P }[]).map(({ properties: p }) => ({
      id: p.id,
      event: p.event,
      headline: p.headline ?? p.event,
      severity: p.severity,
      ends: p.ends ?? p.expires,
      instruction: p.instruction ? p.instruction.replace(/\s+/g, " ").trim().slice(0, 400) : null,
      winter: isWinterAlert(p.event),
    }))
      // Winter alerts first
      .sort((a, b) => Number(b.winter) - Number(a.winter));
  } catch {
    return [];
  }
}

export async function getConditions(lat: number, lng: number): Promise<Conditions> {
    const [w, a] = await Promise.all([weather(lat, lng), alerts(lat, lng)]);
    const now = new Date(w.current.time + "Z").getTime();
    // Hourly values from the last 12 hours up to now
    const idx = w.hourly.time
      .map((t, i) => [new Date(t + "Z").getTime(), i] as const)
      .filter(([t]) => t <= now && now - t <= 12 * 3600_000)
      .map(([, i]) => i);
    const sum = (arr: (number | null)[]) => idx.reduce((s, i) => s + (arr[i] ?? 0), 0);
    const temps = idx.map((i) => w.hourly.temperature_2m[i]).filter((v): v is number => v != null);
    const lastIdx = idx[idx.length - 1];
    const snowDepthM = lastIdx != null ? w.hourly.snow_depth[lastIdx] ?? 0 : 0;

    const snowLast12Cm = sum(w.hourly.snowfall);
    const data: Conditions = {
      simulated: false,
      updatedAt: Date.now(),
      tempF: cToF(w.current.temperature_2m),
      weather: weatherLabel(w.current.weather_code),
      snowing: isSnowCode(w.current.weather_code),
      snowLast12In: cmToIn(snowLast12Cm),
      snowDepthIn: cmToIn(snowDepthM * 100),
      windMph: Math.round(w.current.wind_speed_10m * 0.621),
      isDay: w.current.is_day === 1,
      ice: iceRisk({
        tempC: w.current.temperature_2m,
        dewPointC: w.current.dew_point_2m,
        maxTempLast12C: temps.length ? Math.max(...temps) : w.current.temperature_2m,
        precipLast12Mm: sum(w.hourly.precipitation),
        snowLast12Cm,
        snowDepthM,
        isDay: w.current.is_day === 1,
        weatherCode: w.current.weather_code,
      }),
      alerts: a,
    };
    return data;
}
