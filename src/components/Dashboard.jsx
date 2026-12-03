// ACCESSMATE AI — city accessibility intelligence dashboard
//
// The main application shell: search, map with layer toggles and
// category filters, results list, selected-feature details, and
// analytics computed only from retrieved data. The evidence rules of
// the platform are enforced everywhere: unknown stays unknown.

import { useState, useMemo } from "react";
import { searchPlaces } from "../api/places.js";
import PlacesMap, { AccessibilityEvidence, layerOf } from "./PlacesMap.jsx";
import Sidebar from "./Sidebar.jsx";
import Analytics from "./Analytics.jsx";

// ── Location detection (honest, user-triggered) ─────────────────────────

function DetectLocation({ onDetect }) {
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState(null);

  function handleDetect() {
    if (!navigator.geolocation) {
      setError("Your browser does not support location detection.");
      return;
    }
    setStatus("waiting");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Coordinates are kept in memory only, never displayed raw
        // or stored. A future nearby-search will use them.
        onDetect({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setStatus("idle");
      },
      (err) => {
        setStatus("error");
        setError(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied. You can still search by typing a city or PIN code."
            : "We couldn't determine your location right now. Please type a city, landmark or PIN code."
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  return (
    <div className="detect-wrap">
      <button
        type="button"
        className="detect-btn"
        onClick={handleDetect}
        disabled={status === "waiting"}
        aria-label={status === "waiting" ? "Detecting your location" : "Use my location"}
      >
        <span aria-hidden="true">📍</span>
        {status === "waiting" ? "Detecting…" : "Use my location"}
      </button>
      {error && (
        <p className="detect-status" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// ── Suggested searches ──────────────────────────────────────────────────

const SUGGESTIONS = [
  "restaurants in Phagwara",
  "hospitals in Jalandhar",
  "bus stops in Jalandhar",
  "railway stations in Phagwara",
  "footways in Jalandhar",
  "crossings in Phagwara",
];

// Layer toggle definitions (Phase 2 map layers).
const LAYER_TOGGLES = [
  { key: "places", label: "Places" },
  { key: "transport", label: "Transport" },
  { key: "rail", label: "Rail / Metro" },
  { key: "roads", label: "Roads & Footpaths" },
  { key: "crossings", label: "Crossings" },
  { key: "evidence", label: "Evidence overlay" },
];

export default function Dashboard() {
  const [view, setView] = useState("overview");
  const [query, setQuery] = useState("");
  const [searchState, setSearchState] = useState({ status: "idle" });
  const [selected, setSelected] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [layers, setLayers] = useState({
    places: true,
    transport: true,
    rail: true,
    roads: true,
    crossings: true,
    evidence: true,
  });

  const results = searchState.data?.results || [];

  async function runSearch(q) {
    setQuery(q);
    setSearchState({ status: "loading", query: q });
    setSelected(null);
    try {
      const data = await searchPlaces(q);
      if (data?.success && Array.isArray(data.results) && data.results.length > 0) {
        setSearchState({ status: "success", query: q, data });
      } else if (data?.success) {
        setSearchState({ status: "empty", query: q, data });
      } else {
        setSearchState({
          status: "error",
          query: q,
          error: data?.error || "The search returned no usable response.",
        });
      }
    } catch (err) {
      setSearchState({ status: "error", query: q, error: err.message });
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (query.trim()) runSearch(query.trim());
  }

  // Group-specific views force their layer on and others off.
  const viewLayers = useMemo(() => {
    if (view === "places")
      return { ...layers, places: true, transport: false, rail: false, roads: false, crossings: false };
    if (view === "transport")
      return { ...layers, transport: true, rail: true, places: false, roads: false, crossings: false };
    if (view === "roads")
      return { ...layers, roads: true, crossings: true, places: false, transport: false, rail: false };
    return layers;
  }, [view, layers]);

  // Group view implies a category pre-filter as well.
  const groupOfView = { places: "places", transport: "transport", roads: "pedestrian" }[view];

  const categories = useMemo(() => {
    const set = new Set(results.map((r) => r.category));
    return ["all", ...[...set].sort()];
  }, [results]);

  const filteredResults = useMemo(() => {
    let list = results;
    if (groupOfView) list = list.filter((r) => r.group === groupOfView);
    if (categoryFilter !== "all")
      list = list.filter((r) => r.category === categoryFilter);
    return list;
  }, [results, groupOfView, categoryFilter]);

  const active =
    selected && results.find((r) => r.id === selected.id) ? selected : null;

  const stats = useMemo(
    () => ({
      total: results.length,
    }),
    [results]
  );

  const showMapArea = ["explore", "places", "transport", "roads"].includes(view);

  return (
    <div className="app-shell">
      <Sidebar active={view} onSelect={setView} stats={stats} />

      <div className="main-col">
        {/* Header */}
        <header className="dash-header glass" role="banner">
          <div className="header-title">
            <h1>City Accessibility Intelligence</h1>
            <p className="muted">
              Discover places, transport and pedestrian infrastructure —
              with honest evidence for every accessibility claim.
            </p>
          </div>
          <form className="header-search" role="search" onSubmit={handleSubmit}>
            <label htmlFor="city-search" className="sr-only">
              Search features in a city
            </label>
            <input
              id="city-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. footways in Jalandhar"
              aria-describedby="search-help"
            />
            <button type="submit" className="btn btn-primary">
              Search
            </button>
            <DetectLocation
              onDetect={() =>
                setSearchState({
                  status: "error",
                  error:
                    "Your location has been detected. Nearby discovery will be available once a nearby search is wired to Overpass.",
                })
              }
            />
          </form>
          <p id="search-help" className="header-help muted">
            Category + city. Try &ldquo;bus stops in Jalandhar&rdquo;,
            &ldquo;footpaths in Phagwara&rdquo;, &ldquo;hospitals in Delhi&rdquo;.
          </p>
        </header>

        {/* Loading / error / empty banners */}
        {searchState.status === "loading" && (
          <div className="state-banner glass" role="status" aria-live="polite">
            Searching OpenStreetMap for &ldquo;{searchState.query}&rdquo;…
          </div>
        )}
        {searchState.status === "error" && (
          <div className="state-banner glass error" role="alert">
            {searchState.error}
          </div>
        )}
        {searchState.status === "empty" && (
          <div className="state-banner glass empty" role="status">
            No features found for &ldquo;{searchState.query}&rdquo;. Try a
            nearby city or another category.
          </div>
        )}

        <main id="main" className="dash-main">
          {/* Overview */}
          {view === "overview" && (
            <>
              <section className="glass panel">
                <h2>What ACCESSMATE maps</h2>
                <p className="muted">
                  Places and buildings, public transportation, roads and
                  footpaths, pedestrian infrastructure and public spaces —
                  across India, on OpenStreetMap data.
                </p>
                <div className="suggestion-row">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="chip"
                      onClick={() => {
                        runSearch(s);
                        setView("explore");
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="muted small">
                  Every feature carries an evidence status. A bus stop
                  existing says nothing about the bus. A footway existing
                  says nothing about its surface. Where we have no data, we
                  say <strong>unknown</strong>.
                </p>
              </section>
              <Analytics data={searchState.data} query={searchState.query} />
            </>
          )}

          {/* Map views */}
          {showMapArea && (
            <>
              <section className="panel map-panel" aria-label="Map and results">
                {/* Controls */}
                <div className="map-controls glass">
                  <div className="layer-toggles" role="group" aria-label="Map layers">
                    {LAYER_TOGGLES.map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        className={`chip toggle ${viewLayers[t.key] ? "on" : "off"}`}
                        aria-pressed={viewLayers[t.key]}
                        onClick={() => setLayers({ ...layers, [t.key]: !layers[t.key] })}
                      >
                        {viewLayers[t.key] ? "✓ " : ""}
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="category-filter">
                    <label htmlFor="cat-filter" className="muted small">
                      Category
                    </label>
                    <select
                      id="cat-filter"
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                    >
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="results-layout">
                  <div className="results-list" role="list" aria-label="Feature results">
                    {filteredResults.length === 0 && (
                      <p className="muted list-empty">
                        {searchState.status === "idle"
                          ? "Run a search to populate this list."
                          : "No features match the current filters."}
                      </p>
                    )}
                    {filteredResults.map((place) => (
                      <button
                        key={place.id}
                        type="button"
                        role="listitem"
                        className={`result-item${active?.id === place.id ? " selected" : ""}`}
                        onClick={() => setSelected(place)}
                        aria-pressed={active?.id === place.id}
                      >
                        <strong className="result-name">
                          {place.name || `Unnamed ${place.category.replace(/^[a-z_]+=/, "")}`}
                        </strong>
                        <span className="result-category">
                          {place.group} · {place.kind}
                        </span>
                        <span className="result-address">{place.category}</span>
                      </button>
                    ))}
                  </div>
                  <PlacesMap
                    places={filteredResults}
                    selected={active}
                    onSelect={setSelected}
                    layers={viewLayers}
                  />
                </div>
              </section>

              {/* Selected feature details */}
              {active && (
                <section className="panel glass detail-panel" aria-label="Feature details">
                  <h2>{active.name || "Unnamed feature"}</h2>
                  <p className="place-meta muted">
                    {active.category} · {active.group} · {active.kind} · id{" "}
                    {active.id}
                    {active.address ? ` · ${active.address}` : ""}
                  </p>
                  <p className="muted small">
                    Accessibility evidence (OpenStreetMap, community-contributed).
                    Unknown means no data on record — never a claim either way.
                  </p>
                  <AccessibilityEvidence place={active} />
                  {active.rawTags && Object.keys(active.rawTags).length > 0 && (
                    <p className="place-source">
                      OSM tags: {Object.keys(active.rawTags).join(", ")}
                    </p>
                  )}
                </section>
              )}
            </>
          )}

          {/* Reports */}
          {view === "reports" && (
            <section className="glass panel" aria-label="Accessibility reports">
              <h2>Accessibility reports</h2>
              <p className="muted">
                Community reports are not live yet. When this stage ships,
                every report will be attached to a specific feature with a
                timestamp and will mark its evidence as{" "}
                <strong>community_reported</strong> — never independently
                verified. No fake reviews or ratings will ever be shown.
              </p>
            </section>
          )}

          {/* Analytics */}
          {view === "analytics" && (
            <Analytics data={searchState.data} query={searchState.query} />
          )}
        </main>

        <footer className="dash-footer muted">
          ACCESSMATE AI · India-wide · map data © OpenStreetMap contributors ·
          unknown means unknown
        </footer>
      </div>
    </div>
  );
}
