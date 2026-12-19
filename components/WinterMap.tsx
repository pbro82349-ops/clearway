"use client";

import { STATIC_DEMO, demoPhoto } from "@/lib/demoApi";
import { useEffect, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MLMap } from "maplibre-gl";
import { bboxOf, overlappingStretches, type LngLat } from "@/lib/geo";
import { HAZARDS, affects, timeAgo, type Hazard } from "@/lib/hazards";
import { hazardSvg } from "@/lib/hazardIcon";
import { bridgeLevel, type IceLevel } from "@/lib/ice";
import type { Mode } from "@/lib/ors";
import { DEFAULT_CENTER, type Place } from "@/lib/types";

const STYLE_URL = process.env.NEXT_PUBLIC_MAP_STYLE || "https://tiles.openfreemap.org/styles/positron";

type Props = {
  start: Place | null;
  end: Place | null;
  mode: Mode;
  safeLine: LngLat[] | null; // the route ClearWay recommends
  fastLine: LngLat[] | null; // the quickest route, shown only when it runs into hazards
  blockingIds: string[]; // hazards on the quickest route
  hazards: Hazard[];
  iceLevel: IceLevel;
  reporting: boolean;
  draft: LngLat | null;
  onMapClick: (lngLat: LngLat) => void;
  onViewChange: (center: { lat: number; lng: number }, bbox: [number, number, number, number]) => void;
  onHazardAction: (id: string, action: "confirm" | "clear") => void;
  onBridges: (count: number) => void;
};

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

function lineFeature(coords: LngLat[] | null): GeoJSON.FeatureCollection {
  if (!coords || coords.length < 2) return EMPTY;
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }] };
}

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Leave room for the panel: left side on wide screens, bottom sheet on phones
function routePadding(): maplibregl.PaddingOptions {
  const wide = window.matchMedia("(min-width: 760px)").matches;
  return wide
    ? { top: 100, bottom: 70, left: 470, right: 90 }
    : { top: 90, bottom: Math.round(window.innerHeight * 0.52) + 50, left: 40, right: 40 };
}

function routeKey(safe: LngLat[], fast: LngLat[] | null) {
  const k = (l: LngLat[] | null) => (l ? `${l.length}:${l[0]}:${l[Math.floor(l.length / 2)]}:${l[l.length - 1]}` : "-");
  return `${k(safe)}|${k(fast)}`;
}

/** Fit a route on screen, then tilt for the 3D view (fitting with tilt directly can push ends off-screen). */
function fitTilted(map: MLMap, [w, s, e, n]: [number, number, number, number]) {
  const wide = window.matchMedia("(min-width: 760px)").matches;
  const cam = map.cameraForBounds(
    [
      [w, s],
      [e, n],
    ],
    { padding: routePadding(), maxZoom: 16.5, bearing: map.getBearing() },
  );
  if (!cam) return;
  map.easeTo({
    center: cam.center,
    zoom: (cam.zoom ?? map.getZoom()) - (wide ? 0.25 : 0.3),
    bearing: map.getBearing(),
    pitch: wide ? 45 : 30,
    duration: prefersReducedMotion() ? 0 : 1200,
  });
}

/** Repaint the basemap as a snowy city: white snow cover, icy water, plowed roads. */
function applyWinterStyle(map: MLMap) {
  const set = (id: string, prop: string, value: unknown) => {
    if (!map.getLayer(id)) return;
    try {
      map.setPaintProperty(id, prop, value);
    } catch {
      /* layer doesn't support this property in this style */
    }
  };
  for (const layer of map.getStyle().layers ?? []) {
    const id = layer.id;
    if (layer.type === "background") set(id, "background-color", "#E8EEF3");
    else if (layer.type === "fill") {
      if (/water/.test(id)) set(id, "fill-color", "#A8C9E0");
      else if (/park|wood|grass|landcover/.test(id)) set(id, "fill-color", "#DCE7EC");
      else if (/residential|landuse/.test(id)) set(id, "fill-color", "#E2E9EF");
      else if (/building/.test(id)) set(id, "fill-color", "#D6DFE8");
      else if (/aeroway|pier/.test(id)) set(id, "fill-color", "#EEF2F6");
    } else if (layer.type === "line") {
      if (/waterway/.test(id)) set(id, "line-color", "#A8C9E0");
      else if (/casing/.test(id)) set(id, "line-color", "#C7D3DE");
      else if (/highway|road|tunnel/.test(id)) set(id, "line-color", "#FFFFFF");
      else if (/rail/.test(id)) set(id, "line-color", "#C3CDD7");
      else if (/boundary/.test(id)) set(id, "line-color", "#B7C3CF");
    } else if (layer.type === "symbol") {
      set(id, "text-color", "#3E556B");
      set(id, "text-halo-color", "rgba(247, 250, 252, 0.95)");
    }
  }
}

function firstSymbolLayer(map: MLMap) {
  return map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
}

function addCustomLayers(map: MLMap) {
  const before = firstSymbolLayer(map);
  const vector = map.getSource("openmaptiles") ? "openmaptiles" : null;

  if (vector) {
    // Every bridge in the city, glowing icy blue when ice risk is up: bridges freeze first
    map.addLayer(
      {
        id: "ice-watch-glow",
        type: "line",
        source: vector,
        "source-layer": "transportation",
        filter: ["==", ["get", "brunnel"], "bridge"],
        minzoom: 11,
        paint: {
          "line-color": "#7CC4F0",
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 16],
          "line-blur": 6,
          "line-opacity": 0,
        },
      },
      before,
    );
    map.addLayer(
      {
        id: "ice-watch",
        type: "line",
        source: vector,
        "source-layer": "transportation",
        filter: ["==", ["get", "brunnel"], "bridge"],
        minzoom: 11,
        paint: {
          "line-color": "#3A9AD9",
          "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.5, 16, 5],
          "line-opacity": 0,
        },
      },
      before,
    );
  }

  map.addSource("route-fast", { type: "geojson", data: EMPTY });
  map.addSource("route-safe", { type: "geojson", data: EMPTY });
  map.addSource("route-ice", { type: "geojson", data: EMPTY });

  map.addLayer(
    {
      id: "route-fast",
      type: "line",
      source: "route-fast",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#7D8FA3", "line-width": 5, "line-opacity": 0.75, "line-dasharray": [1.4, 1.6] },
    },
    before,
  );
  map.addLayer(
    {
      id: "route-safe-casing",
      type: "line",
      source: "route-safe",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#FFFFFF", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 8, 17, 16] },
    },
    before,
  );
  map.addLayer(
    {
      id: "route-safe",
      type: "line",
      source: "route-safe",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#1F5F99", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 4.5, 17, 9] },
    },
    before,
  );
  map.addLayer(
    {
      id: "route-ice",
      type: "line",
      source: "route-ice",
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#F5B700", "line-width": ["interpolate", ["linear"], ["zoom"], 11, 5, 17, 10] },
    },
    before,
  );

  if (vector) {
    // 3D buildings, frosted
    map.addLayer(
      {
        id: "buildings-3d",
        type: "fill-extrusion",
        source: vector,
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 10], 0, "#E4EBF2", 120, "#C9D6E3"],
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13, 0, 14.5, ["coalesce", ["get", "render_height"], 10]],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.88,
        },
      },
      before,
    );
  }
}

function pinElement(letter: "A" | "B") {
  const el = document.createElement("div");
  el.className = `pin pin-${letter === "A" ? "start" : "end"}`;
  el.innerHTML = `<span>${letter}</span>`;
  el.setAttribute("aria-hidden", "true");
  return el;
}

function photoSrc(id: string) {
  if (STATIC_DEMO) return escapeHtml(demoPhoto(id) ?? "");
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/reports/${encodeURIComponent(id)}/photo`;
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function popupContent(h: Hazard, onAction: Props["onHazardAction"], close: () => void) {
  const meta = HAZARDS[h.type];
  const el = document.createElement("div");
  el.className = "hz-popup";
  const confirmed = h.confirms > 0 ? `${h.confirms} ${h.confirms === 1 ? "person" : "people"} confirmed` : "";
  el.innerHTML = `
    <div class="hz-popup-head">
      <span class="hz-popup-icon hz-${h.type}">${hazardSvg(h.type, 18)}</span>
      <div>
        <strong>${meta.label}</strong>
        <span>Reported ${timeAgo(h.createdAt)}${confirmed ? `. ${confirmed}` : ""}</span>
      </div>
    </div>
    ${h.note ? `<p class="hz-popup-note">${escapeHtml(h.note)}</p>` : ""}
    ${h.hasPhoto && !h.simulated ? `<img class="hz-popup-photo" src="${photoSrc(h.id)}" alt="Photo of the ${meta.label.toLowerCase()}" loading="lazy" />` : ""}
    ${h.type === "wire" ? `<p class="hz-popup-warn">Stay at least 35 feet away and call 911.</p>` : ""}
    ${
      h.simulated
        ? `<p class="hz-popup-sim">Simulated for the storm demo.</p>`
        : `<div class="hz-popup-actions">
            <button type="button" data-action="confirm">Still there</button>
            <button type="button" data-action="clear">It's cleared</button>
          </div>`
    }`;
  el.querySelectorAll<HTMLButtonElement>("button[data-action]").forEach((btn) =>
    btn.addEventListener("click", () => {
      onAction(h.id, btn.dataset.action as "confirm" | "clear");
      close();
    }),
  );
  return el;
}

export default function WinterMap(props: Props) {
  const { start, end, mode, safeLine, fastLine, blockingIds, hazards, iceLevel, reporting, draft } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const pins = useRef<{ A?: maplibregl.Marker; B?: maplibregl.Marker; draft?: maplibregl.Marker }>({});
  const hazardMarkers = useRef(new Map<string, maplibregl.Marker>());
  const hazardById = useRef(new Map<string, Hazard>());
  const cb = useRef(props);
  cb.current = props;
  const animFrame = useRef<number>(0);
  const lastLineKey = useRef("");

  // Create the map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: [DEFAULT_CENTER[1], DEFAULT_CENTER[0]],
      zoom: 14.3,
      pitch: 52,
      bearing: -18,
      maxPitch: 70,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    map.on("style.load", () => {
      applyWinterStyle(map);
      addCustomLayers(map);
      setReady(true);
    });
    map.on("error", (e) => {
      // Only treat it as fatal if the style itself never loaded
      if (!map.isStyleLoaded() && String(e.error?.message ?? "").match(/style|fetch|Failed/i)) setFailed(true);
    });
    map.on("click", (e) => {
      const target = e.originalEvent.target as HTMLElement | null;
      if (target?.closest(".maplibregl-marker, .maplibregl-popup")) return;
      cb.current.onMapClick([e.lngLat.lng, e.lngLat.lat]);
    });
    const reportView = () => {
      const c = map.getCenter();
      const b = map.getBounds();
      cb.current.onViewChange({ lat: c.lat, lng: c.lng }, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    };
    map.on("moveend", reportView);
    map.once("load", reportView);

    return () => {
      cancelAnimationFrame(animFrame.current);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Crosshair while placing a report
  useEffect(() => {
    containerRef.current?.classList.toggle("is-reporting", reporting);
  }, [reporting]);

  // Start / end pins
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    (["A", "B"] as const).forEach((letter) => {
      const place = letter === "A" ? start : end;
      const existing = pins.current[letter];
      if (!place) {
        existing?.remove();
        delete pins.current[letter];
        return;
      }
      if (existing) existing.setLngLat([place.lng, place.lat]);
      else pins.current[letter] = new maplibregl.Marker({ element: pinElement(letter) }).setLngLat([place.lng, place.lat]).addTo(map);
    });
    if (!safeLine) {
      const only = start && !end ? start : end && !start ? end : null;
      if (only) map.easeTo({ center: [only.lng, only.lat], duration: prefersReducedMotion() ? 0 : 800 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end]);

  // Draft pin while reporting
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!draft) {
      pins.current.draft?.remove();
      delete pins.current.draft;
      return;
    }
    const wide = window.matchMedia("(min-width: 760px)").matches;
    const pt = map.project(draft);
    const { clientWidth: W, clientHeight: H } = map.getContainer();
    // Report sheet covers the right side (desktop) or most of the screen bottom (phone)
    const hidden = wide ? pt.x > W - 400 || pt.x < 440 : pt.y > H * 0.18;
    if (hidden) {
      map.easeTo({
        center: draft,
        offset: wide ? [(440 - 380) / 2, 0] : [0, -H * 0.38],
        duration: prefersReducedMotion() ? 0 : 500,
      });
    }
    if (pins.current.draft) pins.current.draft.setLngLat(draft);
    else {
      const el = document.createElement("div");
      el.className = "draft-pin";
      el.setAttribute("aria-hidden", "true");
      pins.current.draft = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat(draft).addTo(map);
    }
  }, [draft]);

  // Hazard markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = hazardMarkers.current;
    hazardById.current = new Map(hazards.map((h) => [h.id, h]));
    const ids = new Set(hazards.map((h) => h.id));
    for (const [id, m] of markers) {
      if (!ids.has(id)) {
        m.remove();
        markers.delete(id);
      }
    }
    for (const h of hazards) {
      const relevant = affects(h, mode);
      const blocking = blockingIds.includes(h.id);
      let marker = markers.get(h.id);
      if (!marker) {
        const el = document.createElement("button");
        el.type = "button";
        el.innerHTML = hazardSvg(h.type, 18);
        const popup = new maplibregl.Popup({ offset: 22, maxWidth: "280px", closeButton: true });
        marker = new maplibregl.Marker({ element: el }).setLngLat([h.lng, h.lat]).setPopup(popup).addTo(map);
        const id = h.id;
        popup.on("open", () => {
          const latest = hazardById.current.get(id);
          if (latest) popup.setDOMContent(popupContent(latest, (hid, a) => cb.current.onHazardAction(hid, a), () => popup.remove()));
        });
        markers.set(h.id, marker);
      }
      // Toggle our classes only: MapLibre keeps its own positioning classes on the same element
      const el = marker.getElement();
      el.classList.add("hz-pin", `hz-${h.type}`);
      el.classList.toggle("is-dim", !relevant);
      el.classList.toggle("is-blocking", blocking);
      el.classList.toggle("is-sim", Boolean(h.simulated));
      el.setAttribute("aria-label", `${HAZARDS[h.type].label}${h.simulated ? " (simulated)" : ""}. Show details`);
    }
  }, [hazards, mode, blockingIds, ready]);

  // Routes: the quickest one faded underneath, the recommended one drawn on top
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("route-fast") as GeoJSONSource).setData(lineFeature(fastLine));
    const safe = map.getSource("route-safe") as GeoJSONSource;
    (map.getSource("route-ice") as GeoJSONSource).setData(EMPTY);
    cancelAnimationFrame(animFrame.current);

    if (!safeLine || safeLine.length < 2) {
      safe.setData(EMPTY);
      lastLineKey.current = "";
      cb.current.onBridges(0);
      return;
    }

    // Same route as before (e.g. a hazard was added somewhere else): leave the view and line alone
    const lineKey = routeKey(safeLine, fastLine);
    if (lineKey === lastLineKey.current) return;
    lastLineKey.current = lineKey;

    const all = fastLine ? [...safeLine, ...fastLine] : safeLine;
    fitTilted(map, bboxOf(all));

    // Draw the route along its length: the one moment of motion in the app
    if (prefersReducedMotion()) safe.setData(lineFeature(safeLine));
    else {
      const startTime = performance.now();
      const DURATION = 1100;
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTime) / DURATION);
        const eased = 1 - Math.pow(1 - t, 3);
        const count = Math.max(2, Math.ceil(safeLine.length * eased));
        safe.setData(lineFeature(safeLine.slice(0, count)));
        if (t < 1) animFrame.current = requestAnimationFrame(tick);
      };
      animFrame.current = requestAnimationFrame(tick);
    }

    // Once the tiles along the route are loaded, find where it crosses bridges
    const findBridges = () => {
      if (!map.getSource("openmaptiles")) return cb.current.onBridges(0);
      const features = map.querySourceFeatures("openmaptiles", {
        sourceLayer: "transportation",
        filter: ["==", ["get", "brunnel"], "bridge"],
      });
      const lines: LngLat[][] = [];
      for (const f of features) {
        const g = f.geometry;
        if (g.type === "LineString") lines.push(g.coordinates as LngLat[]);
        else if (g.type === "MultiLineString") lines.push(...(g.coordinates as LngLat[][]));
      }
      const stretches = overlappingStretches(safeLine, lines, 10);
      (map.getSource("route-ice") as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: stretches.map((c) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: c } })),
      });
      cb.current.onBridges(stretches.length);
    };
    map.once("idle", findBridges);
    return () => {
      map.off("idle", findBridges);
    };
  }, [safeLine, fastLine, ready]);

  // Ice level drives the bridge glow and the color of bridge stretches on the route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const glow = { low: 0, moderate: 0.35, high: 0.6, severe: 0.85 }[iceLevel];
    if (map.getLayer("ice-watch-glow")) map.setPaintProperty("ice-watch-glow", "line-opacity", glow);
    if (map.getLayer("ice-watch")) map.setPaintProperty("ice-watch", "line-opacity", glow ? Math.min(1, glow + 0.2) : 0);
    const onBridge = bridgeLevel(iceLevel);
    map.setPaintProperty("route-ice", "line-color", onBridge === "severe" ? "#D7263D" : "#F5B700");
    map.setPaintProperty("route-ice", "line-opacity", iceLevel === "low" ? 0 : 1);
  }, [iceLevel, ready]);

  return (
    <>
      <div
        ref={containerRef}
        className="map"
        role="region"
        aria-label="Map. Click to set your start, then your destination."
      />
      {failed && (
        <div className="map-failed" role="alert">
          The map couldn&apos;t load. Check your internet connection and reload the page.
        </div>
      )}
    </>
  );
}
