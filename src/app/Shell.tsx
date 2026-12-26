import { useEffect, useState } from "react";
import { useAppState } from "../store/context";
import { DraftPlace } from "../ui/useUnsent";
import { navigate, useRoute } from "./router";
import { NAV, PAGES } from "./routes";

export function Shell() {
  const state = useAppState();
  const route = useRoute();
  const key = route.parts[0] ?? "";
  const nav = state.canEdit ? NAV : NAV.filter((n) => !n.private);
  const hidden = !state.canEdit && NAV.some((n) => n.private && n.key === key);
  const Page = hidden ? undefined : PAGES[key];
  const routeQuery = key === "search" ? (route.query.get("q") ?? "") : "";
  const [q, setQ] = useState(routeQuery);
  useEffect(() => { if (key === "search") setQ(routeQuery); }, [key, routeQuery]);
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <div className="brand">Job Hunt HQ</div>
        {nav.map((n) => (
          <a key={n.key} href={`#${n.to}`} className={key === n.key ? "nav-item active" : "nav-item"} aria-current={key === n.key ? "page" : undefined}>
            {n.label}
          </a>
        ))}
      </nav>
      <main className="main">
        <div className="topbar">
          <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(q.trim())}`); }}>
            <input type="search" aria-label="Search everything" placeholder={state.canEdit ? "Search companies, roles, contacts, answers" : "Search companies and roles"} value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
        </div>
        {state.readOnly && (
          <div className="banner banner-warn" role="alert">
            Storage is unavailable in this view. You can browse, but changes will not be saved.
          </div>
        )}
        {!state.readOnly && !state.canEdit && (
          <div className="banner" role="note">You can look at this tracker but not change it. Only its owner and Editors can.</div>
        )}
        {!state.ready ? (
          <div className="boot">Connecting to storage…</div>
        ) : Page ? (
          // The address names the page and the record that is open on it.
          <DraftPlace value={route.path}>
            <Page parts={route.parts.slice(1)} query={route.query} />
          </DraftPlace>
        ) : (
          <div className="empty">
            <h2>Nothing at {route.path}</h2>
            <a href="#/">Go to the dashboard</a>
          </div>
        )}
      </main>
    </div>
  );
}
