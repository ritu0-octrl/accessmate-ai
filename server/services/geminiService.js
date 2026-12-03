// ACCESSMATE AI — Gemini service
//
// The single place that talks to the Gemini API. Its ONLY job is to
// extract what a given source text actually says about accessibility.
//
// Hard rules:
//   - Gemini NEVER assigns evidence labels. Labels are assigned
//     exclusively by server/lib/evidence.js based on the source type.
//   - Gemini must quote the source text verbatim as evidence; quotes
//     that cannot be found in the source are discarded.
//   - If a feature is not mentioned, the answer is "not mentioned" —
//     the model must never infer, assume, or use general knowledge.
//
// The API key is read from server/.env (via dotenv in index.js) and
// is never returned to the client in any response or error.

import { GoogleGenAI } from "@google/genai";
import { FEATURE_KEYS } from "../lib/evidence.js";

const MODEL = "gemini-3.5-flash-lite";

function buildPrompt(sourceText, sourceDescription) {
  return `You are an accessibility information extraction tool for ACCESSMATE AI,
a platform that helps people with disabilities in India find accessible places.

TASK
Analyse the SOURCE TEXT below and report, for each accessibility feature,
whether the text explicitly mentions it. This is pure extraction —
you are a careful reader, not a judge.

STRICT RULES
1. Only report a feature as mentioned if the source text explicitly
   says something about it. NEVER infer, assume, or use general
   knowledge about similar places.
2. For every mentioned feature, provide an evidence_quote: an EXACT
   verbatim quote copied from the source text that supports the claim.
   If you cannot produce an exact quote, set mentioned to false.
3. If the text says nothing about a feature, that feature is not
   mentioned. "No information" is a valid and expected answer.
4. Do NOT rate, rank, or certify accessibility. Do NOT declare
   anything verified. You only extract what is written.
5. Return ONLY valid JSON matching the schema. No markdown, no
   commentary.

OUTPUT SCHEMA
Return a JSON object with exactly these keys: ${FEATURE_KEYS.join(", ")}.
Each value is an object:
{
  "mentioned": boolean,
  "evidence_quote": "exact verbatim quote from source text, or empty string",
  "confidence": "high" | "medium" | "low",
  "summary": "one plain-language sentence, max 200 characters"
}

- "high": the text states the feature directly and unambiguously.
- "medium": the text refers to the feature but details are partial.
- "low": the reference is vague or ambiguous. If the only available
  evidence is vague, use "low" AND explain in the summary.

SOURCE DESCRIPTION (context only, not evidence):
${sourceDescription || "none provided"}

SOURCE TEXT:
"""
${sourceText}
"""`;
}

// Class used for all upstream failures, so the route can map them to 502
// without leaking internals.
export class GeminiError extends Error {
  constructor(message, { code = "GEMINI_UPSTREAM" } = {}) {
    super(message);
    this.code = code;
  }
}

let client = null;

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new GeminiError("Gemini API key is not configured.", {
      code: "GEMINI_NO_KEY",
    });
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return client;
}

function parseModelJson(text) {
  // The model is instructed to return raw JSON, but be defensive:
  // tolerate an accidental markdown fence.
  let raw = String(text || "").trim();
  if (raw.startsWith("```")) {
    raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new GeminiError("Gemini returned malformed JSON.", {
      code: "GEMINI_MALFORMED",
    });
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new GeminiError("Gemini response was not a JSON object.", {
      code: "GEMINI_MALFORMED",
    });
  }

  // Validate per-feature shape. Missing keys are tolerated and become
  // "not mentioned" downstream; malformed values are the failure case.
  const features = {};
  for (const key of FEATURE_KEYS) {
    const value = parsed[key];
    if (value === undefined || value === null) {
      features[key] = null; // treated as not mentioned
      continue;
    }
    if (typeof value !== "object" || Array.isArray(value)) {
      throw new GeminiError(
        `Gemini response for "${key}" was malformed.`,
        { code: "GEMINI_MALFORMED" }
      );
    }
    features[key] = value;
  }
  return features;
}

// Main entry point: returns raw per-feature extraction (no labels).
// The caller combines this with the source type via evidence.js.
export async function analyzeAccessibilityText(sourceText, sourceDescription) {
  const ai = getClient();

  // Google sometimes returns a transient 503 ("high demand") for this
  // model. One retry after a short wait covers those cases without
  // hanging the request for long.
  const MAX_ATTEMPTS = 2;
  let lastError = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: MODEL,
        contents: buildPrompt(sourceText, sourceDescription),
        config: {
          responseMimeType: "application/json",
          temperature: 0, // deterministic extraction, no creativity
        },
      });
      return parseModelJson(response?.text || "");
    } catch (err) {
      // Never include the key or the full upstream error in what we rethrow.
      console.error(`[geminiService] upstream error (attempt ${attempt}):`, err?.message);
      lastError = new GeminiError("The Gemini API request failed.", {
        code: "GEMINI_UPSTREAM",
      });
      if (attempt < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw lastError;
}
