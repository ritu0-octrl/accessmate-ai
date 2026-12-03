// ACCESSMATE AI — Stage 3A tests (no live external API calls)
//
// Run with:  node test/places.test.js   (from the server/ directory)
//
// Strategy: globalThis.fetch is replaced with a mock that answers
// Nominatim and Overpass requests with canned, realistic OSM JSON.
// The real router is mounted on an ephemeral local port, so we test
// through the full HTTP path without any network access.

import express from "express";
import placesRoutes from "../routes/places.js";
import { __clearCacheForTests } from "../services/osmService.js";

// ── Mock external services ────────────────────────────────────────────────

let realFetch;

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const NOMINATIM_HIT = [
  {
    place_id: 12345,
    display_name: "Phagwara, Kapurthala district, Punjab, India",
    lat: "31.2241",
    lon: "75.7651",
  },
];

// URL classifiers used by the mocks.
function isNominatim(u) { return u.includes("nominatim"); }
function isAsia(u) { return u.includes("ovp.dresel.systems"); }
function isPlanet(u) { return u.includes("overpass"); }

function overpassResponse(elements) {
  return { elements };
}

// A named place WITH an accessibility tag, one WITHOUT any tags,
// and one with NO name (must be filtered out).
const MIXED_ELEMENTS = [
  {
    type: "node",
    id: 1001,
    lat: 31.2245,
    lon: 75.7655,
    tags: {
      amenity: "restaurant",
      name: "Haveli Restaurant",
      "addr:street": "GT Road",
      "addr:city": "Phagwara",
      cuisine: "north_indian",
      wheelchair: "yes",
      "toilets:wheelchair": "limited",
    },
  },
  {
    type: "node",
    id: 1002,
    lat: 31.2250,
    lon: 75.7660,
    tags: {
      amenity: "cafe",
      name: "Chai Point",
    },
  },
  {
    type: "node",
    id: 1003,
    lat: 31.2255,
    lon: 75.7665,
    tags: {
      amenity: "restaurant",
      // no name → must not appear in results
    },
  },
];

// ── Test harness ─────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log(`  ✅ ${name}`);
  } else {
    failed++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function withMockedFetch(handler, fn) {
  realFetch = globalThis.fetch;
  // The mock only intercepts EXTERNAL urls; requests to our own test
  // server (127.0.0.1) pass through to the real fetch.
  const mock = (url, options) => {
    const u = String(url);
    if (u.includes("127.0.0.1") || u.includes("localhost")) {
      return realFetch(url, options);
    }
    return handler(url, options);
  };
  globalThis.fetch = mock;
  __clearCacheForTests();
  try {
    return await fn();
  } finally {
    globalThis.fetch = realFetch;
    __clearCacheForTests();
  }
}

// ── Run ──────────────────────────────────────────────────────────────────

async function main() {
  const app = express();
  app.use("/api", placesRoutes);
  const server = app.listen(0);
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  // Each HTTP call through the service costs ~1s (shared rate limiter),
  // so we accept a slightly slower test run.

  // Case 1: invalid query — too short
  console.log("\nCase 1: query shorter than 2 characters");
  let res = await fetch(`${base}/api/places/search?q=x`);
  check("responds 400", res.status === 400, `got ${res.status}`);

  // Case 1b: missing query entirely
  res = await fetch(`${base}/api/places/search`);
  check("missing q responds 400", res.status === 400, `got ${res.status}`);

  // Case 2: successful search, served by the Asia endpoint
  console.log("\nCase 2: successful search, Asia endpoint serving (mocked)");
  let asiaCalls = 0;
  let planetCalls = 0;
  res = await withMockedFetch(
    (url, options) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u)) {
        asiaCalls++;
        return Promise.resolve(jsonResponse(200, overpassResponse(MIXED_ELEMENTS)));
      }
      if (isPlanet(u)) {
        planetCalls++;
        return Promise.resolve(jsonResponse(200, overpassResponse(MIXED_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("restaurants in Phagwara")}`)
  );
  let body = await res.json();
  check("responds 200", res.status === 200, `got ${res.status}`);
  check("success is true", body.success === true);
  check(
    "location is the Nominatim hit",
    body.location?.name === "Phagwara, Kapurthala district, Punjab, India" &&
      body.location.lat === 31.2241,
    JSON.stringify(body.location)
  );
  check("count is 2 (unnamed element filtered)", body.count === 2, `got ${body.count}`);

  const haveli = body.results?.find((r) => r.name === "Haveli Restaurant");
  check("named place present", Boolean(haveli));
  if (haveli) {
    check("id uses OSM type/id format", haveli.id === "node/1001", haveli.id);
    check("category from amenity tag", haveli.category === "amenity=restaurant", haveli.category);
    check(
      "address assembled from addr tags",
      haveli.address === "GT Road, Phagwara",
      haveli.address
    );
    check(
      "wheelchair evidence from real tag only",
      haveli.accessibility.wheelchair_access.status === "community_reported" &&
        haveli.accessibility.wheelchair_access.sourceTag === "wheelchair" &&
        haveli.accessibility.wheelchair_access.value === "yes",
      JSON.stringify(haveli.accessibility.wheelchair_access)
    );
    check(
      "restroom evidence from real tag only",
      haveli.accessibility.accessible_restroom.status === "community_reported" &&
        haveli.accessibility.accessible_restroom.value === "limited",
      JSON.stringify(haveli.accessibility.accessible_restroom)
    );
    check(
      "untagged features remain unknown (parking)",
      haveli.accessibility.accessible_parking.status === "unknown",
      JSON.stringify(haveli.accessibility.accessible_parking)
    );
  }

  const chai = body.results?.find((r) => r.name === "Chai Point");
  check("second named place present", Boolean(chai));
  if (chai) {
    const allUnknown = Object.values(chai.accessibility).every(
      (e) => e.status === "unknown"
    );
    check(
      "place with no accessibility tags has ALL features unknown (no invention)",
      allUnknown,
      JSON.stringify(chai.accessibility)
    );
  }
  check("Asia endpoint was tried first", asiaCalls === 1, `called ${asiaCalls} times`);
  check("Planet endpoints were NOT needed (Asia had results)", planetCalls === 0, `called ${planetCalls} times`);

  // Case 2b: Asia endpoint returns empty → fallback to planet
  console.log("\nCase 2b: Asia endpoint empty, falls back to planet endpoint");
  let asiaEmpty = 0;
  let planetUsed = 0;
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u)) {
        asiaEmpty++;
        return Promise.resolve(jsonResponse(200, overpassResponse([]))); // empty valid JSON
      }
      if (isPlanet(u)) {
        planetUsed++;
        return Promise.resolve(jsonResponse(200, overpassResponse(MIXED_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("cafes in Phagwara")}`)
  );
  body = await res.json();
  check("responds 200 after fallback", res.status === 200, `got ${res.status}`);
  check("Asia was tried (once)", asiaEmpty === 1, `called ${asiaEmpty} times`);
  check("Planet endpoint used as fallback", planetUsed >= 1, `called ${planetUsed} times`);
  check("count is 2 from planet result", body.count === 2, `got ${body.count}`);

  // Case 2c: Asia endpoint returns XML with HTTP 200 → treated as malformed → fallback
  console.log("\nCase 2c: Asia endpoint returns XML/HTML with HTTP 200, falls back");
  let asiaXml = 0;
  let planetAfterXml = 0;
  const XML_RESPONSE = {
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError("not json"); },
  };
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u)) {
        asiaXml++;
        return Promise.resolve(XML_RESPONSE);
      }
      if (isPlanet(u)) {
        planetAfterXml++;
        return Promise.resolve(jsonResponse(200, overpassResponse(MIXED_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("hospitals in Phagwara")}`)
  );
  body = await res.json();
  check("responds 200 after XML fallback", res.status === 200, `got ${res.status}`);
  check("Asia was called once", asiaXml === 1, `called ${asiaXml} times`);
  check("Planet endpoint used after XML response", planetAfterXml >= 1, `called ${planetAfterXml} times`);
  check("results present from planet fallback", body.count === 2, `got ${body.count}`);

  // Case 3: location not found
  console.log("\nCase 3: geocoder finds no location");
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (u.includes("nominatim")) return Promise.resolve(jsonResponse(200, []));
      return Promise.resolve(jsonResponse(200, overpassResponse([])));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("restaurants in Nowhereville")}`)
  );
  body = await res.json();
  check("responds 404", res.status === 404, `got ${res.status}`);
  check("honest error mentions location", /couldn't find a location/i.test(body.error || ""), body.error);

  // Case 4: Overpass unavailable (all endpoints fail, Asia included)
  console.log("\nCase 4: Overpass service unreachable (Asia and planet)");
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      // Asia and all planet/regional endpoints: network failure
      return Promise.reject(new Error("network down"));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("cafes in Phagwara")}`)
  );
  body = await res.json();
  check("responds 502", res.status === 502, `got ${res.status}`);
  check("success is false", body.success === false);
  check(
    "no fabricated fallback results",
    !Array.isArray(body.results) || body.results.length === 0,
    JSON.stringify(body.results)
  );

  // Case 5: Nominatim rate limit (429) — must not retry, must surface error
  console.log("\nCase 5: geocoder rate-limits us (429, no retry)");
  let nominatimCalls = 0;
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (u.includes("nominatim")) {
        nominatimCalls++;
        return Promise.resolve(jsonResponse(429, { error: "rate limited" }));
      }
      return Promise.resolve(jsonResponse(200, overpassResponse([])));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("hotels in Phagwara")}`)
  );
  body = await res.json();
  check("responds 429", res.status === 429, `got ${res.status}`);
  check("geocoder called exactly once (no retry)", nominatimCalls === 1, `called ${nominatimCalls} times`);

  // ── New group cases (Phase 1 expansion) ─────────────────────────────

  const BUS_STOP_ELEMENTS = [
    {
      type: "node",
      id: 2001,
      lat: 31.2247,
      lon: 75.7657,
      tags: {
        highway: "bus_stop",
        name: "City Bus Stop",
        wheelchair: "yes",
        shelter: "yes",
        tactile_paving: "yes",
      },
    },
    {
      type: "node",
      id: 2002,
      lat: 31.2249,
      lon: 75.7659,
      tags: { highway: "bus_stop" }, // unnamed, no accessibility tags
    },
  ];

  // Case 6: transport group — bus stops
  console.log("\nCase 6: bus stops (transport group)");
  let busQuery = null;
  res = await withMockedFetch(
    (url, options) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u) || isPlanet(u)) {
        busQuery = decodeURIComponent(String(options?.body || ""));
        return Promise.resolve(jsonResponse(200, overpassResponse(BUS_STOP_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("bus stops in Phagwara")}`)
  );
  body = await res.json();
  check("responds 200", res.status === 200, `got ${res.status}`);
  check("group is transport", body.group === "transport", body.group);
  check("query used highway=bus_stop filter", /highway"="bus_stop/.test(busQuery || ""), (busQuery || "").slice(0, 140));
  check("both stops returned (unnamed allowed for transport)", body.count === 2, `got ${body.count}`);

  const cityStop = body.results?.find((r) => r.name === "City Bus Stop");
  check("named stop present", Boolean(cityStop));
  if (cityStop) {
    check(
      "wheelchair_boarding from real tag (community_reported)",
      cityStop.accessibility.wheelchair_boarding?.status === "community_reported" &&
        cityStop.accessibility.wheelchair_boarding.value === "yes",
      JSON.stringify(cityStop.accessibility.wheelchair_boarding)
    );
    check(
      "shelter attribute from real tag",
      cityStop.accessibility.shelter?.status === "community_reported",
      JSON.stringify(cityStop.accessibility.shelter)
    );
    check(
      "transport feature set used (no place features leaked)",
      cityStop.accessibility.step_free_platform?.status !== undefined &&
        cityStop.accessibility.accessible_restroom === undefined,
      Object.keys(cityStop.accessibility).join(",")
    );
  }
  const bareStop = body.results?.find((r) => r.id === "node/2002");
  check("unnamed stop returned", Boolean(bareStop));
  if (bareStop) {
    const allUnknown = Object.values(bareStop.accessibility).every(
      (e) => e.status === "unknown"
    );
    check(
      "stop without tags: ALL transport attributes unknown (a stop existing ≠ accessible)",
      allUnknown,
      JSON.stringify(bareStop.accessibility)
    );
  }

  // Case 7: pedestrian group — footways with REAL geometry
  console.log("\nCase 7: footways with real way geometry");
  const FOOTWAY_ELEMENTS = [
    {
      type: "way",
      id: 3001,
      geometry: [
        { lat: 31.2241, lon: 75.7651 },
        { lat: 31.2245, lon: 75.7656 },
        { lat: 31.2250, lon: 75.7660 },
      ],
      tags: { highway: "footway", surface: "concrete", tactile_paving: "yes" },
    },
    {
      type: "way",
      id: 3002,
      geometry: [{ lat: 31.2260, lon: 75.7670 }], // degenerate: 1 point
      tags: { highway: "footway" },
    },
  ];
  let footwayQuery = null;
  res = await withMockedFetch(
    (url, options) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u) || isPlanet(u)) {
        footwayQuery = decodeURIComponent(String(options?.body || ""));
        return Promise.resolve(jsonResponse(200, overpassResponse(FOOTWAY_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("footways in Phagwara")}`)
  );
  body = await res.json();
  check("responds 200", res.status === 200, `got ${res.status}`);
  check("group is pedestrian", body.group === "pedestrian", body.group);
  check("query requested geometry output (out geom)", /out geom;/.test(footwayQuery || ""), (footwayQuery || "").slice(-80));

  const footway = body.results?.find((r) => r.id === "way/3001");
  check("real footway returned", Boolean(footway));
  if (footway) {
    check("kind is line", footway.kind === "line", footway.kind);
    check(
      "geometry preserved (3 real points, not a centre point)",
      Array.isArray(footway.geometry) && footway.geometry.length === 3 &&
        footway.geometry[0].lat === 31.2241,
      JSON.stringify(footway.geometry?.slice(0, 1))
    );
    check("no fabricated centre coordinates for a line", footway.latitude === null && footway.longitude === null, `${footway.latitude},${footway.longitude}`);
    check(
      "surface_condition from real tag",
      footway.accessibility.surface_condition?.status === "community_reported",
      JSON.stringify(footway.accessibility.surface_condition)
    );
    check(
      "tactile_paving from real tag",
      footway.accessibility.tactile_paving?.status === "community_reported",
      JSON.stringify(footway.accessibility.tactile_paving)
    );
    check(
      "kerb_ramps stays unknown (no kerb tag)",
      footway.accessibility.kerb_ramps?.status === "unknown",
      JSON.stringify(footway.accessibility.kerb_ramps)
    );
  }
  const degenerate = body.results?.find((r) => r.id === "way/3002");
  check("degenerate 1-point geometry not shown as a line", !degenerate || degenerate.kind !== "line", JSON.stringify(degenerate));

  // Case 8: kerb ramp value test — kerb=flush counts, kerb=raised does NOT
  console.log("\nCase 8: kerb ramp value test (flush yes, raised no)");
  const KERB_ELEMENTS = [
    {
      type: "node",
      id: 4001,
      lat: 31.2244,
      lon: 75.7655,
      tags: { kerb: "flush", tactile_paving: "yes" },
    },
    {
      type: "node",
      id: 4002,
      lat: 31.2246,
      lon: 75.7656,
      tags: { kerb: "raised" },
    },
  ];
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (isNominatim(u)) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (isAsia(u) || isPlanet(u)) {
        return Promise.resolve(jsonResponse(200, overpassResponse(KERB_ELEMENTS)));
      }
      return Promise.resolve(jsonResponse(404, {}));
    },
    () => fetch(`${base}/api/places/search?q=${encodeURIComponent("kerb ramps in Phagwara")}`)
  );
  body = await res.json();
  const flush = body.results?.find((r) => r.id === "node/4001");
  const raised = body.results?.find((r) => r.id === "node/4002");
  if (flush) {
    check(
      "kerb=flush counts as kerb_ramp evidence",
      flush.accessibility.kerb_ramps?.status === "community_reported",
      JSON.stringify(flush.accessibility.kerb_ramps)
    );
  }
  if (raised) {
    check(
      "kerb=raised is NOT a ramp (stays unknown)",
      raised.accessibility.kerb_ramps?.status === "unknown",
      JSON.stringify(raised.accessibility.kerb_ramps)
    );
  }

  server.close();
  console.log(`\n──────────────────────────────`);
  console.log(`Passed: ${passed}  Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Test run crashed:", err.message);
  process.exit(1);
});
