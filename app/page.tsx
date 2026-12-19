"use client";

import { STATIC_DEMO } from "@/lib/demoApi"; // static GitHub Pages demo: answers /api/ calls in the browser
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ConditionsCard from "@/components/ConditionsCard";
import ModeIcon from "@/components/ModeIcon";
import ReportSheet from "@/components/ReportSheet";
import RouteCard from "@/components/RouteCard";
import SearchField from "@/components/SearchField";
import Snowfall from "@/components/Snowfall";
import { bboxOf, distance, inBBox, type LngLat } from "@/lib/geo";
import { HAZARDS, affects, avoidGeometry, hazardsOnRoute, type Hazard, type HazardType } from "@/lib/hazards";
import { ICE_LABEL, type Conditions } from "@/lib/ice";
import { seedAlongRoute, simulatedConditions } from "@/lib/sim";
import { DEFAULT_CENTER, MODE_LABEL, formatDuration, type Mode, type Place, type RouteResult } from "@/lib/types";

const WinterMap = dynamic(() => import("@/components/WinterMap"), {
  ssr: false,
  loading: () => <div className="map map-loading">Loading map…</div>,
});

const MODES: Mode[] = ["drive", "walk", "wheelchair"];

type RouteState = {
  safe: RouteResult;
  fast: RouteResult | null;
  avoided: Hazard[];
  blocking: Hazard[];
  remaining: Hazard[];
  detourFailed: boolean;
};

type Bounds = [number, number, number, number];

async function requestRoute(mode: Mode, start: Place, end: Place, avoid?: object, signal?: AbortSignal): Promise<RouteResult> {
  const res = await fetch("/api/route", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, start: [start.lng, start.lat], end: [end.lng, end.lat], avoid }),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Couldn't build a route.");
  return data as RouteResult;
}

export default function Home() {
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [mode, setMode] = useState<Mode>("drive");
  const [center, setCenter] = useState({ lat: DEFAULT_CENTER[0], lng: DEFAULT_CENTER[1] });
  const [bounds, setBounds] = useState<Bounds | null>(null);

  const [reports, setReports] = useState<Hazard[]>([]);
  const [simHazards, setSimHazards] = useState<Hazard[]>([]);
  const [storm, setStorm] = useState(false);

  const [live, setLive] = useState<Conditions | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [route, setRoute] = useState<RouteState | null>(null);
  const [routing, setRouting] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [bridges, setBridges] = useState(0);

  const [reporting, setReporting] = useState(false);
  const [draft, setDraft] = useState<LngLat | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false); // phones: shrink the panel to see more map

  const startRef = useRef(start);
  startRef.current = start;
  const reportingRef = useRef(reporting);
  reportingRef.current = reporting;
  const plainCache = useRef(new Map<string, RouteResult>());
  const seededFor = useRef<string | null>(null);
  const lastWeatherAt = useRef<{ lat: number; lng: number } | null>(null);

  const conditions = storm ? simulatedConditions() : live;
  const iceLevel = conditions?.ice.level ?? "low";
  const hazards = useMemo(() => [...reports, ...simHazards], [reports, simHazards]);

  const say = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((t) => (t === message ? null : t)), 4200);
  }, []);
  const showError = useCallback((message: string) => setRouteError(message), []);

  // ---------- Hazard reports ----------
  const loadReports = useCallback(async (b: Bounds | null) => {
    if (!b) return;
    // Load a bit beyond the visible map so routes near the edge still see nearby hazards
    const [w, s, e, n] = b;
    const padLng = (e - w) * 0.5;
    const padLat = (n - s) * 0.5;
    try {
      const res = await fetch(`/api/reports?bbox=${[w - padLng, s - padLat, e + padLng, n + padLat].join(",")}`);
      if (!res.ok) return;
      const data = await res.json();
      setReports((prev) => {
        const next: Hazard[] = data.reports ?? [];
        // Avoid re-routing when nothing changed
        const key = (l: Hazard[]) => l.map((h) => `${h.id}:${h.confirms}`).sort().join("|");
        return key(prev) === key(next) ? prev : next;
      });
    } catch {
      /* try again on the next refresh */
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => loadReports(bounds), 400);
    return () => window.clearTimeout(t);
  }, [bounds, loadReports]);

  useEffect(() => {
    const t = window.setInterval(() => loadReports(bounds), 45_000);
    return () => window.clearInterval(t);
  }, [bounds, loadReports]);

  // ---------- Live weather and alerts ----------
  useEffect(() => {
    if (storm) return;
    const last = lastWeatherAt.current;
    if (last && distance([last.lng, last.lat], [center.lng, center.lat]) < 3000 && live) return;
    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      setLiveLoading(true);
      try {
        const res = await fetch(`/api/conditions?lat=${center.lat}&lng=${center.lng}`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Live weather isn't available right now.");
        lastWeatherAt.current = { ...center };
        setLive(data);
        setLiveError(null);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setLiveError((err as Error).message);
      } finally {
        setLiveLoading(false);
      }
    }, 600);
    return () => {
      window.clearTimeout(t);
      controller.abort();
    };
  }, [center, storm, live]);

  // ---------- Routing ----------
  const relevantKey = hazards
    .filter((h) => affects(h, mode))
    .map((h) => h.id)
    .sort()
    .join(",");

  useEffect(() => {
    if (!start || !end) {
      setRoute(null);
      setRouteError(null);
      return;
    }
    const controller = new AbortController();
    const key = `${mode}:${start.lng},${start.lat}:${end.lng},${end.lat}`;
    setRouting(true);
    setRouteError(null);

    (async () => {
      try {
        let plain = plainCache.current.get(key);
        if (!plain) {
          plain = await requestRoute(mode, start, end, undefined, controller.signal);
          plainCache.current.set(key, plain);
        }
        const plainLine = plain.geometry.coordinates;

        // Storm demo: drop a few simulated hazards on this route, then this effect runs again
        if (storm && seededFor.current !== key) {
          seededFor.current = key;
          const seeds = seedAlongRoute(plainLine, mode);
          if (seeds.length) {
            setSimHazards(seeds);
            return;
          }
        }

        const relevant = hazards.filter((h) => affects(h, mode));
        const blocking = hazardsOnRoute(relevant, mode, plainLine);
        if (blocking.length === 0) {
          setRoute({ safe: plain, fast: null, avoided: [], blocking: [], remaining: [], detourFailed: false });
          return;
        }

        // Go around hazards near the route, but never ones right at the start or end (no way around those)
        const area = bboxOf(plainLine, 2500);
        const nearEnds = (h: Hazard) =>
          distance([h.lng, h.lat], [start.lng, start.lat]) <= HAZARDS[h.type].radius + 25 ||
          distance([h.lng, h.lat], [end.lng, end.lat]) <= HAZARDS[h.type].radius + 25;
        const avoidable = relevant.filter((h) => inBBox([h.lng, h.lat], area) && !nearEnds(h));
        const stuck = blocking.filter(nearEnds);

        if (avoidable.length === 0) {
          setRoute({ safe: plain, fast: null, avoided: [], blocking, remaining: blocking, detourFailed: false });
          return;
        }

        try {
          const safe = await requestRoute(mode, start, end, avoidGeometry(avoidable), controller.signal);
          const remaining = hazardsOnRoute(relevant, mode, safe.geometry.coordinates, 0);
          const avoided = blocking.filter((h) => !remaining.includes(h));
          setRoute({ safe, fast: plain, avoided, blocking, remaining: remaining.length ? remaining : stuck, detourFailed: false });
        } catch (err) {
          if ((err as Error).name === "AbortError") throw err;
          // No way around: show the quickest route and say which hazards are on it
          setRoute({ safe: plain, fast: null, avoided: [], blocking, remaining: blocking, detourFailed: true });
        }
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setRoute(null);
        setRouteError((err as Error).message);
      } finally {
        if (!controller.signal.aborted) setRouting(false);
      }
    })();

    return () => controller.abort();
    // Re-route when the points, the mode, the relevant hazards or the storm demo change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.lng, start?.lat, end?.lng, end?.lat, mode, relevantKey, storm]);

  // ---------- Storm demo ----------
  function toggleStorm() {
    const next = !storm;
    setStorm(next);
    seededFor.current = null;
    if (!next) setSimHazards([]);
    say(next ? "Storm demo on. Simulated hazards and weather are labeled." : "Storm demo off. Showing live conditions.");
  }

  // ---------- Map clicks ----------
  const handleMapClick = useCallback(async ([lng, lat]: LngLat) => {
    if (reportingRef.current) {
      setDraft([lng, lat]);
      return;
    }
    const target = !startRef.current ? "start" : "end";
    const set = target === "start" ? setStart : setEnd;
    const fallback: Place = { label: `Dropped pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`, lat, lng };
    set(fallback);
    try {
      const res = await fetch(`/api/geocode?reverse=1&lat=${lat}&lng=${lng}`);
      const data = await res.json();
      const found: Place | undefined = data.places?.[0];
      if (res.ok && found) set((current) => (current === fallback ? { ...fallback, label: found.label } : current));
    } catch {
      /* the coordinate label is fine */
    }
  }, []);

  const handleView = useCallback((c: { lat: number; lng: number }, b: Bounds) => {
    setCenter(c);
    setBounds(b);
  }, []);

  // ---------- Report actions ----------
  async function postReport(input: { type: HazardType; note: string; photo?: string }) {
    if (!draft) throw new Error("Tap the map where the hazard is.");
    const res = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: input.type, lng: draft[0], lat: draft[1], note: input.note || undefined, photo: input.photo }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? "Couldn't post the report.");
    setReports((prev) => [...prev.filter((r) => r.id !== data.report.id), data.report]);
    setReporting(false);
    setDraft(null);
    say(`${HAZARDS[input.type].label} reported. Routes nearby will go around it.`);
  }

  const handleHazardAction = useCallback(
    async (id: string, action: "confirm" | "clear") => {
      try {
        const res = await fetch(`/api/reports/${encodeURIComponent(id)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Couldn't update the report.");
        if (action === "confirm" && data.report) {
          setReports((prev) => prev.map((r) => (r.id === id ? data.report : r)));
          say("Thanks. The report will stay up longer.");
        } else if (data.removed) {
          setReports((prev) => prev.filter((r) => r.id !== id));
          say("Marked as cleared. Routes can use this spot again.");
        } else {
          setReports((prev) => prev.map((r) => (r.id === id ? data.report : r)));
          say("Thanks. Others said it's still there, so it stays up for now.");
        }
      } catch (err) {
        say((err as Error).message);
      }
    },
    [say],
  );

  function startFromMyLocation() {
    if (!navigator.geolocation) return say("Your browser can't share your location.");
    navigator.geolocation.getCurrentPosition(
      (pos) => setStart({ label: "Your location", lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => say("Location is turned off. Search for your start instead."),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  const nextClick = !start ? "your start" : !end ? "your destination" : "a new destination";
  const snowing = storm || Boolean(live?.snowing);

  return (
    <main className={`app${storm ? " is-storm" : ""}`}>
      <WinterMap
        start={start}
        end={end}
        mode={mode}
        safeLine={route?.safe.geometry.coordinates ?? null}
        fastLine={route?.fast?.geometry.coordinates ?? null}
        blockingIds={route?.fast ? route.blocking.map((h) => h.id) : []}
        hazards={hazards}
        iceLevel={iceLevel}
        reporting={reporting}
        draft={draft}
        onMapClick={handleMapClick}
        onViewChange={handleView}
        onHazardAction={handleHazardAction}
        onBridges={setBridges}
      />
      <div className="storm-tint" aria-hidden />
      <Snowfall active={snowing} heavy={storm} />

      <div className="toolbar">
        <button
          type="button"
          className={`btn-report${reporting ? " is-active" : ""}`}
          aria-pressed={reporting}
          onClick={() => {
            setReporting((r) => !r);
            setDraft(null);
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3 2 20h20L12 3zM12 10v4M12 17h.01" />
          </svg>
          {reporting ? "Cancel report" : "Report a hazard"}
        </button>
        <button type="button" role="switch" aria-checked={storm} className={`btn-storm${storm ? " is-on" : ""}`} onClick={toggleStorm}>
          <span className="switch" aria-hidden />
          Storm demo
        </button>
      </div>

      {reporting && !draft && (
        <div className="placing" role="status">
          Tap the map where the hazard is.
        </div>
      )}

      {reporting && draft && (
        <ReportSheet
          mode={mode}
          onSubmit={postReport}
          onCancel={() => {
            setReporting(false);
            setDraft(null);
          }}
        />
      )}

      <section className={`panel${collapsed ? " is-collapsed" : ""}`} aria-label="Plan a route">
        <div className="sign">
          <header className="brand">
            <h1>ClearWay</h1>
            <p>Winter routes for drivers, walkers and wheelchair users.</p>
            {STATIC_DEMO && (
              <p className="demo-note">
                Live demo: hazard reports stay in your browser, and wheelchair routes use walking paths.
              </p>
            )}
            <button
              type="button"
              className="collapse-btn"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((c) => !c)}
            >
              {collapsed ? "Show route" : "Show map"}
            </button>
          </header>
          {collapsed && (
            <p className="peek">
              {route
                ? `${formatDuration(route.safe.duration)} ${MODE_LABEL[mode].toLowerCase()}${
                    route.avoided.length ? `, around ${route.avoided.length} ${route.avoided.length === 1 ? "hazard" : "hazards"}` : ""
                  }`
                : conditions
                  ? `${conditions.tempF}°F, black ice risk ${ICE_LABEL[conditions.ice.level].toLowerCase()}`
                  : "Plan a winter route"}
            </p>
          )}

          <div className="fields">
            <SearchField
              label="Start"
              pinLetter="A"
              value={start}
              near={center}
              placeholder="Search an address or place"
              onSelect={setStart}
              onError={showError}
            />
            <button
              type="button"
              className="swap"
              aria-label="Swap start and destination"
              disabled={!start && !end}
              onClick={() => {
                setStart(end);
                setEnd(start);
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />
              </svg>
            </button>
            <SearchField
              label="Destination"
              pinLetter="B"
              value={end}
              near={center}
              placeholder="Search an address or place"
              onSelect={setEnd}
              onError={showError}
            />
            {!start && (
              <button type="button" className="locate" onClick={startFromMyLocation}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                </svg>
                Start from my location
              </button>
            )}
          </div>

          <fieldset className="modes">
            <legend>How are you getting there?</legend>
            {MODES.map((m) => (
              <label key={m} className={`mode${mode === m ? " is-active" : ""}`}>
                <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} />
                <ModeIcon mode={m} />
                <span>{MODE_LABEL[m]}</span>
              </label>
            ))}
          </fieldset>
        </div>

        <div className="panel-body">
          {!route && <ConditionsCard conditions={conditions} loading={liveLoading} error={liveError} />}

          <div aria-live="polite">
            {routeError ? (
              <p className="card error" role="alert">
                {routeError}
              </p>
            ) : routing && !route ? (
              <p className="card hint">Finding a safe {MODE_LABEL[mode].toLowerCase()} route…</p>
            ) : route ? (
              <RouteCard
                mode={mode}
                safe={route.safe}
                fast={route.fast}
                avoided={route.avoided}
                remaining={route.remaining}
                detourFailed={route.detourFailed}
                bridges={bridges}
                iceLevel={iceLevel}
              />
            ) : (
              <p className="card hint">Click the map to set {nextClick}, or search above.</p>
            )}
          </div>
          {route && <ConditionsCard conditions={conditions} loading={liveLoading} error={liveError} />}
          {route && <p className="hint small">Click the map to set {nextClick}.</p>}
        </div>
      </section>

      <div className="toast" role="status" aria-live="polite">
        {toast && <span>{toast}</span>}
      </div>
    </main>
  );
}
