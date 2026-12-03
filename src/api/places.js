// ACCESSMATE AI — frontend API client for the place search backend.
//
// The backend runs on http://localhost:3000 (see server/). In
// development this is called directly; the backend already enables
// CORS for the Vite dev origin.

const API_BASE =
  import.meta.env.VITE_API_BASE || "http://localhost:3000";

/**
 * Search for places near a location.
 * @param {string} query e.g. "restaurants in Phagwara"
 * @returns {Promise<Object>} the backend response
 * @throws {Error} with a human-readable message on failure
 */
export async function searchPlaces(query) {
  let res;
  try {
    res = await fetch(
      `${API_BASE}/api/places/search?q=${encodeURIComponent(query)}`
    );
  } catch (err) {
    throw new Error(
      "Could not reach the ACCESSMATE server. Is the backend running on http://localhost:3000?"
    );
  }

  let body = null;
  try {
    body = await res.json();
  } catch (err) {
    throw new Error("The server returned an invalid response.");
  }

  if (!res.ok) {
    // The backend always sends { success: false, error: "..." } on errors.
    throw new Error(body?.error || `Search failed (HTTP ${res.status}).`);
  }

  return body;
}
