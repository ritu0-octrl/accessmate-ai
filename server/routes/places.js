// ACCESSMATE AI — place discovery route (OpenStreetMap-based)
//
// GET /api/places/search?q=restaurants%20in%20Phagwara
//
// User-triggered only (a submitted search). Geocodes the location via
// Nominatim, then finds nearby OSM places via Overpass, and returns
// normalized results. Accessibility evidence appears only when the
// place's OSM tags actually contain it; everything else stays unknown.
//
// Errors:
//   400 — missing/invalid query
//   404 — location could not be found
//   429 — external service rate-limiting us (never retried)
//   502 — external service unreachable or malformed

import { Router } from "express";
import { searchPlaces, PlacesError } from "../services/osmService.js";

const router = Router();

const MIN_Q = 2;
const MAX_Q = 120;

router.get("/places/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

  if (q.length < MIN_Q || q.length > MAX_Q) {
    return res.status(400).json({
      success: false,
      error: `The "q" parameter is required and must be between ${MIN_Q} and ${MAX_Q} characters.`,
    });
  }

  try {
    const payload = await searchPlaces(q);
    return res.json(payload);
  } catch (err) {
    if (err instanceof PlacesError) {
      return res.status(err.status || 502).json({
        success: false,
        error: err.message,
        code: err.code,
      });
    }
    console.error("[places route] unexpected error:", err);
    return res.status(500).json({
      success: false,
      error: "Unexpected server error while searching for places.",
    });
  }
});

export default router;
