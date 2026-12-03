// ACCESSMATE AI — interactive city map (OpenStreetMap + Leaflet)
//
// Renders real search results from the backend:
//   - POINTS (places, stops, stations, crossings) as group-styled
//     markers with distinct shapes per layer group.
//   - LINES (footways, pedestrian streets, steps, paths) as
//     polylines using the REAL way geometry from the backend — never
//     a centre point standing in for a road.
//   - The "evidence" overlay adds a ring to any feature that has
//     community accessibility evidence on record. It never implies a
//     feature is accessible or inaccessible.
// Records without valid coordinates/geometry are skipped.

import { useEffect, useRef, useMemo } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Polyline,
  Popup,
  CircleMarker,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const DEFAULT_CENTER = [22.9734, 78.6569];
const DEFAULT_ZOOM = 5;

// ── Layer styling ────────────────────────────────────────────────────────

export const LAYER_STYLES = {
  places: { color: "#8a8fa3", accent: "#6653d6", shape: "circle", label: "Places" },
  transport: { color: "#4d7cff", accent: "#4d7cff", shape: "square", label: "Public transport" },
  rail: { color: "#54e0ff", accent: "#54e0ff", shape: "diamond", label: "Railway / metro" },
  crossings: { color: "#ffb84d", accent: "#ffb84d", shape: "triangle", label: "Crossings & signals" },
  roads: { color: "#c9c4f0", accent: "#c9c4f0", shape: "line", label: "Roads & footpaths" },
};

const LINE_STYLES = {
  "highway=footway": { color: "#c9c4f0", weight: 4, dashArray: null },
  "highway=pedestrian": { color: "#4d7cff", weight: 5, dashArray: null },
  "highway=path": { color: "#8a8fa3", weight: 3, dashArray: "6 6" },
  "highway=steps": { color: "#ffb84d", weight: 4, dashArray: "3 6" },
  default: { color: "#c9c4f0", weight: 4, dashArray: null },
};

function lineStyleFor(place) {
  return LINE_STYLES[place.category] || LINE_STYLES.default;
}

function hasAnyEvidence(place) {
  return Object.values(place.accessibility || {}).some(
    (e) => e && e.status && e.status !== "unknown"
  );
}

// Which visual layer does a result belong to?
export function layerOf(place) {
  if (place.group === "places") return "places";
  if (place.kind === "line") return "roads";
  if (
    place.category === "crossings" ||
    place.category === "traffic-signals" ||
    place.category === "kerb-ramps" ||
    String(place.rawTags?.crossing) !== "undefined" ||
    place.rawTags?.kerb !== undefined ||
    place.rawTags?.highway === "crossing" ||
    place.rawTags?.highway === "traffic_signals"
  )
    return "crossings";
  if (place.group === "transport") {
    return place.rawTags?.railway ? "rail" : "transport";
  }
  return "places";
}

// Distinct shapes per layer group (divIcon → no image assets).
function pinIcon(style, hasEvidence) {
  const c = hasEvidence ? style.accent : style.color;
  const shape = style.shape;
  let inner = "";
  if (shape === "circle") {
    inner = `<span class="am-pin-dot" style="background:${c}"></span>`;
  } else if (shape === "square") {
    inner = `<span class="am-pin-shape am-pin-square" style="background:${c}"></span>`;
  } else if (shape === "diamond") {
    inner = `<span class="am-pin-shape am-pin-diamond" style="background:${c}"></span>`;
  } else if (shape === "triangle") {
    inner = `<span class="am-pin-shape am-pin-triangle" style="border-bottom-color:${c}"></span>`;
  }
  return L.divIcon({
    className: "am-pin",
    html: inner,
    iconSize: shape === "triangle" ? [18, 16] : [16, 16],
    iconAnchor: shape === "triangle" ? [9, 2] : [8, 8],
    popupAnchor: [0, -10],
  });
}

function isValidCoord(lat, lon) {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    (lat !== 0 || lon !== 0)
  );
}

// Fits the map to whatever is currently visible.
function FitVisible({ features }) {
  const map = useMap();

  useEffect(() => {
    const pts = [];
    for (const f of features) {
      if (f.kind === "line" && f.geometry) {
        pts.push(...f.geometry.map((p) => [p.lat, p.lon]));
      } else if (isValidCoord(f.latitude, f.longitude)) {
        pts.push([f.latitude, f.longitude]);
      }
    }
    if (pts.length === 1) map.setView(pts[0], 15);
    else if (pts.length > 1)
      map.fitBounds(L.latLngBounds(pts).pad(0.15), { animate: true });
  }, [features, map]);

  return null;
}

// ── Public feature label maps (shared with the details panel) ───────────

export function AccessibilityEvidence({ place }) {
  const entries = Object.entries(place.accessibility || {});
  return (
    <ul className="evidence-list">
      {entries.map(([key, e]) => {
        const hasEvidence = e.status && e.status !== "unknown";
        return (
          <li
            key={key}
            className={`evidence-row ${hasEvidence ? "has" : "is-unknown"}`}
          >
            <span className="evidence-feature">{key.replace(/_/g, " ")}</span>
            <span className={`evidence-status st-${e.status}`}>
              {hasEvidence
                ? `${e.status === "community_reported" ? "Community-reported" : e.status}${
                    e.value !== undefined ? ` (${e.value})` : ""
                  }`
                : "Unknown"}
            </span>
            {hasEvidence && e.sourceTag && (
              <span className="evidence-quote">
                source tag: {e.sourceTag}
                {e.value !== undefined ? ` = "${e.value}"` : ""}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ── Main component ──────────────────────────────────────────────────────
//
// layers: which visual layers are enabled, e.g.
//   { places: true, transport: true, rail: true, roads: true,
//     crossings: true, evidence: true }

export default function PlacesMap({
  places = [],
  selected = null,
  onSelect,
  layers,
}) {
  const markerRefs = useRef(new Map());

  const visible = useMemo(
    () => places.filter((p) => layers[layerOf(p)] !== false),
    [places, layers]
  );

  // Hard client-side render cap for performance: the backend already
  // bounds results, this is a final guard.
  const rendered = visible.slice(0, 120);

  const validPoints = rendered.filter((p) => p.kind !== "line");
  const validLines = rendered.filter(
    (p) => p.kind === "line" && Array.isArray(p.geometry) && p.geometry.length >= 2
  );

  return (
    <div className="map-wrap" role="region" aria-label="City accessibility map">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom={true}
        className="map-canvas map-dark"
        aria-label="Interactive map of city features"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {/* Lines: real geometry from the backend */}
        {validLines.map((place) => {
          const style = lineStyleFor(place);
          const selectedLine = selected?.id === place.id;
          return (
            <Polyline
              key={place.id}
              positions={place.geometry.map((p) => [p.lat, p.lon])}
              pathOptions={{
                color: style.color,
                weight: selectedLine ? style.weight + 3 : style.weight,
                dashArray: style.dashArray,
                opacity: selectedLine ? 1 : 0.85,
              }}
              eventHandlers={{ click: () => onSelect && onSelect(place) }}
            >
              <Popup>
                <strong>{place.name || `Unnamed ${place.category.replace("highway=", "")}`}</strong>
                <br />
                <span className="popup-category">{place.category}</span>
                <br />
                <span className="popup-address">
                  {hasAnyEvidence(place)
                    ? "Has community accessibility evidence"
                    : "No accessibility data on record"}
                </span>
              </Popup>
            </Polyline>
          );
        })}

        {/* Points: group-styled markers */}
        {validPoints.map((place) => {
          if (!isValidCoord(place.latitude, place.longitude)) return null;
          const layer = layerOf(place);
          const ev = layers.evidence && hasAnyEvidence(place);
          return (
            <Marker
              key={place.id}
              position={[place.latitude, place.longitude]}
              icon={pinIcon(LAYER_STYLES[layer], layers.evidence && hasAnyEvidence(place))}
              ref={(m) => {
                if (m) markerRefs.current.set(place.id, m);
                else markerRefs.current.delete(place.id);
              }}
              eventHandlers={{ click: () => onSelect && onSelect(place) }}
            >
              <Popup>
                <strong>{place.name || "Unnamed feature"}</strong>
                <br />
                <span className="popup-category">{place.category}</span>
                {place.address && (
                  <>
                    <br />
                    <span className="popup-address">{place.address}</span>
                  </>
                )}
              </Popup>
            </Marker>
          );
        })}

        {/* Evidence overlay: a ring on any feature with evidence on record */}
        {layers.evidence &&
          validPoints.map((place) => {
            if (!isValidCoord(place.latitude, place.longitude)) return null;
            if (!hasAnyEvidence(place)) return null;
            return (
              <CircleMarker
                key={`ev-${place.id}`}
                center={[place.latitude, place.longitude]}
                radius={12}
                pathOptions={{
                  color: "#54e0ff",
                  weight: 2,
                  fill: false,
                  dashArray: "2 4",
                }}
                interactive={false}
              />
            );
          })}

        <FitVisible
          features={selected ? [selected] : rendered}
          key={rendered.length}
        />
      </MapContainer>

      <div className="map-legend">
        {Object.entries(LAYER_STYLES).map(([key, s]) =>
          s.shape === "line" ? (
            <span key={key}>
              <span
                className="am-line-swatch"
                style={{ background: s.color }}
              />{" "}
              {s.label}
            </span>
          ) : (
            <span key={key}>
              <span
                className={`am-pin-shape am-mini am-pin-${
                  s.shape === "circle" ? "dot" : s.shape
                }`}
                style={
                  s.shape === "triangle"
                    ? { borderBottomColor: s.color }
                    : { background: s.color }
                }
              />{" "}
              {s.label}
            </span>
          )
        )}
        <span>
          <span className="am-pin-dot" style={{ background: "transparent", border: "2px dashed #54e0ff", boxShadow: "none" }} /> evidence
          on record
        </span>
      </div>
    </div>
  );
}
