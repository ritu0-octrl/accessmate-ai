// ACCESSMATE AI — evidence label enforcement (the trust boundary)
//
// This module is pure logic with no AI and no network. It is the ONLY
// place in the codebase that assigns evidence labels. Gemini never
// assigns labels — it only extracts what a text actually says, and
// this module decides how trustworthy that text is based on its source.
//
// The five labels:
//   provider_listed       — genuinely authoritative source information
//   independently_verified — explicit human verification workflow only
//                            (NOT implemented yet; nothing in this
//                            codebase can currently produce it)
//   community_reported    — submitted by a community member
//   unverified_text       — arbitrary/unstructured text
//   unknown               — no signal, invalid quote, or low confidence

// The six accessibility features we track, with human-readable names.
export const FEATURES = [
  { key: "wheelchair_access", name: "Wheelchair Access" },
  { key: "accessible_restroom", name: "Accessible Restroom" },
  { key: "accessible_parking", name: "Accessible Parking" },
  { key: "accessible_seating", name: "Accessible Seating" },
  { key: "lifts_elevators", name: "Lifts & Elevators" },
  { key: "visual_accessibility", name: "Visual Accessibility" },
];

export const FEATURE_KEYS = FEATURES.map((f) => f.key);

// Valid source types accepted by the analyze endpoint, and the label
// each one earns for a *substantiated* feature claim.
//
// unstructured text is NEVER treated as authoritative: it earns at
// most unverified_text.
const LABEL_BY_SOURCE_TYPE = {
  provider_listed: "provider_listed",
  community_reported: "community_reported",
  unstructured: "unverified_text",
};

export const SOURCE_TYPES = Object.keys(LABEL_BY_SOURCE_TYPE);

// independently_verified is intentionally absent from the map above.
// It is reserved for a future explicit human verification workflow.
// A community report can never be promoted automatically.
export const INDEPENDENTLY_VERIFIED = "independently_verified";

// ── Quote validation ──────────────────────────────────────────────────────
// A claim is only substantiated if the model's supporting quote can
// actually be found in the source text. Paraphrases and hallucinated
// quotes fail this check and the claim downgrades to unknown.

function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function isValidQuote(quote, sourceText) {
  if (!quote || typeof quote !== "string") return false;
  if (quote.length < 4 || quote.length > 500) return false;
  const q = normalize(quote);
  const t = normalize(sourceText);
  return q.length > 0 && t.includes(q);
}

// ── Core classification ────────────────────────────────────────────────────
// Takes Gemini's per-feature extraction, the declared source type, and the
// source text, and returns final backend-enforced labels.
//
// Rules (in order):
//   1. Unknown source type, feature not mentioned, no valid evidence
//      quote, or low confidence → unknown.
//   2. Otherwise → the label earned by the source type.
//
// A claim is only substantiated when ALL of these hold:
//   - the source type is one of the three accepted ones,
//   - the model says the feature is mentioned,
//   - the supporting quote is genuinely present in the source text,
//   - confidence is medium or high.

export function classifyFromSource(geminiFeatures, sourceType, sourceText) {
  const sourceLabel = LABEL_BY_SOURCE_TYPE[sourceType];

  return FEATURES.map((feature) => {
    const raw = geminiFeatures && geminiFeatures[feature.key];

    // Defaults: no signal.
    let mentioned = false;
    let evidenceQuote = "";
    let confidence = "low";
    let summary = "No accessibility information found in this source.";

    if (raw && typeof raw === "object") {
      mentioned = raw.mentioned === true;
      evidenceQuote =
        typeof raw.evidence_quote === "string" ? raw.evidence_quote : "";
      confidence = ["high", "medium", "low"].includes(raw.confidence)
        ? raw.confidence
        : "low";
      summary =
        typeof raw.summary === "string" && raw.summary.trim()
          ? raw.summary.trim().slice(0, 300)
          : summary;
    }

    const quoteOk = isValidQuote(evidenceQuote, sourceText);
    const substantiated =
      Boolean(sourceLabel) &&
      mentioned &&
      quoteOk &&
      confidence !== "low";

    return {
      key: feature.key,
      name: feature.name,
      label: substantiated ? sourceLabel : "unknown",
      mentioned,
      evidenceQuote: substantiated ? evidenceQuote : "",
      confidence,
      summary,
    };
  });
}
