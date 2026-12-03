// ACCESSMATE AI — search results section
//
// Renders the four states (loading, error, empty, success) of a place
// search: a results list on the left, the interactive map on the
// right, and a details panel for the selected place. All accessibility
// statuses come from the backend response — nothing is invented, and
// "unknown" is always shown as unknown.

import { useState } from "react";
import PlacesMap, { AccessibilityEvidence } from "./PlacesMap.jsx";

function StateMessage({ tone, title, text }) {
  return (
    <div className={`results-state ${tone}`} role="status" aria-live="polite">
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

export default function PlaceResults({ searchState }) {
  const { status, query, data, error } = searchState;
  // status: "idle" | "loading" | "error" | "empty" | "success"
  const [selected, setSelected] = useState(null);

  // Reset selection whenever a new search's results arrive.
  const results = data?.results || [];
  const resultsKey = (data?.results || []).map((r) => r.id).join(",");
  const [lastKey, setLastKey] = useState("");
  if (resultsKey !== lastKey) {
    setLastKey(resultsKey);
    if (selected) setSelected(null);
  }

  function selectPlace(place) {
    setSelected(place);
  }

  if (status === "idle") return null;

  if (status === "loading") {
    return (
      <section className="section results-section" aria-label="Search results">
        <div className="container">
          <StateMessage
            tone="loading"
            title="Searching…"
            text={`Looking for places matching "${query}" on OpenStreetMap data for India.`}
          />
        </div>
      </section>
    );
  }

  if (status === "error") {
    return (
      <section className="section results-section" aria-label="Search results">
        <div className="container">
          <StateMessage
            tone="error"
            title="Search failed"
            text={error || "Something went wrong while searching."}
          />
        </div>
      </section>
    );
  }

  if (status === "empty") {
    return (
      <section className="section results-section" aria-label="Search results">
        <div className="container">
          <StateMessage
            tone="empty"
            title="No places found"
            text={`The search for "${query}" completed, but no matching named places were found within 3 km of the matched location in OpenStreetMap. Try a nearby city or a different category (e.g. "hospitals in Jalandhar").`}
          />
        </div>
      </section>
    );
  }

  const active =
    selected && results.find((r) => r.id === selected.id)
      ? selected
      : null;

  return (
    <section
      className="section results-section"
      aria-labelledby="results-heading"
    >
      <div className="container">
        <div className="section-head">
          <h2 id="results-heading">
            {data.count} place{data.count === 1 ? "" : "s"} found for
            &ldquo;{query}&rdquo;
          </h2>
          <p>
            Near {data.location?.name}. Data from OpenStreetMap. Pin colour
            shows whether any accessibility evidence exists — never whether
            a place is accessible.
          </p>
        </div>

        <div className="results-layout">
          {/* Results list */}
          <div className="results-list" role="list" aria-label="Place results">
            {results.map((place) => (
              <button
                key={place.id}
                type="button"
                role="listitem"
                className={`result-item${active?.id === place.id ? " selected" : ""}`}
                onClick={() => selectPlace(place)}
                aria-pressed={active?.id === place.id}
              >
                <strong className="result-name">{place.name}</strong>
                <span className="result-category">{place.category}</span>
                {place.address && (
                  <span className="result-address">{place.address}</span>
                )}
              </button>
            ))}
          </div>

          {/* Map */}
          <PlacesMap
            places={results}
            selected={active}
            onSelect={selectPlace}
          />
        </div>

        {/* Selected place details */}
        {active && (
          <div className="place-detail card">
            <h3>{active.name}</h3>
            <p className="place-meta">
              <span className="result-category">{active.category}</span>
              {active.address && <> · {active.address}</>}
            </p>
            <p className="place-evidence-intro">
              Accessibility evidence from OpenStreetMap (community-contributed).
              Where nothing is recorded, the status is honestly unknown.
            </p>
            <AccessibilityEvidence place={active} />
            <p className="place-source">
              Source: OpenStreetMap · place id {active.id}
              {active.rawTags && Object.keys(active.rawTags).length > 0 && (
                <> · tags: {Object.keys(active.rawTags).join(", ")}</>
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
