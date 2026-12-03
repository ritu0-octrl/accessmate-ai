// ACCESSMATE AI — Stage 2 integration test
//
// Run with:  node test/gemini.test.js   (from the server/ directory)
//
// Requires GEMINI_API_KEY in server/.env and the server running
// on http://localhost:3000 (npm run dev).
//
// Tests three cases:
//   1. Provider text with real accessibility statements → expect
//      provider_listed for mentioned features, unknown for the rest.
//   2. Text with no accessibility signals → all features unknown
//      (the no-invention rule).
//   3. Invalid request body → expect HTTP 400.

const BASE = "http://localhost:3000";

// ── Case 1: provider-listed source with genuine statements ───────────────

const PROVIDER_TEXT = `Sunrise City Mall — official facility information.

Sunrise City Mall is a premium shopping destination with over 120 stores.
The mall offers step-free access via a wheelchair ramp at the main
entrance and ramps at all storefronts. We provide an accessible
restroom on the ground floor near the food court, equipped with grab
rails and a wide turning space. Accessible parking bays are available
in Basement 1, close to the lift lobby. Each floor is served by
high-speed elevators with Braille buttons and voice announcement.
Enjoy shopping, dining and entertainment across five levels.`;

// ── Case 2: text with zero accessibility signals ────────────────────────

const NEUTRAL_TEXT = `Sunrise City Mall is a popular shopping destination
in the heart of the city. It houses over 120 stores across five levels,
a multiplex cinema, and a large food court serving cuisines from across
India. The mall is open from 10 AM to 10 PM every day. Weekend crowds
are large, so visitors are advised to plan accordingly. Ample two-wheeler
and car parking is available in the basement. The nearest metro station
is a short walk away.`;

// ── Helpers ──────────────────────────────────────────────────────────────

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

async function post(body) {
  const res = await fetch(`${BASE}/api/accessibility/analyze`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

function labels(json) {
  const map = {};
  for (const f of json.features) map[f.key] = f.label;
  return map;
}

// ── Run ──────────────────────────────────────────────────────────────────

async function main() {
  console.log("\nCase 1: provider-listed source with genuine statements");
  const r1 = await post({
    sourceText: PROVIDER_TEXT,
    sourceType: "provider_listed",
    sourceDescription: "Official mall facility information page",
  });
  if (r1.status !== 200) {
    check("responds 200", false, `got ${r1.status}: ${JSON.stringify(r1.json)}`);
  } else {
    check("responds 200", true);
    const l = labels(r1.json);
    check("wheelchair_access is provider_listed", l.wheelchair_access === "provider_listed", `got ${l.wheelchair_access}`);
    check("accessible_restroom is provider_listed", l.accessible_restroom === "provider_listed", `got ${l.accessible_restroom}`);
    check("accessible_parking is provider_listed", l.accessible_parking === "provider_listed", `got ${l.accessible_parking}`);
    check("lifts_elevators is provider_listed", l.lifts_elevators === "provider_listed", `got ${l.lifts_elevators}`);
    // The provider text mentions Braille buttons and voice announcement
    // on the elevators — a genuine visual-accessibility signal — so this
    // is legitimately provider_listed (verified: the model returns the
    // exact quote "Braille buttons and voice announcement").
    check("visual_accessibility is provider_listed (Braille + voice announcements are mentioned)", l.visual_accessibility === "provider_listed", `got ${l.visual_accessibility}`);
    // No seating statement anywhere in the source text.
    check("accessible_seating is unknown (not mentioned)", l.accessible_seating === "unknown", `got ${l.accessible_seating}`);
    check("sourceType preserved", r1.json.sourceType === "provider_listed");
    check("sourceDescription preserved", r1.json.sourceDescription === "Official mall facility information page");
    const wc = r1.json.features.find((f) => f.key === "wheelchair_access");
    check("wheelchair claim has evidence quote", typeof wc.evidenceQuote === "string" && wc.evidenceQuote.length > 4, `quote: "${wc.evidenceQuote}"`);
  }

  console.log("\nCase 2: text with no accessibility signals");
  const r2 = await post({
    sourceText: NEUTRAL_TEXT,
    sourceType: "provider_listed",
    sourceDescription: "General mall description",
  });
  if (r2.status !== 200) {
    check("responds 200", false, `got ${r2.status}: ${JSON.stringify(r2.json)}`);
  } else {
    check("responds 200", true);
    const l = labels(r2.json);
    const allUnknown = r2.json.features.every((f) => f.label === "unknown");
    check("all features unknown (no invention)", allUnknown, JSON.stringify(l));
    check("accessible_seating unknown", l.accessible_seating === "unknown", `got ${l.accessible_seating}`);
  }

  console.log("\nCase 3: unstructured text gets unverified_text label");
  const r3 = await post({
    sourceText:
      "A visitor wrote online: 'They built a nice wheelchair ramp at the side entrance last month, and the ground-floor restroom now has grab rails.'",
    sourceType: "unstructured",
    sourceDescription: "Online comment",
  });
  if (r3.status !== 200) {
    check("responds 200", false, `got ${r3.status}`);
  } else {
    const l = labels(r3.json);
    check(
      "wheelchair_access is unverified_text (NOT provider_listed)",
      l.wheelchair_access === "unverified_text",
      `got ${l.wheelchair_access}`
    );
    check(
      "accessible_restroom is unverified_text",
      l.accessible_restroom === "unverified_text",
      `got ${l.accessible_restroom}`
    );
  }

  console.log("\nCase 4: invalid request body");
  const r4 = await post({ sourceType: "bogus" });
  check("responds 400", r4.status === 400, `got ${r4.status}`);

  console.log(`\n──────────────────────────────`);
  console.log(`Passed: ${passed}  Failed: ${failed}`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Test run crashed:", err.message);
  process.exit(1);
});
