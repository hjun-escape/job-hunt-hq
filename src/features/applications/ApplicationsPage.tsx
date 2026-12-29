import { useMemo, useState } from "react";
import { entryNow, navigate } from "../../app/router";
import type { PageProps } from "../../app/routes";
import { useAtEntry } from "../../app/wayBack";
import { allTags, emptyFilter, filterApplications, type AppFilter, type SponsorshipFilter } from "../../domain/applicationFilters";
import { dayOf, daysToDeadline, formatDay, formatForHome, isPastDate, rawAt, rawDate, readDate, sortDate, urgency, type Urgency } from "../../domain/dates";
import { slotOf } from "../../domain/interviews";
import { boardOrder } from "../../domain/kanban";
import { companyLabel, notAllHere } from "../../domain/notLoaded";
import { priorityScore } from "../../domain/scoring";
import { hasStep, isWaiting, stepText, textOf, titleOf } from "../../domain/stage";
import type { Application, ColorToken } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { maySayNone, moreMayCome } from "../../store/store";
import { Chip, PickChip } from "../../ui/Chip";
import { inOnePiece, Table } from "../../ui/Table";
import { Shown } from "../../ui/Shown";
import type { Column, SortDir } from "../../ui/sortRows";
import { ApplicationDetail, type Tab } from "./ApplicationDetail";
import { ColumnChooser } from "./ColumnChooser";
import { loadColumnPrefs, saveColumnPrefs } from "./columnPrefs";
import { FlowView } from "./FlowView";
import { KanbanBoard } from "./KanbanBoard";

const URGENCY_COLOR: Record<Urgency, ColorToken> = { overdue: "red", urgent: "red", soon: "amber", later: "gray" };
const SPONSORSHIP_OPTIONS: { value: SponsorshipFilter; label: string }[] = [
  { value: "", label: "Any" }, { value: "needs", label: "Needs sponsorship" }, { value: "no_need", label: "No sponsorship needed" }, { value: "offered", label: "Sponsorship offered" }, { value: "not_offered", label: "Sponsorship not offered" },
];
/** The views of the page. The first one is there without a word in the address. */
const VIEWS = [{ id: "table", label: "Table view", query: "" }, { id: "board", label: "Board view", query: "?view=board" }, { id: "flow", label: "Flow view", query: "?view=flow" }] as const;

export function ApplicationsPage({ parts, query }: PageProps) {
  const { repo } = useApp();
  const state = useAppState();
  const settings = useSettings();
  /** The stage that the address names, empty where it names none. */
  const named = query.get("status") ?? "";
  /** The last one that was taken from the address, and at which entry of the history. The page takes it once for each new entry, as from a
   * bookmark, and where the address names another one. So what the person has chosen since is still there after a look at a job. */
  const entry = entryNow(), [taken, setTaken] = useAtEntry("applications stage taken", { stage: named, entry });
  const [chosen, setChosen] = useAtEntry<AppFilter>("applications filter", () => ({ ...emptyFilter(), statusId: named }));
  if (named && (named !== taken.stage || entry !== taken.entry)) {
    setTaken({ stage: named, entry });
    setChosen({ ...chosen, statusId: named });
  }
  const tags = useMemo(() => allTags(Object.values(state.applications)), [state.applications]);
  /** What is chosen, without what its box does not offer any more: it would say "Any" and hide jobs. A stage, a country or a channel
   * can be deleted in another window meanwhile, and the last job with a tag can lose it. */
  const filter = useMemo(() => {
    const { statuses, countries, channels } = settings.pickLists;
    const inList = (list: { id: string }[], id: string) => (list.some((entry) => entry.id === id) ? id : "");
    return {
      ...chosen, statusId: inList(statuses, chosen.statusId), countryId: inList(countries, chosen.countryId),
      channelId: inList(channels, chosen.channelId), tag: tags.includes(chosen.tag) ? chosen.tag : "",
    };
  }, [chosen, settings, tags]);
  const [visible, setVisible] = useState<string[]>(loadColumnPrefs);
  const [sortKey, setSortKey] = useAtEntry("applications sort column", () => (visible.includes("deadline") ? "deadline" : "company"));
  const [sortDir, setSortDir] = useAtEntry<SortDir>("applications sort direction", "asc");
  // The column can have been hidden just now, or since the entry that Back leads to.
  if (!visible.includes(sortKey)) { setSortKey("company"); setSortDir("asc"); }
  const [tab, setTab] = useAtEntry<Tab>("application tab", "overview");
  // The chosen tab stays when the drawer moves to another application, and is forgotten when it closes. Back and Forward lead to the
  // one that was chosen there.
  if (!parts[0] && tab !== "overview") setTab("overview");
  const pl = settings.pickLists;
  const tz = settings.homeTz;
  const { id: view, query: viewQuery } = VIEWS.find(({ id }) => id === query.get("view")) ?? VIEWS[0];

  const rows = useMemo(
    // The flow is about the stages themselves, and has no ends without the closed jobs. Both choices stay for the other views.
    () => filterApplications(Object.values(state.applications), view === "flow" ? { ...filter, statusId: "", includeClosed: true } : filter, { companies: state.companies, settings }),
    [state.applications, state.companies, settings, filter, view],
  );
  /** What it says without a row while more can come. A text also looks in the names of the companies. */
  const coming = moreMayCome(state, "applications", ...(filter.text.trim() ? ["companies" as const] : []));
  const stageOrder = useMemo(() => new Map(boardOrder(settings).map((s, place) => [s.id, place])), [settings]);

  const columns: Column<Application>[] = [
    { key: "company", header: "Company", render: (a) => <strong>{companyLabel(state, a.companyId)}</strong>, sortValue: (a) => textOf(state.companies[a.companyId]?.name) },
    { key: "title", header: "Role", render: (a) => <>{titleOf(a)}{a.reqId ? <span className="muted"> · {a.reqId}</span> : null}</>, sortValue: (a) => textOf(a.title) },
    {
      key: "where", header: "Where",
      render: (a) => (
        <>
          {pl.countries.find((c) => c.id === a.countryId)?.label ?? a.countryId}
          {a.city ? ` · ${a.city}` : ""}
          {a.workModeId ? <span className="muted"> · {pl.workModes.find((w) => w.id === a.workModeId)?.label}</span> : null}
        </>
      ),
      sortValue: (a) => `${a.countryId} ${a.city ?? ""}`,
    },
    { key: "status", header: "Status", render: (a) => <PickChip list={pl.statuses} id={a.statusId} />, sortValue: (a) => stageOrder.get(a.statusId) },
    {
      key: "score", header: "Tier / score",
      render: (a) => <>{a.tier ?? <span className="muted">—</span>} <span className="muted">{priorityScore(a, settings.priorityWeights) ?? ""}</span></>,
      sortValue: (a) => priorityScore(a, settings.priorityWeights),
    },
    {
      key: "deadline", header: "Deadline",
      render: (a) => {
        const f = a.deadline ? formatForHome(a.deadline, tz) : null;
        if (!a.deadline || !f?.home) return <span className="muted">—</span>;
        if (!readDate(a.deadline.at)) return <span className="chip chip-gray chip-text">{f.home}</span>; // the text that an import stored
        const u = urgency(daysToDeadline(a.deadline, tz));
        return <Chip color={URGENCY_COLOR[u]} title={f.source ?? undefined}>{f.home}</Chip>;
      },
      // `slotOf` reads a deadline as it does a round. What is stored as bare text has none, and sorts by that text, as it shows it.
      sortValue: (a) => sortDate(slotOf(a.deadline, tz).at) || rawAt(a.deadline),
    },
    {
      key: "next", header: "Next action",
      render: (a) => {
        if (!hasStep(a)) return <span className="muted">—</span>;
        const waits = isWaiting(a), due = rawDate(a.nextActionDue);
        return (
          <>
            {waits ? <span className="muted">Waiting </span> : null}
            {stepText(a)}
            {a.nextActionDue ? <>{" "}<span className={!waits && isPastDate(a.nextActionDue, tz) ? "chip chip-red" : "muted"} style={inOnePiece(due)}>{due}</span></> : null}
          </>
        );
      },
      sortValue: (a) => sortDate(a.nextActionDue),
    },
    { key: "channel", header: "Channel", render: (a) => <PickChip list={pl.channels} id={a.channelId} />, sortValue: (a) => a.channelId },
    { key: "updated", header: "Updated", render: (a) => dayOf(a.updatedAt, tz) ?? formatDay(a.updatedAt), sortValue: (a) => sortDate(a.updatedAt) },
  ];
  const shownColumns = columns.filter((c) => visible.includes(c.key));

  const onSort = (key: string) => {
    if (key === sortKey) setSortDir(sortDir === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("asc"); }
  };
  const set = (p: Partial<AppFilter>) => setChosen({ ...filter, ...p });
  const chooseColumns = (keys: string[]) => {
    setVisible(keys);
    saveColumnPrefs(keys);
  };
  const addressOf = (id: string) => `/applications/${id}${viewQuery}`;
  const openDetail = (id: string) => navigate(addressOf(id));
  const emptyText = coming || (repo.readOnly ? "No applications match." : 'No applications match. Add one with "Add job".');

  return (
    <section>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Applications</h1>
        <div className="row">
          <div className="row views" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" className={view === v.id ? "btn primary" : "btn"} aria-pressed={view === v.id} onClick={() => navigate(`/applications${v.query}`)}>{v.label}</button>
            ))}
          </div>
          {view === "table" ? <ColumnChooser visible={visible} onChange={chooseColumns} /> : null}
        </div>
      </div>
      <div className={view === "flow" ? "toolbar" : "toolbar filters"}>{/* only a bar that ends with the count, see app.css */}
        <label className="field text-field"><span className="field-label">Search</span><input value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="Company, title, city, tag" /></label>
        <label className="field"><span className="field-label">Filter by country</span>
          <select aria-label="Filter by country" value={filter.countryId} onChange={(e) => set({ countryId: e.target.value })}>
            <option value="">All</option>{pl.countries.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        {view === "flow" ? null : (
          <label className="field"><span className="field-label">Filter by status</span>
            <select aria-label="Filter by status" value={filter.statusId} onChange={(e) => set({ statusId: e.target.value })}>
              <option value="">All open</option>{pl.statuses.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span className="field-label">Filter by tier</span>
          <select aria-label="Filter by tier" value={filter.tier} onChange={(e) => set({ tier: e.target.value as AppFilter["tier"] })}>
            <option value="">Any</option><option value="A">A</option><option value="B">B</option><option value="C">C</option>
          </select>
        </label>
        <label className="field"><span className="field-label">Filter by channel</span>
          <select aria-label="Filter by channel" value={filter.channelId} onChange={(e) => set({ channelId: e.target.value })}>
            <option value="">Any</option>{pl.channels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">Filter by sponsorship</span>
          <select aria-label="Filter by sponsorship" value={filter.sponsorship} onChange={(e) => set({ sponsorship: e.target.value as SponsorshipFilter })}>
            {SPONSORSHIP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className="field"><span className="field-label">Filter by tag</span>
          <select aria-label="Filter by tag" value={filter.tag} onChange={(e) => set({ tag: e.target.value })}>
            <option value="">Any</option>{tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        {view === "flow" ? null : (
          <div className="row">
            <label className="row"><input type="checkbox" checked={filter.includeClosed} onChange={(e) => set({ includeClosed: e.target.checked })} /> Include closed</label>
            <Shown rows={rows.length} coming={coming} />
          </div>
        )}
      </div>
      {view === "board" ? (
        <>
          {/* Its empty columns alone would say that there is none. */}
          {rows.length === 0 && coming ? <p className="muted">{coming}</p> : null}
          <KanbanBoard apps={rows} notKnown={rows.length === 0 && !!coming} includeClosed={filter.includeClosed || !!filter.statusId} selectedId={parts[0]} onOpen={openDetail} />
        </>
      ) : view === "flow" ? (
        <FlowView apps={rows} emptyText={emptyText} late={coming && notAllHere(state, maySayNone(state, "applications") ? undefined : "applications")} openedId={parts[0]} hrefOf={(id) => `#${addressOf(id)}`} />
      ) : (
        <Table rows={rows} columns={shownColumns} sortKey={sortKey} sortDir={sortDir} onSort={onSort}
          onRowClick={(a) => openDetail(a.id)} selectedId={parts[0]}
          emptyText={emptyText} />
      )}
      {parts[0] ? <ApplicationDetail key={parts[0]} id={parts[0]} tab={tab} onTab={setTab} onClose={() => navigate(`/applications${viewQuery}`)} /> : null}
    </section>
  );
}
