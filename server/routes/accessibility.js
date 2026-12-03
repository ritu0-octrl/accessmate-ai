// ACCESSMATE AI — accessibility analysis route
//
// POST /api/accessibility/analyze
//
// Body:
//   sourceText        (required, 10–5000 chars) — the text to analyse
//   sourceType        (required) — "provider_listed" | "community_reported"
//                                   | "unstructured"
//   sourceDescription (optional, max 300 chars) — human context
//
// Response:
//   sourceType, sourceDescription (echoed back),
//   features[] each with a backend-enforced evidence label:
//     provider_listed | community_reported | unverified_text | unknown
//   (independently_verified is reserved for a future human workflow and
//   can never be produced by this endpoint.)
//
// Error handling:
//   400 — invalid input
//   503 — Gemini key not configured
//   502 — upstream Gemini failure or malformed model output

import { Router } from "express";
import { analyzeAccessibilityText, GeminiError } from "../services/geminiService.js";
import { classifyFromSource, SOURCE_TYPES, FEATURE_KEYS } from "../lib/evidence.js";

const router = Router();

const MIN_TEXT = 10;
const MAX_TEXT = 5000;

function validateBody(body) {
  const errors = [];

  const { sourceText, sourceType, sourceDescription } = body || {};

  if (typeof sourceText !== "string" || sourceText.trim().length < MIN_TEXT) {
    errors.push(`sourceText is required (at least ${MIN_TEXT} characters).`);
  } else if (sourceText.length > MAX_TEXT) {
    errors.push(`sourceText must be at most ${MAX_TEXT} characters.`);
  }

  if (!SOURCE_TYPES.includes(sourceType)) {
    errors.push(
      `sourceType must be one of: ${SOURCE_TYPES.join(", ")}.`
    );
  }

  if (
    sourceDescription !== undefined &&
    (typeof sourceDescription !== "string" || sourceDescription.length > 300)
  ) {
    errors.push("sourceDescription must be a string of at most 300 characters.");
  }

  return { errors, sourceText: String(sourceText || "").trim(), sourceType, sourceDescription };
}

router.post("/accessibility/analyze", async (req, res) => {
  const { errors, sourceText, sourceType, sourceDescription } = validateBody(req.body);

  if (errors.length > 0) {
    return res.status(400).json({ error: "Invalid request.", details: errors });
  }

  try {
    // Step 1: Gemini extracts what the text says (no labels).
    const extraction = await analyzeAccessibilityText(sourceText, sourceDescription);

    // Step 2: Backend logic assigns the evidence labels, validating
    // that every claim's supporting quote really appears in the text.
    const features = classifyFromSource(extraction, sourceType, sourceText);

    // Step 3: Respond, preserving the original source information.
    return res.json({
      sourceType,
      sourceDescription: sourceDescription || null,
      featuresAnalyzed: FEATURE_KEYS.length,
      features,
    });
  } catch (err) {
    if (err instanceof GeminiError) {
      if (err.code === "GEMINI_NO_KEY") {
        return res.status(503).json({
          error:
            "Gemini is not configured on this server. Set GEMINI_API_KEY in server/.env.",
        });
      }
      return res.status(502).json({
        error:
          "The accessibility analysis could not be completed. The AI response was unavailable or malformed. No evidence was inferred.",
      });
    }
    console.error("[accessibility route] unexpected error:", err);
    return res.status(500).json({ error: "Unexpected server error." });
  }
});

export default router;
