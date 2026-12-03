// ACCESSMATE AI — interactive results map (OpenStreetMap + Leaflet)
//
// Renders real search results from the backend as markers.
//   - Only real coordinates from the backend are ever plotted;
//     records without valid coordinates are skipped.
//   - A sensible India-wide default view is shown before any search.
//   - Marker colour reflects whether any community accessibility
//     evidence EXISTS for the place — it never implies the place is
//     accessible or inaccessible. The legend and popups say exactly
//     what the data says, and "unknown" is always clearly visible.

import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Default view: India, before any search results exist.
const DEFAULT_CENTER = [22.9734, 78.6569];
const DEFAULT_ZOOM = 5;

// Feature labels, matching the backend's six tracked features.
const FEATURE_LABELS = [
  ["wheelchair_access", "Wheelchair access"],
  ["accessible_restroom", "Accessible restroom"],
  ["accessible_parking", "Accessible parking"],
  ["accessible_seating", "Accessible seating"],
  ["lifts_elevators", "Lifts & elevators"],
  ["visual_accessibility", "Visual accessibility"],
];

const STATUS_LABELS = {
  provider_listed: "Provider-listed",
  independently_verified: "Independently verified",
  community_reported: "Community-reported",
  unverified_text: "Unverified text",
  unknown: "Unknown",
};

function isValidCoord(lat, lon) {
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    (lat !== 0 || lon !== 0) && // 0/0 is always invalid for us
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

// Does this place have ANY community accessibility evidence at all?
function hasAnyEvidence(place) {
  return Object.values(place.accessibility || {}).some(
    (e) => e && e.status && e.status !== "unknown"
  );
}

// Coloured pin via divIcon (avoids Leaflet's default image assets,
// which do not resolve cleanly under Vite).
function pinIcon(hasEvidence) {
  const colour = hasEvidence ? "#4c3bb0" : "#8a8fa3"; // accent vs grey
  return L.divIcon({
    className: "am-pin",
    html: `<span class="am-pin-dot" style="background:${colour}"></span>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    popupAnchor: [0, -10],
  });
}

// Fits the map to the markers whenever a new result set arrives.
function FitBounds({ places }) {
  const map = useMap();

  useEffect(() => {
    const coords = places
      .filter((p) => isValidCoord(p.latitude, p.longitude))
      .map((p) => [p.latitude, p.longitude]);

    if (coords.length === 1) {
      map.setView(coords[0], 15);
    } else if (coords.length > 1) {
      map.fitBounds(L.latLngBounds(coords).pad(0.15), {
        animate: true,
      });
    }
  }, [places, map]);

  return null;
}

// Pans to and opens the popup of the currently selected place.
function FocusSelected({ selected, markerRefs }) {
  const map = useMap();

  useEffect(() => {
    if (!selected) return;
    const entry = markerRefs.current.get(selected.id);
    if (entry) {
      map.panTo(entry.getLatLng(), { animate: true });
      entry.openPopup();
    }
  }, [selected, map, markerRefs]);

  return null;
}

// One place's accessibility evidence table, shown in popups and the
// details panel alike. Unknown statuses are shown as unknown — never
// converted into accessible or inaccessible.
export function AccessibilityEvidence({ place }) {
  const acc = place.accessibility || {};

  return (
    <ul className="evidence-list">
      {FEATURE_LABELS.map(([key, label]) => {
        const e = acc[key] || { status: "unknown" };
        const hasEvidence = e.status && e.status !== "unknown";
        return (
          <li key={key} className={`evidence-row ${hasEvidence ? "has" : "is-unknown"}`}>
            <span className="evidence-feature">{label}</span>
            <span
              className={`evidence-status st-${e.status}`}
              title={STATUS_LABELS[e.status] || e.status}
            >
              {hasEvidence
                ? `${STATUS_LABELS[e.status] || e.status}${
                    e.value !== undefined ? ` (${e.value})` : ""
                  }`
                : "Unknown"}
            </span>
            {/* Evidence source: the actual OSM tag, quoted as-is */}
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

export default function PlacesMap({ places = [], selected = null, onSelect }) {
  const markerRefs = useRef(new Map());
  const valid = places.filter((p) => isValidCoord(p.latitude, p.longitude));

  return (
    <div className="map-wrap" role="region" aria-label="Search results map">
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom={true}
        className="map-canvas"
        aria-label="Interactive map of search results"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {valid.map((place) => (
          <Marker
            key={place.id}
            position={[place.latitude, place.longitude]}
            icon={pinIcon(hasAnyEvidence(place))}
            ref={(m) => {
              if (m) markerRefs.current.set(place.id, m);
              else markerRefs.current.delete(place.id);
            }}
            eventHandlers={{
              click: () => onSelect && onSelect(place),
            }}
          >
            <Popup>
              <strong>{place.name || "Unnamed place"}</strong>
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
        ))}

        <FitBounds places={valid} />
        <FocusSelected selected={selected} markerRefs={markerRefs} />
      </MapContainer>

      <div className="map-legend">
        <span>
          <span className="am-pin-dot" style={{ background: "#4c3bb0" }} /> has
          community evidence on record
        </span>
        <span>
          <span className="am-pin-dot" style={{ background: "#8a8fa3" }} /> no
          accessibility data yet (unknown)
        </span>
      </div>
      {places.length > valid.length && (
        <p className="map-skipnote">
          {places.length - valid.length} result(s) without valid coordinates
          were not shown on the map.
        </p>
      )}
    </div>
  );
}
