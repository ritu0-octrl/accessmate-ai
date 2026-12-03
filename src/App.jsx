import { useState } from "react";
import "./index.css";
import "./places.css";
import PlaceResults from "./components/PlaceResults.jsx";
import { searchPlaces } from "./api/places.js";

// ── Individual section components defined below ──────────────────────────

function Navbar() {
  return (
    <header role="banner">
      <nav className="navbar" aria-label="Main navigation">
        <div className="navbar-inner">
          {/* Brand */}
          <a href="#main" className="brand" aria-label="ACCESSMATE AI — home">
            <span className="brand-mark" aria-hidden="true">A</span>
            <span>
              ACCESSMATE <em>AI</em>
            </span>
          </a>

          {/* Nav links */}
          <ul className="nav-links">
            <li>
              <a href="#how-it-works">How it works</a>
            </li>
            <li>
              <a href="#categories">Categories</a>
            </li>
            <li>
              <a href="#evidence">Our evidence</a>
            </li>
          </ul>
        </div>
      </nav>
    </header>
  );
}

// ── Location-detection with full error handling ─────────────────────────

function DetectLocation({ onDetect }) {
  const [status, setStatus] = useState("idle"); // idle | waiting | error
  const [error, setError] = useState(null);

  function handleDetect() {
    if (!navigator.geolocation) {
      setStatus("error");
      setError(
        "Your browser does not support location detection. Please type your city, landmark or PIN code instead."
      );
      return;
    }

    setStatus("waiting");
    setError(null);

    // positionOptions: 10s timeout, coarse accuracy is enough for a
    // city-level search, and avoids long GPS waits indoors.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // We do NOT expose raw coordinates to the user. They are passed to
        // the parent only, and will be sent to a reverse-geocoding API
        // (Google Places) in a later stage. Nothing is stored.
        onDetect({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setStatus("idle");
      },
      (err) => {
        setStatus("error");
        // Map the three geolocation error codes to friendly messages.
        switch (err.code) {
          case err.PERMISSION_DENIED:
            setError(
              "Location permission was denied. You can still search by typing your city, locality or PIN code."
            );
            break;
          case err.POSITION_UNAVAILABLE:
            setError(
              "We couldn't determine your location right now. Please type your city, landmark or PIN code instead."
            );
            break;
          case err.TIMEOUT:
            setError(
              "Location detection took too long. Please try again, or type your city, landmark or PIN code."
            );
            break;
          default:
            setError(
              "Something went wrong while detecting your location. Please try again."
            );
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  }

  const buttonLabel =
    status === "waiting" ? "Detecting your location…" : "Use my location";

  return (
    <div>
      <button
        type="button"
        className="detect-btn"
        onClick={handleDetect}
        disabled={status === "waiting"}
        aria-label={buttonLabel}
      >
        <span aria-hidden="true">📍</span>
        {status === "waiting" ? "Detecting…" : "Use my location"}
      </button>

      {/* Friendly, specific error messages — announced to screen readers */}
      {error && (
        <p className="detect-status" role="alert" style={{ color: "#a03030" }}>
          {error}
        </p>
      )}
    </div>
  );
}

// ── Hero + search panel ──────────────────────────────────────────────────

function Hero({ onSearch }) {
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState(null);

  // userLocation holds the most recently detected coordinates
  // (from the browser Geolocation API) in React state — in memory only.
  //
  // Purpose: when the Google Places API is connected later, these
  // coordinates will be used to run a "nearby places" search.
  //
  // Privacy: coordinates are NEVER displayed to the user, and NEVER
  // written to localStorage, sessionStorage, cookies or any database.
  // They exist only for the lifetime of this component in the page.
  const [userLocation, setUserLocation] = useState(null);

  function handleSubmit(e) {
    e.preventDefault();

    if (!query.trim()) {
      setNotice({
        type: "search",
        text: "Please enter a city, locality, landmark, address or PIN code to search.",
      });
      return;
    }

    // Real search: hand the query to the app, which calls the
    // backend and renders results below the hero.
    if (onSearch) {
      onSearch(query.trim());
      setNotice(null);
    } else {
      setNotice({
        type: "search",
        text: "Search is not available right now.",
      });
    }
  }

  function handleDetect(coords) {
    // Keep coordinates in React memory only.
    // They will be used for nearby search when Google Places is integrated.
    setUserLocation(coords);

    // Clear any previous manual search.
    setQuery("");

    // Show an honest location-detection confirmation.
    setNotice({
      type: "location",
      text: "Your location has been detected. Nearby place discovery will be available once Google Places is connected.",
    });
  }



  return (
    <main id="main">
      <section className="hero" aria-labelledby="hero-heading">
        <div className="container">
          {/* Eyebrow */}
          <span className="hero-eyebrow" aria-hidden="true">
            🇮🇳 Accessible across India
          </span>

          {/* Headline */}
          <h1 id="hero-heading">
            Accessibility isn&apos;t a luxury.
            <br />
            <strong>It&apos;s a necessity.</strong>
          </h1>

          {/* Supporting text */}
          <p className="hero-lede">
            ACCESSMATE AI helps people with disabilities, elderly individuals,
            and anyone with mobility needs discover accessible places — from
            Leh&nbsp;to&nbsp;Chennai, from small towns to major cities.
            Search by name, address, landmark or PIN code, anywhere in India.
          </p>

          {/* Search panel */}
          <div
            className="search-panel"
            role="search"
            aria-label="Accessibility place search"
          >
            <form onSubmit={handleSubmit}>
              {/* Text search with clear button */}
              <div className="field">
                <label htmlFor="place-search">
                  Where do you need to go?
                </label>
                <div className="search-input-wrap">
                  <input
                    id="place-search"
                    type="search"
                    value={query}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      // A manual search supersedes the previously detected
                      // location — clear the in-memory coordinates.
                      setUserLocation(null);
                      if (notice) setNotice(null);
                    }}
                    placeholder="Search accessible places anywhere in India…"
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby="search-hint"
                  />
                  {query && (
                    <button
                      type="button"
                      className="clear-btn"
                      onClick={() => {
                        setQuery("");
                        // Move focus back to the search input after
                        // clearing, so keyboard users stay oriented.
                        document.getElementById("place-search").focus();
                      }}
                      aria-label="Clear search text"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>

              {/* Location detection */}
              <div className="location-row">
                <span
                  style={{ fontSize: "0.95rem", color: "var(--muted)", fontWeight: 500 }}
                >
                  Or:
                </span>
                <DetectLocation onDetect={handleDetect} />
              </div>

              {/* Submit */}
              <div className="search-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  aria-label="Search for accessible places"
                >
                  Search
                </button>
              </div>
            </form>

            {/* Inline notice: honest "coming soon" message, never fake results */}
            {notice && (
              <p className="notice" role="status" aria-live="polite">
                {notice.text}
              </p>
            )}

            <p id="search-hint" className="search-hint">
              Try a category with a location, e.g. &ldquo;restaurants in
              Phagwara&rdquo; or &ldquo;hospitals in Jalandhar&rdquo;.
              Place data comes from OpenStreetMap, across all of India.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

// ── Accessibility category cards ─────────────────────────────────────────

const CATEGORIES = [
  {
    icon: "♿",
    title: "Wheelchair Access",
    desc: "Ramps, step-free entrances, wide doorways and lifts.",
  },
  {
    icon: "🚻",
    title: "Accessible Restrooms",
    desc: "Grab rails, turning space and appropriate fixtures.",
  },
  {
    icon: "🅿️",
    title: "Accessible Parking",
    desc: "Designated bays, proximity to entrances and kerb cuts.",
  },
  {
    icon: "💺",
    title: "Accessible Seating",
    desc: "Priority seating, armrests and reserved areas.",
  },
  {
    icon: "🛗",
    title: "Lifts & Elevators",
    desc: "Working lifts with Braille panels and audio announcements.",
  },
  {
    icon: "🦯",
    title: "Visual Accessibility",
    desc: "Tactile paths, high-contrast signage and audio cues.",
  },
  {
    icon: "🏥",
    title: "Medical Facilities",
    desc: "Hospitals, clinics and pharmacies with accessible layouts.",
  },
  {
    icon: "🚉",
    title: "Transit Access",
    desc: "Accessible metro, bus and railway station features.",
  },
];

function Categories() {
  return (
    <section
      id="categories"
      className="section"
      aria-labelledby="categories-heading"
    >
      <div className="container">
        <div className="section-head">
          <h2 id="categories-heading">What are you looking for?</h2>
          <p>
            Browse by the accessibility feature that matters most to you.
          </p>
        </div>

        <ul className="card-grid" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {CATEGORIES.map(({ icon, title, desc }) => (
            <li key={title}>
              {/* Each category will become a search filter in a later stage */}
              <article className="card">
                <div className="card-icon" aria-hidden="true">
                  {icon}
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ── How it works ─────────────────────────────────────────────────────────

const STEPS = [
  {
    num: "1",
    title: "Search anywhere in India",
    desc: "Type a city, locality, landmark, address or PIN code — or tap 'Use my location' to search near you.",
  },
  {
    num: "2",
    title: "See verified evidence",
    desc: "Every piece of accessibility information is tagged with a clear evidence status so you know exactly how reliable it is.",
  },
  {
    num: "3",
    title: "Contribute to the community",
    desc: "Visited a place? Report what you found. Your experience helps others with disabilities across India make informed decisions.",
  },
  {
    num: "4",
    title: "Plan with confidence",
    desc: "Filter by feature, check details, and plan your visit knowing what to expect when you arrive.",
  },
];

function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="section section-alt"
      aria-labelledby="how-heading"
    >
      <div className="container">
        <div className="section-head">
          <h2 id="how-heading">How ACCESSMATE works</h2>
          <p>
            Honest, evidence-backed accessibility information — not guesswork.
          </p>
        </div>

        <ol
          className="steps"
          style={{ listStyle: "none", padding: 0, margin: 0 }}
        >
          {STEPS.map(({ num, title, desc }) => (
            <li key={num}>
              <div className="step">
                <div className="step-number" aria-hidden="true">
                  {num}
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ── Evidence statuses ────────────────────────────────────────────────────

function EvidenceStatuses() {
  return (
    <section
      id="evidence"
      className="section"
      aria-labelledby="evidence-heading"
    >
      <div className="container">
        <div className="section-head">
          <h2 id="evidence-heading">Our evidence standards</h2>
          <p>
            Every accessibility claim carries one of three evidence statuses.
            We never invent information — we only show what can be substantiated.
          </p>
        </div>

        <ul className="status-list" style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {/* VERIFIED */}
          <li>
            <article className="status-card verified">
              <span className="status-tag">✅ Verified / Provider-listed</span>
              <h3>Confirmed by the place itself</h3>
              <p>
                The business, institution or facility has officially listed
                their accessibility features — through Google Business Profile,
                a government register, or direct verification by our team.
              </p>
            </article>
          </li>

          {/* COMMUNITY */}
          <li>
            <article className="status-card community">
              <span className="status-tag">🗣️ Community-reported</span>
              <h3>Shared by people who have been there</h3>
              <p>
                A member of the ACCESSMATE community visited this place and
                reported what they found. Useful, but not independently
                verified — conditions may have changed.
              </p>
            </article>
          </li>

          {/* UNKNOWN */}
          <li>
            <article className="status-card unknown">
              <span className="status-tag">❓ Unknown / Not available</span>
              <h3>No confirmed information yet</h3>
              <p>
                We have no verified or community-sourced data for this place.
                We will never assume a place is accessible without evidence.
                You can help by reporting after your visit.
              </p>
            </article>
          </li>
        </ul>

        <p className="evidence-note">
          <strong>Important:</strong> ACCESSMATE AI does not invent accessibility
          information. We do not display fake ratings, fabricated reviews, or
          unverified claims. If we don&apos;t know, we say so.
        </p>
      </div>
    </section>
  );
}

// ── Footer ───────────────────────────────────────────────────────────────

function Footer() {
  return (
    <footer className="footer" role="contentinfo">
      <div className="container">
        <p className="footer-tag">ACCESSMATE AI</p>
        <p>
          An AI-powered accessibility discovery platform for India.
          Built for the people who deserve better information.
        </p>
      </div>
    </footer>
  );
}

// ── Root App ─────────────────────────────────────────────────────────────

export default function App() {
  // Place-search state, fed by the backend.
  // status: "idle" | "loading" | "error" | "empty" | "success"
  const [searchState, setSearchState] = useState({ status: "idle" });

  async function handleSearch(query) {
    setSearchState({ status: "loading", query });

    try {
      const data = await searchPlaces(query);
      if (data?.success && Array.isArray(data.results) && data.results.length > 0) {
        setSearchState({ status: "success", query, data });
      } else if (data?.success) {
        setSearchState({ status: "empty", query, data });
      } else {
        setSearchState({
          status: "error",
          query,
          error: data?.error || "The search returned no usable response.",
        });
      }
    } catch (err) {
      setSearchState({ status: "error", query, error: err.message });
    }
  }

  return (
    <>
      {/* Skip link: lets keyboard users jump straight to content */}
      <a href="#main" className="skip-link">
        Skip to main content
      </a>

      <Navbar />
      <Hero onSearch={handleSearch} />
      <PlaceResults searchState={searchState} />
      <Categories />
      <HowItWorks />
      <EvidenceStatuses />
      <Footer />
    </>
  );
}
