// ACCESSMATE AI — query parsing and OSM category inference
//
// Turns a free-text search like "restaurants in Phagwara" into:
//   - whatPlace:  the category keyword to look for (may be null → general)
//   - whereText: the geographic part, sent to Nominatim for geocoding
//
// Category inference is ONLY about what kind of place the user is looking
// for. It never implies anything about accessibility — a place being a
// hospital says nothing about whether it has a ramp.

// Search-term keywords → OSM tag filters used in the Overpass query.
// The filter is a [tag=value] or [tag] string as used in Overpass QL.
const CATEGORY_KEYWORDS = [
  {
    keywords: ["restaurant", "restaurants", "food", "dining", "eat"],
    category: "restaurants",
    filter: 'nwr["amenity"="restaurant"]',
  },
  {
    keywords: ["cafe", "cafes", "café", "cafés", "coffee", "tea"],
    category: "cafes",
    filter: 'nwr["amenity"="cafe"]',
  },
  {
    keywords: ["hospital", "hospitals", "clinic", "clinics", "medical", "pharmacy", "healthcare"],
    category: "hospitals",
    filter: 'nwr["amenity"~"^(hospital|clinic|pharmacy|doctors)$"]',
  },
  {
    keywords: ["hotel", "hotels", "stay", "accommodation", "lodge"],
    category: "hotels",
    filter: 'nwr["tourism"~"^(hotel|guest_house|hostel)$"]',
  },
  {
    keywords: ["shopping", "shop", "shops", "mall", "malls", "market", "store", "stores", "supermarket"],
    category: "shopping",
    filter: 'nwr["shop"]',
  },
  {
    keywords: ["parking", "parkings"],
    category: "parking",
    filter: 'nwr["amenity"="parking"]',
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
  for (const entry of CATEGORY_KEYWORDS) {
    if (tokens.some((t) => entry.keywords.includes(t))) return entry;
  }
  return null;
}

// Parse "restaurants in Phagwara" / "cafes near Delhi" / "hospitals".
// Returns { whereText, whatEntry|null, normalizedQuery }.
export function parseQuery(q) {
  const raw = String(q || "").trim();
  const splitMatch = raw.match(/\b(?:in|near|around|at)\b/i);
  let whereText = raw;
  let whatPart = "";

  if (splitMatch) {
    whereText = raw.slice(splitMatch.index + splitMatch[0].length).trim();
    whatPart = raw.slice(0, splitMatch.index).trim();
  }

  // Tokenize both halves for keyword matching.
  const tokens = [...whatPart.split(/\s+/), ...whereText.split(/\s+/)]
    .map((t) => t.toLowerCase().replace(/[.,!?;:]/g, ""))
    .filter(Boolean);

  const entry = findCategory(tokens);

  // If a split word was used, the "what" usually holds the category and
  // the rest is the place. If no split word, the whole query goes to
  // geocoding after removing category words.
  let geocodeText = whereText;
  if (!splitMatch) {
    geocodeText = raw;
  }
  // Remove category keywords from the geocode text so Nominatim doesn't
  // search for "restaurants" as a place.
  if (entry) {
    for (const kw of entry.keywords) {
      geocodeText = geocodeText.replace(new RegExp(`\\b${kw}\\b`, "gi"), " ");
    }
    geocodeText = geocodeText.replace(/\b(?:in|near|around|at)\b/gi, " ");
  }
  geocodeText = geocodeText.replace(/\s+/g, " ").trim();

  return {
    whereText: geocodeText || raw, // fall back to raw query if empty
    whatEntry: entry,
    normalizedQuery: raw,
  };
}

// Overpass filter for the resolved category (or the general filter).
export function overpassFilterFor(entry) {
  return entry ? entry.filter : GENERAL_FILTER;
}

export function categoryNameFor(entry) {
  return entry ? entry.category : "places";
}
