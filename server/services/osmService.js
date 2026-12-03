// ACCESSMATE AI — OpenStreetMap discovery service
//
// Two public endpoints of the OSM ecosystem, used with their fair-use rules:
//
//   1. Nominatim (geocoding): max 1 request/second, descriptive
//      User-Agent required. https://nominatim.openstreetmap.org
//   2. Overpass API (place data around a coordinate): public mirrors,
//      also kept to 1 request/second for safety.
//
// Both are called ONLY when a user submits a search — never as
// autocomplete. All external calls use Node's built-in fetch.
//
// Accessibility evidence: reported ONLY when a place's OSM tags actually
// contain the relevant key. A place's category or name NEVER implies
// accessibility. OSM tags are community-contributed, so any present
// evidence is labeled community_reported. Missing tags → unknown.

import {
  parseQuery,
  overpassFilterFor,
  categoryNameFor,
  outputModeFor,
} from "../lib/placesCategories.js";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";

// Overpass instances, in preference order.
//   ASIA endpoint: covers the platform's primary region (India) — tried
//     FIRST. An empty valid response is NOT final (coverage boundaries
//     are uncertain), so we continue to the worldwide endpoints below.
//   PLANET instances mirror the full worldwide OSM dataset: a valid
//   response (even an empty one) is authoritative for Indian queries.
//   REGIONAL instances only carry part of the world: an empty response
//   from them means "I don't have this region", not "nothing exists",
//   so we only accept a non-empty response from them.
const OVERPASS_ASIA = ["https://ovp.dresel.systems/api-as/interpreter"];
const OVERPASS_PLANET = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.osm-mannheim.de/api/interpreter",
  "https://overpass.osm.jp/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];
const OVERPASS_REGIONAL = ["https://overpass.osm.ch/api/interpreter"];

const USER_AGENT =
  "ACCESSMATE-AI/1.0 (accessibility discovery project; hackathon demo)";

const SEARCH_RADIUS_M = 3000; // per spec: 3 km radius
const REQUEST_TIMEOUT_MS = 15000; // per-request timeout
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes, per spec

// ── Cross-request rate limiting: minimum 1 second between ANY external
// request the app makes (shared by Nominatim and Overpass). ────────────────

let lastExternalRequestAt = 0;

async function rateLimitedFetch(url, options) {
  const wait = 1000 - (Date.now() - lastExternalRequestAt);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastExternalRequestAt = Date.now();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        "Accept-Language": "en",
        ...(options?.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

// ── In-memory cache (5 minutes) ───────────────────────────────────────────

const cache = new Map(); // key → { value, expiresAt }

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

// ── Errors ────────────────────────────────────────────────────────────────

export class PlacesError extends Error {
  constructor(message, { code, status } = {}) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ── Step 1: geocode the location via Nominatim ────────────────────────────

async function geocode(whereText) {
  const url = `${NOMINATIM_URL}?q=${encodeURIComponent(whereText)}&format=json&limit=1&countrycodes=in`;

  let res;
  try {
    res = await rateLimitedFetch(url, { method: "GET" });
  } catch (err) {
    throw new PlacesError("The geocoding service could not be reached.", {
      code: "GEOCODE_UNREACHABLE",
      status: 502,
    });
  }

  // Per spec: do not retry 403/429 (rate limited) — surface a clear error.
  if (res.status === 403 || res.status === 429) {
    throw new PlacesError(
      "The geocoding service is rate-limiting us. Please try again in a minute.",
      { code: "GEOCODE_RATE_LIMITED", status: 429 }
    );
  }
  if (!res.ok) {
    throw new PlacesError("The geocoding service returned an error.", {
      code: "GEOCODE_ERROR",
      status: 502,
    });
  }

  const hits = await res.json().catch(() => []);
  if (!Array.isArray(hits) || hits.length === 0) {
    throw new PlacesError(
      `We couldn't find a location for "${whereText}". Try a city, locality or landmark name.`,
      { code: "LOCATION_NOT_FOUND", status: 404 }
    );
  }

  const hit = hits[0];
  return {
    name: hit.display_name || hit.name || whereText,
    lat: parseFloat(hit.lat),
    lon: parseFloat(hit.lon),
  };
}

// ── Step 2: query Overpass for nearby places ─────────────────────────────

// Query Overpass instances in order; return the first successful,
// valid JSON response with element data.
//
// The single-request-per-second rate limit applies ACROSS all
// instances, so a failed attempt still waits a full second before
// the next.
//
// Planet instances: any valid response is final — including an
//   empty one ("genuinely nothing near this location").
// Regional instances: only a NON-EMPTY response is accepted;
//   empty means "this mirror doesn't cover that region", and we
//   move on. If everything fails, we report unavailability —
//   we never fabricate places.
async function overpassSearch(location, filter, outputMode = "center") {
  const outClause = outputMode === "geom" ? "out geom;" : "out center;";
  const around = `(around:${SEARCH_RADIUS_M},${location.lat},${location.lon})`;
  const scopedFilter = filter.replace(
    /\b(nwr|node|way|relation)\b/g,
    `$1${around}`
  );
  const terminatedFilter = scopedFilter.trimEnd().endsWith(";")
    ? scopedFilter
    : `${scopedFilter};`;
  const query = `[out:json][timeout:25];
(
  ${terminatedFilter}
);
${outClause}`;

  const tryInstance = async (instanceUrl, acceptEmpty) => {
    let res;

    try {
      res = await rateLimitedFetch(instanceUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(query)}`,
      });
    } catch (err) {
      console.error("[Overpass] NETWORK ERROR:", instanceUrl, err.message);
      return { error: "unreachable" };
    }

    console.log("[Overpass] HTTP:", instanceUrl, res.status);

    if (res.status === 403 || res.status === 429) {
      return { error: "rate_limited" };
    }

    if (!res.ok) {
      const errorBody = await res.text().catch(() => "");
      console.error("[Overpass] ERROR BODY:", instanceUrl, res.status, errorBody.slice(0, 1200));
      return { error: "bad_status" };
    }

    const data = await res.json().catch(() => null);

    console.log(
      "[Overpass] BODY:",
      instanceUrl,
      JSON.stringify(data).slice(0, 700)
    );

    if (!data || !Array.isArray(data.elements) || data.remark) {
      return { error: "malformed" };
    }

    console.log("[Overpass] ELEMENT COUNT:", instanceUrl, data.elements.length);

    if (data.elements.length === 0 && !acceptEmpty) {
      return { error: "no_regional_data" };
    }

    return { elements: data.elements };
  };

  let lastErrorKind = null;

  // 1. Asia endpoint: accept non-empty results only.
  for (const url of OVERPASS_ASIA) {
    const result = await tryInstance(url, true);

    if (result.elements?.length > 0) {
      return result.elements;
    }

    lastErrorKind = result.error;
  }

  // 2. Worldwide endpoints: a valid empty response is authoritative.
  for (const url of OVERPASS_PLANET) {
    const result = await tryInstance(url, true);

    if (result.elements) {
      return result.elements;
    }

    lastErrorKind = result.error;
  }

  // 3. Regional endpoints: accept non-empty results only.
  for (const url of OVERPASS_REGIONAL) {
    const result = await tryInstance(url, false);

    if (result.elements?.length > 0) {
      return result.elements;
    }

    lastErrorKind = result.error;
  }

  const messages = {
    unreachable: "The Overpass service could not be reached.",
    rate_limited:
      "The place data service is rate-limiting us. Please try again in a minute.",
    bad_status: "The Overpass service returned an error.",
    malformed: "The Overpass service returned malformed data.",
    no_regional_data: "No usable regional map data was returned.",
  };

  throw new PlacesError(
    messages[lastErrorKind] || "The Overpass service could not be reached.",
    {
      code:
        lastErrorKind === "rate_limited"
          ? "OVERPASS_RATE_LIMITED"
          : "OVERPASS_UNAVAILABLE",
      status: lastErrorKind === "rate_limited" ? 429 : 502,
    }
  );
}

// ── Normalization: OSM element → ACCESSMATE result ───────────────────────

// ── Accessibility attributes per layer group ────────────────────────────
//
// A feature is only ever reported when one of its tag keys (or its
// value test) actually passes on the element. A place's category or
// name NEVER implies accessibility. OSM tags are community-
// contributed, so present evidence is labeled community_reported.
// A bus stop existing says NOTHING about the bus being wheelchair-
// accessible — only tags on the stop itself are ever reported.
//
// valueTest: optional predicate over the whole tag object, for cases
// where the evidence is a tag VALUE (e.g. crossing=traffic_signals).

const ACCESSIBILITY_TAG_MAP = {
  // Places: buildings and venues
  places: [
    ["wheelchair_access", ["wheelchair", "wheelchair:description", "stepfree"]],
    ["accessible_restroom", ["toilets:wheelchair", "toilets:disabled"]],
    ["accessible_parking", ["capacity:disabled", "disabled_parking"]],
    ["accessible_seating", ["indoor_seating:wheelchair"]],
    ["lifts_elevators", ["elevator", "lift"]],
    ["visual_accessibility", ["tactile_paving", "blind", "description:blind"]],
  ],
  // Transport: stops, stations and platforms (NOT the vehicles)
  transport: [
    ["wheelchair_boarding", ["wheelchair"]],
    ["step_free_platform", ["kerb:height", "step_free", "level"]],
    ["tactile_paving", ["tactile_paving"]],
    ["shelter", ["shelter"]],
    ["seating_bench", ["bench"]],
  ],
  // Pedestrian: footways, crossings, kerbs
  pedestrian: [
    ["kerb_ramps", ["kerb"], (tags) => tags.kerb === "flush" || tags.kerb === "lowered"],
    ["tactile_paving", ["tactile_paving"]],
    ["crossing_signalled", ["crossing:signals", "traffic_signals:crossing"], (tags) =>
      tags.crossing === "traffic_signals" || tags["crossing:signals"] === "yes"],
    ["surface_condition", ["surface", "smoothness"]],
    ["steps_or_barriers", ["step_count", "barrier", "conveying"]],
    ["wheelchair_usable", ["wheelchair"]],
  ],
};

function buildAccessibilityEvidence(tags, group = "places") {
  const features = ACCESSIBILITY_TAG_MAP[group] || ACCESSIBILITY_TAG_MAP.places;
  const evidence = {};

  for (const [feature, tagKeys, valueTest] of features) {
    let found = null;
    for (const key of tagKeys) {
      if (tags[key] !== undefined && tags[key] !== "") {
        found = { key, value: tags[key] };
        break;
      }
    }
    // A value test that fails is NOT evidence (e.g. kerb=raised is not
    // a ramp) — it stays unknown rather than being miscounted.
    if (found && valueTest && !valueTest(tags)) found = null;

    if (found) {
      evidence[feature] = {
        status: "community_reported",
        sourceTag: found.key,
        value: found.value,
      };
    } else {
      evidence[feature] = { status: "unknown" };
    }
  }
  return evidence;
}

function buildAddress(tags) {
  const parts = [
    tags["addr:housenumber"],
    tags["addr:street"],
    tags["addr:suburb"],
    tags["addr:city"] || tags["addr:town"] || tags["addr:village"],
    tags["addr:state"],
    tags["addr:postcode"],
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

function inferCategoryLabel(tags) {
  if (tags.amenity) return `amenity=${tags.amenity}`;
  if (tags.highway) return `highway=${tags.highway}`;
  if (tags.railway) return `railway=${tags.railway}`;
  if (tags.public_transport) return `public_transport=${tags.public_transport}`;
  if (tags.shop) return `shop=${tags.shop}`;
  if (tags.tourism) return `tourism=${tags.tourism}`;
  if (tags.leisure) return `leisure=${tags.leisure}`;
  if (tags.office) return `office=${tags.office}`;
  return "place";
}

// Relevant raw tags we pass through to the client (small, useful subset).
const RAW_TAG_KEYS = [
  "amenity",
  "shop",
  "tourism",
  "leisure",
  "highway",
  "railway",
  "public_transport",
  "footway",
  "kerb",
  "crossing",
  "surface",
  "smoothness",
  "incline",
  "step_count",
  "ramp",
  "ramp:wheelchair",
  "cuisine",
  "opening_hours",
  "phone",
  "website",
  "shelter",
  "bench",
  "wheelchair",
  "toilets:wheelchair",
  "capacity:disabled",
  "tactile_paving",
  "stepfree",
  "wheelchair:description",
  "description",
];

// ── Old buildAccessibilityEvidence already removed — see group-aware
//    version above. ──────────────────────────────────────────────────────

function normalizeElement(element, group, outputMode) {
  const tags = element.tags || {};
  const name = tags.name || tags["name:en"] || null;

  // Geometry handling:
  //   - Nodes and `out center` ways → point (latitude/longitude).
  //   - `out geom` ways → the REAL way geometry (array of lat/lon),
  //     rendered as a polyline. A centre point is never substituted
  //     for a linear feature's geometry, and no coordinates are ever
  //     fabricated.
  const hasGeom =
    outputMode === "geom" && Array.isArray(element.geometry) && element.geometry.length >= 2;

  const lat = element.lat ?? element.center?.lat ?? null;
  const lon = element.lon ?? element.center?.lon ?? null;

  const result = {
    id: `${element.type}/${element.id}`,
    kind: hasGeom ? "line" : "point",
    group,
    name,
    category: inferCategoryLabel(tags),
    latitude: hasGeom ? null : lat,
    longitude: hasGeom ? null : lon,
    address: buildAddress(tags),
    rawTags: Object.fromEntries(
      RAW_TAG_KEYS.filter((k) => tags[k] !== undefined).map((k) => [k, tags[k]])
    ),
    accessibility: buildAccessibilityEvidence(tags, group),
  };

  if (hasGeom) {
    result.geometry = element.geometry
      .filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))
      .map((p) => ({ lat: p.lat, lon: p.lon }));
    // A degenerate geometry is not a line.
    if (result.geometry.length < 2) {
      result.kind = "point";
      result.geometry = undefined;
      // Without node/centre coordinates there is nothing to plot.
      result.latitude = lat;
      result.longitude = lon;
    }
  }

  return result;
}

// Result caps per group. Pedestrian infrastructure is made of many
// short linear features, so a slightly higher cap is allowed; the
// geographic radius already bounds the query.
const MAX_RESULTS_BY_GROUP = { places: 20, transport: 20, pedestrian: 50 };

// ── Public entry point ───────────────────────────────────────────────────

export async function searchPlaces(q) {
  const cacheKey = `q:${q.trim().toLowerCase()}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const { whereText, whatEntry, group, normalizedQuery } = parseQuery(q);
  const outputMode = outputModeFor(whatEntry);

  // Step 1: where
  const location = await geocode(whereText);

  // Step 2: what, near the where
  const elements = await overpassSearch(
    location,
    overpassFilterFor(whatEntry),
    outputMode
  );

  // Normalize. Places must be NAMED (an unnamed building is noise);
  // transport stops and pedestrian features may be unnamed (real
  // infrastructure like nameless footways and platforms) — they are
  // labelled by category on the client. Points need coordinates;
  // lines need a real geometry of ≥ 2 points.
  const results = elements
    .map((el) => normalizeElement(el, group, outputMode))
    .filter((r) => {
      if (group === "places" && r.name === null) return false;
      if (r.kind === "line") return r.geometry && r.geometry.length >= 2;
      return r.latitude !== null && r.longitude !== null;
    })
    .slice(0, MAX_RESULTS_BY_GROUP[group] || 20);

  const response = {
    success: true,
    query: normalizedQuery,
    location: {
      name: location.name,
      lat: location.lat,
      lon: location.lon,
    },
    group,
    category: categoryNameFor(whatEntry),
    count: results.length,
    results,
  };

  cacheSet(cacheKey, response);
  return response;
}

// Test hook: clear cache between tests (NOT used by routes).
export function __clearCacheForTests() {
  cache.clear();
  lastExternalRequestAt = 0;
}
