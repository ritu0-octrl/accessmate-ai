// ACCESSMATE AI — dashboard sidebar navigation

const ITEMS = [
  { key: "overview", label: "Overview", icon: "◎" },
  { key: "explore", label: "Explore Map", icon: "🗺" },
  { key: "places", label: "Places", icon: "🏢" },
  { key: "transport", label: "Public Transport", icon: "🚉" },
  { key: "roads", label: "Roads & Footpaths", icon: "🚶" },
  { key: "reports", label: "Accessibility Reports", icon: "📝" },
  { key: "analytics", label: "Analytics", icon: "📊" },
];

export default function Sidebar({ active, onSelect, stats }) {
  return (
    <aside className="sidebar" aria-label="Dashboard navigation">
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true">A</span>
        <span className="sidebar-brand-name">
          ACCESSMATE <em>AI</em>
        </span>
      </div>

      <nav aria-label="Sections">
        <ul className="sidebar-nav">
          {ITEMS.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                className={active === item.key ? "active" : ""}
                onClick={() => onSelect(item.key)}
                aria-current={active === item.key ? "page" : undefined}
              >
                <span aria-hidden="true">{item.icon}</span>
                {item.label}
                {item.key === "analytics" && stats?.total > 0 && (
                  <span className="sidebar-badge">{stats.total}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="sidebar-foot">
        <p>
          Evidence standards: provider-listed · community-reported · unknown.
          <br />
          We never invent accessibility information.
        </p>
      </div>
    </aside>
  );
}
