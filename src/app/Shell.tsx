import { useEffect, useState } from "react";
import { useAppState } from "../store/context";
import { DraftPlace } from "../ui/useUnsent";
import { DrawersOverPage, WhyReadOnly } from "../ui/WhyReadOnly";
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
  const [drawers, setDrawers] = useState(0);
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
        <WhyReadOnly covered={drawers > 0} />
        {!state.ready ? (
          <div className="boot">Connecting to storage…</div>
        ) : Page ? (
          // The address names the page and the record that is open on it.
          <DraftPlace value={route.path}>
            <DrawersOverPage value={setDrawers}>
              <Page parts={route.parts.slice(1)} query={route.query} />
            </DrawersOverPage>
          </DraftPlace>
        ) : (
          <div className="empty">
            {hidden ? <><h2>This page is hidden from you</h2><p>Only the owner and Editors of this tracker can open it.</p></> : <h2>Nothing at {route.path}</h2>}
            <a href="#/">Go to the dashboard</a>
          </div>
        )}
      </main>
    </div>
  );
}
