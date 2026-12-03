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

  // Case 2: successful search with mocked Nominatim + Overpass
  console.log("\nCase 2: successful search and normalization (mocked)");
  res = await withMockedFetch(
    (url, options) => {
      const u = String(url);
      if (u.includes("nominatim")) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (u.includes("overpass")) {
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

  // Case 4: Overpass unavailable (network failure)
  console.log("\nCase 4: Overpass service unreachable");
  res = await withMockedFetch(
    (url) => {
      const u = String(url);
      if (u.includes("nominatim")) return Promise.resolve(jsonResponse(200, NOMINATIM_HIT));
      if (u.includes("overpass")) return Promise.reject(new Error("network down"));
      return Promise.resolve(jsonResponse(404, {}));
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

  server.close();
  console.log(`\n──────────────────────────────`);
  console.log(`Passed: ${passed}  Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Test run crashed:", err.message);
  process.exit(1);
});
