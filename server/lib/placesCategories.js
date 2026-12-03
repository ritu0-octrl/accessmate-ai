// ACCESSMATE AI — query parsing, category catalogue and OSM filters
//
// Turns a free-text search like "restaurants in Phagwara" or
// "footpaths near Connaught Place" into:
//   - whatEntry:  the category entry to look for (null → general places)
//   - whereText:  the geographic part, sent to Nominatim for geocoding
//   - group:      places | transport | pedestrian (drives layering,
//                 geometry handling and the accessibility attributes
//                 that are tracked)
//
// Geometry: linear features (footways, paths, steps…) use Overpass
// `out geom` so real way geometry is returned and rendered as
// polylines — never a centre point standing in for a road.
//
// Category inference is ONLY about what the user is looking for.
// It never implies anything about accessibility.

// ── The category catalogue ────────────────────────────────────────────────
//
// Each entry: {
//   keywords: query words that select it,
//   category: display name,
//   group:   "places" | "transport" | "pedestrian",
//   filter:  Overpass QL filter lines (may be several, unioned),
//   output:  "center" (points) | "geom" (linear features with geometry)
// }

const CATALOGUE = [
  // ── A. Places ───────────────────────────────────────────────────────
  {
    keywords: ["restaurant", "restaurants", "food", "dining", "eat"],
    category: "restaurants",
    group: "places",
    filter: 'nwr["amenity"="restaurant"]',
    output: "center",
  },
  {
    keywords: ["cafe", "cafes", "café", "cafés", "coffee", "tea"],
    category: "cafes",
    group: "places",
    filter: 'nwr["amenity"="cafe"]',
    output: "center",
  },
  {
    keywords: ["hospital", "hospitals"],
    category: "hospitals",
    group: "places",
    filter: 'nwr["amenity"="hospital"]',
    output: "center",
  },
  {
    keywords: ["clinic", "clinics", "medical", "doctors", "healthcare"],
    category: "clinics",
    group: "places",
    filter: 'nwr["amenity"~"^(clinic|doctors)$"]',
    output: "center",
  },
  {
    keywords: ["pharmacy", "pharmacies", "chemist", "medicine"],
    category: "pharmacies",
    group: "places",
    filter: 'nwr["amenity"="pharmacy"]',
    output: "center",
  },
  {
    keywords: ["school", "schools"],
    category: "schools",
    group: "places",
    filter: 'nwr["amenity"~"^(school|kindergarten)$"]',
    output: "center",
  },
  {
    keywords: ["university", "universities", "college", "colleges"],
    category: "universities",
    group: "places",
    filter: 'nwr["amenity"~"^(university|college)$"]',
    output: "center",
  },
  {
    keywords: ["hotel", "hotels", "stay", "accommodation", "lodge", "hostel"],
    category: "hotels",
    group: "places",
    filter: 'nwr["tourism"~"^(hotel|guest_house|hostel)$"]',
    output: "center",
  },
  {
    keywords: ["shopping", "shop", "shops", "mall", "malls", "market", "store", "stores", "supermarket"],
    category: "shopping",
    group: "places",
    filter: 'nwr["shop"]',
    output: "center",
  },
  {
    keywords: ["toilet", "toilets", "restroom", "washroom"],
    category: "public-toilets",
    group: "places",
    filter: 'nwr["amenity"="toilets"]',
    output: "center",
  },
  {
    keywords: ["park", "parks", "garden", "gardens"],
    category: "parks",
    group: "places",
    filter: 'nwr["leisure"="park"]',
    output: "center",
  },
  {
    keywords: ["government", "government-buildings", "townhall", "civic"],
    category: "government-buildings",
    group: "places",
    filter: 'nwr["office"~"government"]\nnwr["amenity"="townhall"]',
    output: "center",
  },
  {
    keywords: ["bank", "banks", "atm", "atms"],
    category: "banks-atms",
    group: "places",
    filter: 'nwr["amenity"~"^(bank|atm)$"]',
    output: "center",
  },
  {
    keywords: ["library", "libraries"],
    category: "libraries",
    group: "places",
    filter: 'nwr["amenity"="library"]',
    output: "center",
  },
  {
    keywords: ["community", "community-centre", "community-center"],
    category: "community-centres",
    group: "places",
    filter: 'nwr["amenity"="community_centre"]',
    output: "center",
  },

  // ── B. Transportation ────────────────────────────────────────────────
  {
    keywords: ["bus", "bus-stop", "bus-stops", "busstop", "busstops"],
    category: "bus-stops",
    group: "transport",
    filter: 'nwr["highway"="bus_stop"]; nwr["public_transport"="platform"]; nwr["amenity"="bus_station"]',
    output: "center",
  },
  {
    keywords: ["bus-station", "bus-stations", "bus-terminal", "bus-terminals", "bus-stand"],
    category: "bus-stations",
    group: "transport",
    filter: 'nwr["amenity"="bus_station"]',
    output: "center",
  },
  {
    keywords: ["railway", "railway-station", "railway-stations", "train", "trains"],
    category: "railway-stations",
    group: "transport",
    filter: 'nwr["railway"="station"]',
    output: "center",
  },
  {
    keywords: ["metro", "metro-station", "metro-stations", "subway"],
    category: "metro-stations",
    group: "transport",
    filter: 'nwr["railway"="subway"]\nnwr["station"="subway"]',
    output: "center",
  },
  {
    keywords: ["tram", "tram-stop", "tram-stops"],
    category: "tram-stops",
    group: "transport",
    filter: 'nwr["railway"="tram_stop"]',
    output: "center",
  },
  {
    keywords: ["platform", "platforms"],
    category: "transit-platforms",
    group: "transport",
    filter: 'nwr["public_transport"="platform"]',
    output: "center",
  },
  {
    keywords: ["shelter", "shelters", "waiting-shelter"],
    category: "shelters",
    group: "transport",
    filter: 'nwr["amenity"="shelter"]',
    output: "center",
  },
  {
    keywords: ["taxi", "taxis", "taxi-stand", "cab"],
    category: "taxi-stands",
    group: "transport",
    filter: 'nwr["amenity"="taxi"]',
    output: "center",
  },
  {
    keywords: ["bicycle-parking", "cycle-parking", "bicycle"],
    category: "bicycle-parking",
    group: "transport",
    filter: 'nwr["amenity"="bicycle_parking"]',
    output: "center",
  },
  {
    keywords: ["transport", "transit", "public-transport", "stations"],
    category: "transit-hubs",
    group: "transport",
    filter: 'nwr["railway"="station"]\nnwr["railway"="subway"]\nnwr["railway"="tram_stop"]\nnwr["amenity"="bus_station"]\nnwr["public_transport"="station"]',
    output: "center",
  },

  // ── C. Roads and pedestrian infrastructure ──────────────────────────
  {
    keywords: ["footway", "footways", "walking-path", "walking-paths"],
    category: "footways",
    group: "pedestrian",
    filter: 'way["highway"="footway"]["footway"!~"sidewalk|crossing"]',
    output: "geom",
  },
  {
    keywords: ["sidewalk", "sidewalks", "footpath", "footpaths"],
    category: "sidewalks",
    group: "pedestrian",
    filter: 'way["highway"="footway"]["footway"="sidewalk"]',
    output: "geom",
  },
  {
    keywords: ["pedestrian-street", "pedestrian-streets", "pedestrian-road"],
    category: "pedestrian-streets",
    group: "pedestrian",
    filter: 'way["highway"="pedestrian"]',
    output: "geom",
  },
  {
    keywords: ["path", "paths", "trail"],
    category: "paths",
    group: "pedestrian",
    filter: 'way["highway"="path"]',
    output: "geom",
  },
  {
    keywords: ["crossing", "crossings", "zebra", "pedestrian-crossing"],
    category: "crossings",
    group: "pedestrian",
    filter: 'node["highway"="crossing"]\nway["footway"="crossing"]',
    output: "center",
  },
  {
    keywords: ["traffic-signal", "traffic-signals", "signal", "signals", "crossing-signal"],
    category: "traffic-signals",
    group: "pedestrian",
    filter: 'node["highway"="traffic_signals"]\nnode["crossing"="traffic_signals"]',
    output: "center",
  },
  {
    keywords: ["kerb", "kerbs", "curb", "curbs", "kerb-ramp", "curb-ramp", "kerb-ramps"],
    category: "kerb-ramps",
    group: "pedestrian",
    filter: 'node["kerb"]',
    output: "center",
  },
  {
    keywords: ["steps", "staircase", "stairway"],
    category: "steps",
    group: "pedestrian",
    filter: 'way["highway"="steps"]',
    output: "geom",
  },
  {
    keywords: ["ramp", "ramps"],
    category: "ramps",
    group: "pedestrian",
    filter: 'way["highway"="steps"]["ramp"~"wheelchair|yes"]\nnwr["ramp:wheelchair"]',
    output: "geom",
  },
  {
    keywords: ["roads", "road", "footpaths-and-roads"],
    category: "pedestrian-roads",
    group: "pedestrian",
    filter: 'way["highway"~"^(footway|pedestrian|path|steps)$"]',
    output: "geom",
  },
];

// Fallback "general places" filter: named places of common public types.
const GENERAL_FILTER = [
  'nwr["amenity"]["name"]',
  'nwr["shop"]["name"]',
  'nwr["tourism"]["name"]',
  'nwr["leisure"]["name"]',
  'nwr["office"]["name"]',
].join("\n");

function findCategory(tokens) {
  // Prefer multi-word and more specific keywords: match against the
  // raw query too, so "bus stops" (with a space) maps to bus-stops
  // before generic "stops" logic.
  for (const entry of CATALOGUE) {
    if (tokens.some((t) => entry.keywords.includes(t))) return entry;
  }
  return null;
}

// Parse "restaurants in Phagwara" / "footpaths near Delhi" / "bus stops".
// Returns { whereText, whatEntry, group, normalizedQuery }.
export function parseQuery(q) {
  const raw = String(q || "").trim();
  const splitMatch = raw.match(/\b(?:in|near|around|at)\b/i);
  let whereText = raw;
  let whatPart = "";

  if (splitMatch) {
    whereText = raw.slice(splitMatch.index + splitMatch[0].length).trim();
    whatPart = raw.slice(0, splitMatch.index).trim();
  }

  // Multi-word keyphrase check first ("bus stops" → bus-stops).
  const lower = raw.toLowerCase();
  const keyphraseEntry = CATALOGUE.find((e) =>
    e.keywords.some((k) => k.includes("-") && lower.includes(k.replace(/-/g, " ")))
  );

  // Tokenize both halves for single-word keyword matching.
  const tokens = [...whatPart.split(/\s+/), ...whereText.split(/\s+/)]
    .map((t) => t.toLowerCase().replace(/[.,!?;:]/g, ""))
    .filter(Boolean);

  const entry = keyphraseEntry || findCategory(tokens);

  let geocodeText = splitMatch ? whereText : raw;
  if (entry) {
    for (const kw of entry.keywords) {
      geocodeText = geocodeText.replace(
        new RegExp(kw.replace(/-/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
        " "
      );
    }
    geocodeText = geocodeText.replace(/\b(?:in|near|around|at)\b/gi, " ");
  }
  geocodeText = geocodeText.replace(/\s+/g, " ").trim();

  return {
    whereText: geocodeText || raw,
    whatEntry: entry,
    group: entry ? entry.group : "places",
    normalizedQuery: raw,
  };
}

// Overpass filter for the resolved category (or the general filter).
export function overpassFilterFor(entry) {
  return entry ? entry.filter : GENERAL_FILTER;
}

// Output mode: linear features need real geometry ("geom"), others "center".
export function outputModeFor(entry) {
  return entry?.output === "geom" ? "geom" : "center";
}

export function categoryNameFor(entry) {
  return entry ? entry.category : "places";
}

// The three layer groups used across the frontend.
export const LAYER_GROUPS = ["places", "transport", "pedestrian"];
