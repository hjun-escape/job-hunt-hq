import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TodayTitle } from "../features/dashboard/TodayTitle";
import { useAppState } from "../store/context";
import { QuestionOpen } from "../ui/Confirm";
import { OpenDrawers } from "../ui/OpenDrawers";
import { DraftPlace } from "../ui/useUnsent";
import { DrawersOverPage, WhyReadOnly } from "../ui/WhyReadOnly";
import { AddJobProvider, useAddJob } from "./AddJob";
import { Menu } from "./Menu";
import { navigate, useRoute } from "./router";
import { NAV, PAGES } from "./routes";
import { useFocusBeside, useWayBack } from "./wayBack";

export function Shell() {
  const state = useAppState();
  const route = useRoute();
  const key = route.parts[0] ?? "";
  const nav = state.canEdit ? NAV : NAV.filter((n) => !n.private);
  const hidden = !state.canEdit && NAV.some((n) => n.private && n.key === key);
  const Page = !hidden && Object.hasOwn(PAGES, key) ? PAGES[key] : undefined;
  const routeQuery = key === "search" ? (route.query.get("q") ?? "") : "";
  const [q, setQ] = useState(routeQuery);
  useEffect(() => { if (key === "search") setQ(routeQuery); }, [key, routeQuery]);
  const [drawers, setDrawers] = useState(0);
  const main = useRef<HTMLElement>(null);
  const notePress = useWayBack(main, route);
  const focusBeside = useFocusBeside(main);
  const shell = useRef<HTMLDivElement>(null);
  const openDrawers = useRef(0);
  /** While a drawer or a question lies over the page, neither Tab nor a screen reader gets behind it. This is set on the
   * element itself, because a state would draw the whole page once more. */
  const cover = useCallback(() => { shell.current?.toggleAttribute("inert", openDrawers.current > 0); }, []);
  const countDrawer = useCallback((by: 1 | -1) => { openDrawers.current += by; cover(); }, [cover]);
  // A record that is there from the start counts itself before React has given this its element.
  useLayoutEffect(cover, [cover]);
  return (
    // Around the form for a new job too, which covers the page and its line like any record.
    <DrawersOverPage value={setDrawers}>
      <OpenDrawers value={countDrawer}>
        <CountQuestion />
        <AddJobProvider address={`${route.path}?${route.query}`}>
          <div ref={shell} className="shell">
            {/* The address names the page that is open, so this link does not change it. */}
            <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>Skip to the page</a>
            <Menu items={nav} current={key} />
            <main ref={main} className="main" id="main" tabIndex={-1} onClickCapture={notePress} {...focusBeside}>
              <div className="topbar">
                {key === "" && state.settings && <TodayTitle />}
                <form role="search" onSubmit={(e) => { e.preventDefault(); navigate(`/search?q=${encodeURIComponent(q.trim())}`); }}>
                  <svg viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.5" /><path d="M9.5 9.5 13 13" /></svg>
                  <input type="search" aria-label="Search everything" placeholder={state.canEdit ? "Search companies, roles, contacts, answers" : "Search companies and roles"} value={q} onChange={(e) => setQ(e.target.value)} />
                </form>
                <AddJobButton />
              </div>
              <WhyReadOnly covered={drawers > 0} />
              {!state.ready ? (
                <div className="boot">Connecting to storage…</div>
              ) : (
                <Fragment key={key}>
                  {Page ? (
                    // The address names the page and the record that is open on it.
                    <DraftPlace value={route.path}>
                      <Page parts={route.parts.slice(1)} query={route.query} />
                    </DraftPlace>
                  ) : (
                    <div className="empty">
                      {hidden ? <><h2>This page is hidden from you</h2><p>Only the owner and Editors of this tracker can open it.</p></> : <h2>Nothing at {route.path}</h2>}
                      <a href="#/">Go to the dashboard</a>
                    </div>
                  )}
                </Fragment>
              )}
            </main>
          </div>
        </AddJobProvider>
      </OpenDrawers>
    </DrawersOverPage>
  );
}

/** Counts an open question like a drawer. It is a part of its own because the shell would draw the whole page once more. */
function CountQuestion() {
  const isOpen = useContext(QuestionOpen);
  const count = useContext(OpenDrawers);
  useLayoutEffect(() => {
    if (!isOpen) return;
    count(1);
    return () => count(-1);
  }, [isOpen, count]);
  return null;
}

function AddJobButton() {
  const addJob = useAddJob();
  if (!addJob) return null;
  return <button type="button" className="btn" onClick={addJob}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1v10M1 6h10" /></svg>Add job</button>;
}
