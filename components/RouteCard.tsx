import HazardIcon from "./HazardIcon";
import { HAZARDS, type Hazard } from "@/lib/hazards";
import type { IceLevel } from "@/lib/ice";
import { MODE_LABEL, formatDistance, formatDuration, type Mode, type RouteResult } from "@/lib/types";

type Props = {
  mode: Mode;
  safe: RouteResult;
  fast: RouteResult | null; // set when ClearWay detoured around hazards
  avoided: Hazard[];
  remaining: Hazard[];
  detourFailed: boolean;
  bridges: number;
  iceLevel: IceLevel;
};

function uniqueTypes(list: Hazard[]) {
  return [...new Set(list.map((h) => h.type))];
}

export default function RouteCard({ mode, safe, fast, avoided, remaining, detourFailed, bridges, iceLevel }: Props) {
  const extra = fast ? Math.round((safe.duration - fast.duration) / 60) : 0;
  const icy = iceLevel !== "low";

  return (
    <section className="card route" aria-label="Your route">
      <div className="summary">
        <span className="time">{formatDuration(safe.duration)}</span>
        <span className="dist">
          {formatDistance(safe.distance)} {MODE_LABEL[mode].toLowerCase()}
          {mode === "wheelchair" ? " route" : ""}
        </span>
      </div>

      <ul className="facts">
        {fast && avoided.length > 0 && (
          <li className="fact good">
            <span className="fact-mark" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5 10 17 19 7" />
              </svg>
            </span>
            <span>
              Goes around {avoided.length} reported {avoided.length === 1 ? "hazard" : "hazards"}
              {extra > 0 ? `, adding ${extra} min` : ", with no extra time"}.
              <span className="types">
                {uniqueTypes(avoided).map((t) => (
                  <span key={t} className={`type-chip hz-${t}`}>
                    <HazardIcon type={t} size={14} />
                    {HAZARDS[t].label}
                  </span>
                ))}
              </span>
            </span>
          </li>
        )}

        {remaining.length > 0 && (
          <li className="fact warn">
            <span className="fact-mark" aria-hidden>!</span>
            <span>
              {detourFailed
                ? `There's no way around ${remaining.length === 1 ? "this hazard" : `these ${remaining.length} hazards`}. Take extra care at:`
                : "Still on your route, near your start or destination:"}
              <span className="types">
                {uniqueTypes(remaining).map((t) => (
                  <span key={t} className={`type-chip hz-${t}`}>
                    <HazardIcon type={t} size={14} />
                    {HAZARDS[t].label}
                  </span>
                ))}
              </span>
            </span>
          </li>
        )}

        {!fast && remaining.length === 0 && (
          <li className="fact good">
            <span className="fact-mark" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5 10 17 19 7" />
              </svg>
            </span>
            <span>No reported hazards on this route.</span>
          </li>
        )}

        {bridges > 0 && icy && (
          <li className={`fact ${iceLevel === "high" || iceLevel === "severe" ? "warn" : "info"}`}>
            <span className="fact-mark" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
                <path d="M3 15h18M5 15c1.5-4 4-6 7-6s5.5 2 7 6M7 15v4M17 15v4" />
              </svg>
            </span>
            <span>
              Crosses {bridges} {bridges === 1 ? "bridge" : "bridges"}. Bridges ice over before roads do, so slow down on the
              highlighted {bridges === 1 ? "stretch" : "stretches"}.
            </span>
          </li>
        )}

        {mode === "wheelchair" && (
          <li className="fact info">
            <span className="fact-mark" aria-hidden>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 20h5v-5h5v-5h6" />
              </svg>
            </span>
            <span>Avoids stairs and reported blocked curb ramps.</span>
          </li>
        )}
      </ul>

      {(fast || (bridges > 0 && icy)) && (
        <div className="legend" aria-label="Map key">
          <span><i className="swatch swatch-safe" />ClearWay route</span>
          {fast && <span><i className="swatch swatch-fast" />Quickest route</span>}
          {bridges > 0 && icy && <span><i className={`swatch swatch-ice${iceLevel === "high" || iceLevel === "severe" ? " is-severe" : ""}`} />Bridge</span>}
        </div>
      )}

      {safe.steps.length > 0 && (
        <details className="steps">
          <summary>Directions ({safe.steps.length} steps)</summary>
          <ol>
            {safe.steps.map((s, i) => (
              <li key={i}>
                <span>{s.instruction}</span>
                {s.distance > 0 && <span className="step-dist">{formatDistance(s.distance)}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
