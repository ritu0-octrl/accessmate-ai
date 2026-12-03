// ACCESSMATE AI — application root
//
// The original marketing homepage was redesigned (Phase 4) into the
// city accessibility intelligence dashboard. The evidence rules it
// stood for live on across the dashboard: unknown stays unknown.

import "./index.css";
import "./dashboard.css";
import Dashboard from "./components/Dashboard.jsx";

export default function App() {
  return (
    <>
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <Dashboard />
    </>
  );
}
