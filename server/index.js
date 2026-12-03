// ACCESSMATE AI — Express backend entry point
//
// Responsibilities (added incrementally over the hackathon):
//   1. Health endpoint (this stage)
//   2. Google Places search proxy
//   3. Gemini accessibility-evidence extraction
//   4. Community report storage (JSON file)
//
// API keys live only in this server's environment (server/.env),
// never in the React client.

import "dotenv/config";
import express from "express";
import cors from "cors";
import accessibilityRoutes from "./routes/accessibility.js";
import placesRoutes from "./routes/places.js";

const app = express();
const PORT = process.env.PORT || 3000;

// The Vite dev server runs on 5173 (or a nearby port if taken, e.g.
// 5174); allow those dev origins to call our API in development.
const DEV_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
];

app.use(
  cors({
    origin: process.env.ALLOWED_ORIGIN
      ? process.env.ALLOWED_ORIGIN.split(",")
      : DEV_ORIGINS,
  })
);

// Parse JSON request bodies (needed later for community reports).
app.use(express.json());

// Feature routes
app.use("/api", accessibilityRoutes);
app.use("/api", placesRoutes);

// ── Health endpoint ────────────────────────────────────────────────────────
// Simple liveness probe. Also reports which integrations have keys
// configured, so the demo can honestly show what is live vs fallback.
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "accessmate-ai-server",
    time: new Date().toISOString(),
    integrations: {
      googlePlaces: Boolean(process.env.GOOGLE_MAPS_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
    },
  });
});

app.listen(PORT, () => {
  console.log(`✅ ACCESSMATE AI server listening on http://localhost:${PORT}`);
});
