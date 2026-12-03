// ACCESSMATE AI — analytics, computed ONLY from actually retrieved data.
// No invented counts, coverage percentages or completeness claims.

function StatCard({ label, value, hint, tone }) {
  return (
    <div className={`stat-card ${tone || ""}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

export default function Analytics({ data, query }) {
  const results = data?.results || [];

  // If nothing has been searched yet, say so honestly.
  if (!data) {
    return (
      <section className="analytics-panel glass" aria-label="Analytics">
        <h2>City analytics</h2>
        <p className="muted">
          No data loaded yet. Run a search (e.g. &ldquo;restaurants in
          Phagwara&rdquo; or &ldquo;footways in Jalandhar&rdquo;) and
          statistics will be calculated from the features actually
          retrieved from OpenStreetMap.
        </p>
      </section>
    );
  }

  const total = results.length;
  const transport = results.filter((r) => r.group === "transport").length;
  const pedestrian = results.filter((r) => r.group === "pedestrian").length;
  const places = results.filter((r) => r.group === "places").length;

  const withEvidence = results.filter((r) =>
    Object.values(r.accessibility || {}).some(
      (e) => e && e.status && e.status !== "unknown"
    )
  ).length;
  const unknown = total - withEvidence;

  return (
    <section className="analytics-panel glass" aria-label="Analytics">
      <h2>
        Analytics {query ? <span className="muted">· &ldquo;{query}&rdquo;</span> : null}
      </h2>
      <p className="muted stat-note">
        Calculated from the {total} feature{total === 1 ? "" : "s"} actually
        retrieved for this search. These are counts of discovered features —
        not coverage of the whole city, which would require fetching data we
        do not have.
      </p>

      <div className="stat-grid">
        <StatCard label="Total mapped features" value={total} />
        <StatCard label="Places" value={places} tone="t-places" />
        <StatCard label="Transport infrastructure" value={transport} tone="t-transport" />
        <StatCard label="Pedestrian infrastructure" value={pedestrian} tone="t-pedestrian" />
        <StatCard
          label="Features with accessibility evidence"
          value={withEvidence}
          tone="t-evidence"
          hint="Community-reported OSM evidence on record"
        />
        <StatCard
          label="Features with unknown accessibility"
          value={unknown}
          tone="t-unknown"
          hint="Honestly unknown — no data on record"
        />
      </div>
    </section>
  );
}
