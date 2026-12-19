import { ICE_LABEL, ICE_LEVELS, type Conditions } from "@/lib/ice";

type Props = {
  conditions: Conditions | null;
  loading: boolean;
  error: string | null;
};

function endsText(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `until ${d.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
}

export default function ConditionsCard({ conditions: c, loading, error }: Props) {
  if (!c) {
    return (
      <section className="card conditions" aria-label="Winter conditions">
        <p className="hint">{error ?? (loading ? "Checking the weather here…" : "Move the map to see conditions.")}</p>
      </section>
    );
  }

  const alert = c.alerts[0];
  const levelIndex = ICE_LEVELS.indexOf(c.ice.level);

  return (
    <section className="card conditions" aria-label="Winter conditions">
      {alert && (
        <div className={`alert${alert.winter ? " is-winter" : ""}`} role="status">
          <strong>{alert.event}</strong>
          {endsText(alert.ends) && <span className="alert-ends"> {endsText(alert.ends)}</span>}
          {c.simulated && <span className="tag">Simulated</span>}
          {alert.instruction && <p>{alert.instruction}</p>}
          {c.alerts.length > 1 && (
            <p className="alert-more">
              {c.alerts.length - 1} more {c.alerts.length === 2 ? "alert" : "alerts"} for this area
            </p>
          )}
        </div>
      )}

      <div className="weather">
        <span className="temp">{c.tempF}°F</span>
        <div className="weather-text">
          <strong>{c.weather}</strong>
          <span>
            {c.snowLast12In > 0
              ? `${c.snowLast12In} in of snow in the last 12 hours`
              : c.snowDepthIn > 0
                ? `${c.snowDepthIn} in of snow on the ground`
                : `Wind ${c.windMph} mph`}
          </span>
        </div>
        {c.simulated && !alert && <span className="tag">Simulated</span>}
      </div>

      <div className={`ice ice-${c.ice.level}`}>
        <div className="ice-head">
          <span>Black ice risk</span>
          <strong>{ICE_LABEL[c.ice.level]}</strong>
        </div>
        <div className="meter" role="img" aria-label={`Black ice risk: ${ICE_LABEL[c.ice.level]}, level ${levelIndex + 1} of 4`}>
          {ICE_LEVELS.map((l, i) => (
            <span key={l} className={i <= levelIndex ? `on on-${c.ice.level}` : undefined} />
          ))}
        </div>
        {c.ice.reasons.length > 0 && (
          <details className="why">
            <summary>Why</summary>
            <ul>
              {c.ice.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </section>
  );
}
