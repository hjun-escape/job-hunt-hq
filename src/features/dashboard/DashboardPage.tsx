import type { DateTime } from "luxon";
import { useContext, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { followUpFlags, type FollowUpFlag } from "../../domain/agenda";
import { dayLabel, todayIso, usableZone } from "../../domain/dates";
import { facts, quietLines, quietText, type DayFact, type QuietId, type QuietLine } from "../../domain/forget";
import { COMPANY_NOT_LOADED, missingList, stillBrings, withNotLoaded } from "../../domain/notLoaded";
import { nameOf, type Job } from "../../domain/stage";
import { aheadWords, closedAgo, lateWords, tasksOf, type Records, type Task } from "../../domain/tasks";
import { dayPlan, keepToday, lateNote, leadWords } from "../../domain/today";
import type { CollectionName, ISODate, Settings } from "../../domain/types";
import { interviewsAhead, isOfToday, isPending, standing, type Upcoming } from "../../domain/upcoming";
import { useApp, useAppState, useSettings } from "../../store/context";
import { arrived, asFarAsKnown, whenEmpty, whenNone } from "../../store/store";
import { countAt } from "../../ui/useChosen";
import { useMedia } from "../../ui/useMedia";
import { useNow } from "../../ui/useNow";
import { UnsentContext } from "../../ui/useUnsent";
import { useForgetLines, useNewTracker, useStartLines, type ForgetLine, type LineButton } from "./added";
import { Facts } from "./Facts";
import { GUARD_MS, heldOrder, type Act } from "./hold";
import { pressOf } from "./HoldButton";
import { Interviews, type Listed } from "./Interviews";
import { companiesIn, Fold, rowItems, Rows, Section, useKeptFocus, useShown, type ListLimit } from "./lists";
import { isBusy } from "./Row";
import { actsOf, CALLED_OFF, capital, interviewRow, large, NO_TIME, personRow, quietRow, taskRow, type RowData } from "./rows";
import { StageSection } from "./StageSection";
import { PressButton, StartLines } from "./StartLines";
import { useGlide } from "./useGlide";
import { useHold, type Hold } from "./useHold";

/** How many tasks of today are large. */
const LARGE = 3;
const LATE_ON_PHONE: ListLimit = { over: 5, first: 5, words: (_hidden, all) => `Show all ${all} late` };

/** "Final round (0), Saved (1)", in the order of these rows, which have their stage as `run`. The number leaves out finished rows,
 * as the count of the line does. The name of their stage stays as long as they do: on fewer lines, the names would move the rows
 * below. */
function stagesOf(rows: RowData[], isLeft: (row: RowData) => boolean): string {
  const stages = [...new Set(rows.map(({ run }) => run))], left = rows.filter(isLeft);
  return stages.map((stage) => `${stage} (${left.filter(({ run }) => run === stage).length})`).join(", ");
}

/** What has links and buttons and is no row. A row asks by itself, see `RowLink` and `HoldButton`. */
const NO_ROWS = ".d-facts > li, .d-starts > li, .d-fold, .d-more-row, .d-foot";

/** What this page calls the contacts. */
const PEOPLE = "people";

/** The lines that hold a job because it has no interview. */
const WITHOUT_INTERVIEW: ReadonlySet<QuietId> = new Set(["fresh", "planned", "noReply", "dayUnknown"]);

/** What the page works with: the records, and whether the interviews have arrived. Until then only those that were added here are
 * there. The companies have a stand-in for each that is still on its way. */
interface Loaded extends Records {
  interviewsArrived: boolean;
  /** Whether a job without an interview here is said to have none. Also from the browser's own copy, or its line would come late at
   * every start, but not once the storage has failed: what the copy lacks does not come any more then. Nor while a restore runs: it
   * writes the interviews one by one, after the jobs. */
  concludesNone: boolean;
}

/** What the page is made of. */
function workOut(records: Loaded, settings: Settings, now: DateTime) {
  const tasks = tasksOf(records, settings, now), ahead = interviewsAhead(records, settings, now);
  const quiet = quietLines(records, settings, now, tasks, ahead).filter(({ id }) => records.concludesNone || !WITHOUT_INTERVIEW.has(id));
  return { records, tasks, ahead, quiet, flags: followUpFlags(records, settings, now) };
}

/** What could change the day. Until the interviews have arrived, their list shows none that a clash could lead to. */
function factsOf({ records, ahead, quiet }: ReturnType<typeof workOut>, settings: Settings): DayFact[] {
  const all = facts(settings, ahead, quiet.find(({ id }) => id === "planned")?.rows ?? []);
  return records.interviewsArrived ? all : all.map((fact): DayFact => (fact.to === "interviews" ? { ...fact, to: { page: "interviews" } } : fact));
}

/** The page as it was at the first click. */
interface AtClick {
  /** The key of its large task. */
  lead: string | null;
  /** The ids of the interviews of that day that have stood there ever since. */
  interviews: ReadonlySet<string>;
  /** All interviews ahead. */
  ahead: Upcoming[];
  /** The ids of the people to contact. */
  people: ReadonlySet<string>;
  /** What it was made of. */
  records: Loaded;
  /** The time of the first press in Today, whose rows stay from then on whatever the clock says. Null before there was one. */
  inToday: DateTime | null;
  /** The lines of Easy to forget, as they stood at the last click in one of them. */
  lines: ForgetLine[];
  /** What says that the interviews have not arrived. Empty where they had. */
  noInterviews: string;
}

/** A task of today whose button was pressed here. */
interface Pressed {
  day: ISODate;
  /** Not once it was undone, or its write was refused. */
  isDone: boolean;
}

/** What a row of Today was as its button was pressed: the large task of another day, a deadline that had closed, or any other. The
 * first two stand below the sentence that nothing is due. */
type Was = "lead" | "closed" | "due";

/** The lines of this page under Easy to forget. While rows keep their place these are the ones from before the press, because Done
 * can put its job into a line above its own. Only what waits past its date is from now, in the order from before: its rows have
 * buttons, which are about the records as they are now. */
function quietFrom(before: QuietLine[], now: QuietLine[]): QuietLine[] {
  const waits = now.filter(({ id }) => id === "waits");
  return before.flatMap((line) => (line.id === "waits" ? waits.map((w) => ({ ...w, rows: heldOrder(line.rows, w.rows, new Set()) })) : line));
}

const same = ({ id }: { id: string }) => (other: { id: string }): boolean => other.id === id;

/** The lines as they stood before, also those that are not given any more, then the new ones. */
function inOldOrder(before: ForgetLine[], now: ForgetLine[]): ForgetLine[] {
  return [...before.map((line) => now.find(same(line)) ?? { ...line, rows: [] }), ...now.filter((line) => !before.some(same(line)))];
}

/** What stands in place of the lists while there is no application. The first button is the main one. */
function NewTracker({ buttons }: { buttons: LineButton[] }) {
  return (
    <div className="d-start">
      <p>No applications yet. Add the first job you want to apply to, and this page will show what to do next.</p>
      <div className="d-start-buttons">{buttons.map((button, n) => <PressButton key={button.label} button={button} primary={n === 0} />)}</div>
    </div>
  );
}

export function DashboardPage() {
  const state = useAppState();
  const settings = useSettings();
  const { repo } = useApp();
  const { choosing } = useContext(UnsentContext);
  const now = useNow();
  const isWide = useMedia("(min-width: 1360px)"), isPhone = useMedia("(max-width: 720px)"), isNarrow = useMedia("(max-width: 571px)");
  const startLines = useStartLines(), forgetLines = useForgetLines(), newTracker = useNewTracker();
  const shown = useShown();
  const keptFocus = useKeptFocus();
  const page = useRef<HTMLDivElement>(null);
  const { movedAt } = useGlide(page, shown.lists);
  const holding = useHold<RowData>((list) => ({ busy: isBusy(list) }), movedAt);
  /** Stops a press on a fact, on a start line, on a line that opens or on a stage, by the rule of the rows: a pointer that comes too soon
   * after that has moved was meant for what stood there. A link that opens beside this page is left alone. */
  const onlyAimed = (e: MouseEvent<HTMLElement>) => {
    const pressed = e.target instanceof Element ? e.target.closest("a, button") : null, part = pressed?.closest(NO_ROWS), { at, isPointer } = pressOf(e);
    if (!pressed || !part || !isPointer || at - movedAt(part) >= GUARD_MS) return;
    if (pressed.matches("a") && (e.ctrlKey || e.metaKey || e.shiftKey)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const [atClick, setAtClick] = useState<AtClick | null>(null);
  /** Null once no row keeps its place any more. Until then no other task becomes large. */
  const kept = holding.holding ? atClick : null;
  /** The tasks of today whose button was pressed here. */
  const [pressed, setPressed] = useState<ReadonlyMap<string, Pressed>>(new Map());
  const [was, setWas] = useState<ReadonlyMap<string, Was>>(new Map());

  const home = usableZone(settings.homeTz), today = todayIso(home, now);
  const { applications, contacts, fromServer, gone } = state;
  /** The sentence in place of a list that is not there, else empty. While a restore runs, what the list has shows all the same. */
  const missing = (list: CollectionName, called?: string) =>
    (state.restoring && arrived(state, list) && Object.keys(state[list]).length > 0 ? "" : whenEmpty(state, list, "", called));
  const isEmpty = Object.keys(applications).length === 0;
  const noApplications = missing("applications"), noCompanies = missing("companies"), interviewsAway = missing("interviews"), peopleAway = missing("contacts", PEOPLE);
  // One that arrives while rows keep their place would move them, so it waits.
  const noInterviews = kept?.noInterviews ?? interviewsAway;
  const concludesNone = !state.restoring && !noInterviews && !(state.readOnly && !fromServer.interviews);
  /** The same as if nothing had been pressed yet, for as long as rows keep their place. What stands above a row with a button goes
   * by this. Else the press itself would move that row, and the second click of a double click would press another one. */
  const before = kept?.records;
  /** Those that were there at the press, as they are by now: a new time and a cancellation show at once. One that is new waits, but
   * for `comers`, also where the list was there already, because the browser's own copy can hold only some of them. */
  const interviewsNow = useMemo(() => {
    const all = Object.entries(state.interviews), those = before && all.filter(([id]) => Object.hasOwn(before.interviews, id));
    // The same object where all of them were there, or the press alone would have the whole page worked out again.
    return those && those.length < all.length ? Object.fromEntries(those) : state.interviews;
  }, [before, state.interviews]);
  /** The browser's own copy can lack a company that a record points to. That one is not gone, unless this page saw it go: until the
   * storage has answered, it is on its way. */
  const companies = useMemo(() => {
    if (fromServer.companies) return state.companies;
    const named = [...Object.values(applications), ...Object.values(contacts)].flatMap(({ companyId }) => companyId || []);
    return withNotLoaded(state.companies, named.filter((id) => !gone.companies.has(id)), COMPANY_NOT_LOADED);
  }, [fromServer.companies, state.companies, gone.companies, applications, contacts]);
  const live = useMemo(
    () => workOut({ applications, companies, contacts: peopleAway ? {} : contacts, interviews: interviewsNow, interviewsArrived: !noInterviews, concludesNone }, settings, now),
    [applications, companies, contacts, interviewsNow, noInterviews, concludesNone, peopleAway, settings, now],
  );
  const still = useMemo(() => (before && before !== live.records ? workOut(before, settings, now) : live), [before, live, settings, now]);
  /** All interviews ahead by now, and those of them that are ahead for Today. `comers`: an interview of today waits for no Undo, which can
   * be there for hours. These did not stand in Today at the press, because they are new, were moved, or midnight has passed. `stood`: the
   * others, which stand as if none had come, or the words for a clash would move what stands below them. */
  const { ahead, comers, stood } = useMemo(() => {
    if (!kept) return { ahead: live.ahead, comers: [], stood: live.ahead.filter(isOfToday) };
    const { interviews } = live.records, aheadIn = (some: typeof interviews) => interviewsAhead({ ...live.records, interviews: some }, settings, now);
    const ahead = aheadIn(state.interviews), comers = ahead.filter((one) => isOfToday(one) && !kept.interviews.has(one.id)), came = new Set(comers.map(({ id }) => id));
    return { ahead, comers, stood: aheadIn(Object.fromEntries(Object.entries(interviews).filter(([id]) => !came.has(id)))).filter(isOfToday) };
  }, [kept, live, state.interviews, settings, now]);
  // One that has left Today counts as new when it comes back.
  if (kept && stood.length < kept.interviews.size) setAtClick({ ...kept, interviews: new Set(stood.map(({ id }) => id)) });
  /** A job that a press moved to another stage is still at the one before: the lists are sorted by the stage, and print it above
   * their rows. */
  const beforePress = useMemo(() => {
    const jobs = new Map(still.tasks.map(({ job }) => [job.id, job]));
    return (job: Job): Job => {
      const { stage, rank } = jobs.get(job.id) ?? job;
      return { ...job, stage, rank };
    };
  }, [still]);
  const isLeft = ({ key }: { key: string }) => !holding.held.has(key);
  /** Without the finished ones. They count nowhere any more, also while the write is still on its way. */
  const left = useMemo(() => live.tasks.filter(isLeft).map((task) => ({ ...task, job: beforePress(task.job) })), [live, beforePress, holding.held]);
  /** The same records at the time of the first press in Today, once that is over: those of now, and those from before the press. */
  const inToday = kept?.inToday, isLater = !!inToday && inToday !== now;
  const then = useMemo(() => (isLater ? [live, still].map(({ records }) => tasksOf(records, settings, inToday)) : null), [isLater, inToday, live, still, settings]);
  const asThen = (some: Task[], n: number) => (then ? keepToday(some, then[n], holding.keeps("today"), kept?.lead ?? null) : { tasks: some, brought: new Set<string>() });
  const { tasks, brought } = asThen(left, 0);
  const dayFacts = useMemo(() => factsOf(still, settings), [still, settings]);
  const acts = useMemo(() => (repo.readOnly ? null : actsOf(repo, state, companies)), [repo, state, companies]);

  /** The page while it has no lists: what says so, and below it what later parts have. */
  const withoutLists = (why: ReactNode) => (
    <div className="d-page" {...keptFocus}>
      <div className="d-list">
        {why}
        <StartLines lines={startLines} />
      </div>
    </div>
  );
  /** A restore writes the applications after all that they point to, and with "Replace everything" those from before are deleted first,
   * after their companies. So whichever of the two is missing, it is the applications that come back here last. */
  const without = (why: string, untilThen: string) =>
    withoutLists(<p className="boot d-boot">{state.restoring ? missingList(state, "applications") : `${why} ${state.readOnly ? "Reload the page to try again." : untilThen}`}</p>);
  // Also with a job that was added here meanwhile, which is not the whole tracker.
  if (noApplications) return without(noApplications, "They show here as soon as they do.");
  if (isEmpty) return withoutLists(newTracker.length > 0 ? <NewTracker buttons={newTracker} /> : <p className="boot d-boot">No applications yet.</p>);
  // Without its company each job would read "?", which means a deleted one, and a press could mark the wrong job. A restore deletes the
  // companies from before one after another, ahead of their jobs, so then one that lacks its own is enough.
  const lacksCompany = state.restoring && Object.values(applications).some(({ companyId }) => companyId && !Object.hasOwn(state.companies, companyId));
  if (noCompanies || lacksCompany) return without(noCompanies, "The applications show here as soon as they do.");

  const plan = dayPlan(tasks, stood, now, kept ? { keepLead: kept.lead, atPress: asThen(still.tasks, 1).tasks } : {});
  const { lead } = plan;
  /** Whether today asks for nothing, but for what midnight has brought while the rows of Today keep their place. */
  const nothingDue = plan.nothingDue || (plan.interviews.length === 0 && plan.today.every(({ key, over }) => over || brought.has(key)));

  /** The same button of a task that moves its job to another stage. That counts for the job while it is on its way, and so does its Undo,
   * from its press on: whoever goes on in the drawer of the job and chooses the stage that is stored by then, chooses another one. */
  const counting = ({ job }: Task, act: Act): Act => {
    const counted = <T,>(sent: Promise<T>): Promise<T> => {
      countAt(choosing, `/applications/${job.id}`, sent.then(() => {}));
      return sent;
    };
    return { ...act, write: () => { const { done, undo } = act.write(); return { done: counted(done), undo: () => counted(undo()) }; } };
  };
  /** The same button, which also notes whether the task is done. Its write is only called for a press that counts. */
  const noting = ({ key }: Task, act: Act): Act => {
    const note = (isDone: boolean) => setPressed((all) => new Map(all).set(key, { day: today, isDone }));
    return {
      ...act,
      write() {
        note(true);
        const { done, undo } = act.write(), isSaved = done.then(() => true, () => { note(false); return false; });
        // Where the write was refused, that is noted already, and the button can have been pressed again since.
        return { done, undo: async () => { await undo(); if (await isSaved) note(false); } };
      },
    };
  };
  const hold: Hold<RowData> = {
    ...holding,
    finish(list, row, rows, act, press) {
      const start = kept ?? {
        lead: lead?.key ?? null, interviews: new Set(stood.map(({ id }) => id)), ahead: live.ahead, people: new Set(live.flags.map(({ contact }) => contact.id)),
        records: live.records, inToday: null, lines: [], noInterviews,
      };
      const isFirst = list === "today" && holding.keeps(list).size === 0;
      setAtClick({ ...start, ...(isFirst ? { inToday: now } : {}), ...(lines.some(({ id }) => id === list) ? { lines } : {}) });
      if (list === "today") setWas((all) => new Map(all).set(row.key, row.key === lead?.key ? "lead" : closedKeys.has(row.key) ? "closed" : "due"));
      const isPressed = ({ key }: Task) => key === row.key, task = tasks.find(isPressed);
      const counted = task?.kind === "apply" ? counting(task, act) : act;
      holding.finish(list, row, rows, task && plan.today.some(isPressed) ? noting(task, counted) : counted, press);
    },
  };

  /** The people who were to be contacted at the press, like what else stands above a row with a button: midnight adds none. */
  const wasThere = ({ contact }: FollowUpFlag) => !kept || kept.people.has(contact.id);
  const flags = still.flags.filter(wasThere);
  /** Null where their list stands beside the facts. */
  const peopleFact = !isWide && state.canEdit && flags.length > 0 ? { n: flags.length, first: nameOf(flags[0].contact) } : null;

  const noteOf = (task: Task) => lateNote(task, still.tasks, still.ahead, today);
  const due = plan.today.filter(({ over }) => !over), closed = plan.today.filter(({ over }) => over);
  const inPlace = hold.rows("today", [
    ...plan.interviews.map((interview) => interviewRow(interview, true)),
    ...due.map((task) => taskRow(task, acts)),
    ...(lead ? [large(taskRow(lead, acts, { lead: leadWords(lead, today), ...(lead.list === "late" ? { note: noteOf(lead) } : {}) }))] : []),
    ...closed.map((task) => taskRow(task, acts)),
    // Behind all that stood there, so that no row with an Undo moves.
    ...comers.map((interview) => interviewRow(interview, true)),
  ], ({ href }) => href.startsWith("#/interviews/"));
  const dueKeys = new Set(due.map(({ key }) => key)), closedKeys = new Set(closed.map(({ key }) => key));
  /** The large task and the deadlines that have closed stand below the sentence that nothing is due. A finished row stays on the side
   * on which it was pressed, whatever its task has become since. */
  const isBelow = ({ key }: RowData) => (hold.held.has(key) ? was.get(key) !== "due" : key === lead?.key || closedKeys.has(key));
  // A finished task counts among the large ones and keeps its size, so no other row changes its own before it leaves.
  const first = inPlace.filter((row) => dueKeys.has(row.key) || (hold.held.has(row.key) && !isBelow(row))).slice(0, LARGE);
  const todayRows = inPlace.map((row) => (dueKeys.has(row.key) && first.includes(row) ? large(row) : row));
  const finished = todayRows.filter(({ key }) => hold.held.has(key)), above = finished.filter((row) => !isBelow(row));
  /** What stands there while no task is due. The day is called done only once the last finished row has left, but for the large task: that
   * was one of another day. */
  const sentence = () => {
    if (brought.size > 0) return "A new day has begun.";
    // An interview of today can be missing, or stands behind the others.
    if (noInterviews || comers.length > 0) return asFarAsKnown(state, "No task is due today.", "applications");
    const isBack = (key: string) => plan.today.some((task) => task.key === key), isHere = (key: string) => was.get(key) !== "lead" && finished.some((row) => row.key === key);
    return [...pressed].some(([key, { day, isDone }]) => isDone && day === today && !isBack(key) && !isHere(key)) ? "Today is done." : asFarAsKnown(state, "Nothing is due today.", "applications", "interviews");
  };
  // A press moves nothing: a finished row says itself what was done, and the sentence comes in its place once it has left. With an
  // interview that came since it can only stand there while the first row is one that stands below it: that one would move without the
  // sentence, as the interview comes or at a press. The same goes for what midnight has brought.
  const hasSentence = nothingDue && above.length === 0 && (comers.length + brought.size === 0 || isBelow(todayRows[0]));
  const todayItems = rowItems({ list: "today", rows: todayRows, hold });
  if (hasSentence) {
    const place = todayRows.findIndex(isBelow);
    todayItems.splice(place < 0 ? todayRows.length : place, 0, <li key="sentence" className="d-empty">{sentence()}</li>);
  }

  const lateRows = hold.rows("late", plan.late.map((task) => taskRow(task, acts, { run: task.job.stage, when: lateWords(Number(task.days)), note: noteOf(task) })));
  const passedRows = hold.rows("passed", plan.passed.map((task) => taskRow(task, acts, { run: task.job.stage, when: capital(closedAgo(task, today)) })));
  const byDay = (task: Task) => taskRow(task, acts, { look: "day", run: dayLabel(task.day ?? "", today), when: capital(aheadWords(Number(task.days))) });
  const nextRows = hold.rows("next", plan.next.map(byDay)), laterRows = hold.rows("later", plan.later.map(byDay));
  const undatedRows = hold.rows("undated", plan.undated.map((task) => taskRow(task, acts, { run: task.job.stage })));
  /** How many are left. The names beside these numbers stay as long as the rows do. */
  const passed = plan.passed.length, later = plan.later.length;

  const people = live.flags.filter(wasThere).map((flag) => personRow(flag, companies, settings, acts)).filter(isLeft);
  const peopleRows = hold.rows("people", people);
  const quietLine = ({ id, rows }: QuietLine): ForgetLine => ({ id, text: (left) => quietText(id, left), rows: rows.map((row) => quietRow({ ...row, job: beforePress(row.job) }, acts)) });
  const linesNow = [...forgetLines, ...quietFrom(still.quiet, live.quiet).map(quietLine)];
  const lines = inOldOrder(kept?.lines ?? [], linesNow).map(({ id, text, rows }) => {
    const left = rows.filter(isLeft);
    return { id, text, what: text(left.length), rows: hold.rows(id, left) };
  });

  /** The list of interviews as it was at the press, like the facts, which name the first of them: in one column both stand above rows with
   * a button. One leaves it only once it is over: by what is stored now, or by its time at the press where it was called off or has a
   * result. */
  const listed = noInterviews ? [] : !kept ? live.ahead : kept.ahead.flatMap((one) => {
    const then = still.ahead.find(same(one)), current = state.interviews[one.id];
    if (!current || !isPending(current)) return then ?? [];
    return standing(current, home, now).over ? [] : then ?? one;
  });
  /** How one of them is by now. One without a time says so on the day that it still has, else on its old one. */
  const byNow = (one: Upcoming): Listed => {
    const current = state.interviews[one.id];
    if (!current || current.outcome === "cancelled") return { ...one, instead: CALLED_OFF };
    const { day, noTimeYet } = standing(current, home, now);
    if (!noTimeYet || !isPending(current)) return live.ahead.find(same(one)) ?? one;
    return { ...one, ...(day ? { day, dayLabel: dayLabel(day, today) } : {}), instead: NO_TIME };
  };
  // Neither an interview nor a person shows without the job.
  // In one line of the column beside the list, also during a restore: with a second one the rows below would move, and one can have an Undo.
  const none = ahead.length > 0 && !interviewsAway ? "New interviews are not shown yet."
    : state.restoring ? stillBrings("interviews") : interviewsAway || whenNone(state, "interviews", "No interviews planned.", { others: ["applications"] });
  const nobody = !live.flags.every(wasThere) ? "New people are not shown yet."
    : state.restoring ? stillBrings("contacts", PEOPLE) : peopleAway || whenNone(state, "contacts", "No one to contact.", { called: PEOPLE, others: ["applications"] });
  const interviews = <Interviews all={listed} byNow={byNow} compact={isWide || isNarrow} empty={none} hold={hold} />;
  const peopleAndLines = (
    <>
      {state.canEdit ? (
        <Section title="People to contact" jump="people" count={people.length > 0 ? `${people.length}` : undefined} aside={people.length > 1 ? "By last contact" : undefined}>
          <Rows list="people" rows={peopleRows} hold={hold} shown={shown} empty={nobody} />
        </Section>
      ) : null}
      {lines.length > 0 ? (
        <Section title="Easy to forget">
          {lines.map(({ id, what, rows }) => (rows.length > 0
            ? <Fold key={id} list={id} rows={rows} hold={hold} shown={shown} who={companiesIn(rows)} what={what} />
            : <li key={id} className="d-fold"><span className="d-fold-what">{what}</span></li>))}
        </Section>
      ) : null}
    </>
  );

  return (
    <div ref={page} onClickCapture={onlyAimed}>
      <div className="d-page" {...keptFocus}>
        <div className="d-list">
          <section aria-label="Due today"><ul className="d-rows" role="list">{todayItems}</ul></section>
          <Facts list={dayFacts} people={peopleFact} />
          <StartLines lines={startLines} />
          {lateRows.length + passedRows.length > 0 ? (
            <Section title="Late" isLate count={plan.late.length > 0 ? `${plan.late.length}${lead?.list === "late" ? " more" : ""}` : undefined} aside={plan.late.length > 1 ? "Furthest stage first" : undefined}>
              <Rows list="late" rows={lateRows} hold={hold} shown={shown} limit={isPhone ? LATE_ON_PHONE : undefined} empty={asFarAsKnown(state, `Nothing ${lead?.list === "late" ? "else " : ""}is late.`, "applications")} />
              <Fold list="passed" rows={passedRows} hold={hold} shown={shown} who={companiesIn(passedRows)} what={`${passed}${plan.alsoPassed ? " more" : ""} ${passed === 1 ? "deadline" : "deadlines"} passed, not applied`} />
            </Section>
          ) : null}
          {isWide ? null : interviews}
          <Section title="Due next" aside="Next 7 days">
            <Rows list="next" rows={nextRows} hold={hold} shown={shown} empty={asFarAsKnown(state, `Nothing ${lead?.list === "next" ? "else " : ""}is due in the next 7 days.`, "applications")} />
            <Fold list="later" rows={laterRows} hold={hold} shown={shown} who={companiesIn(laterRows)} what={`${later} after that${later > 0 ? `, from ${dayLabel(plan.later[0].day ?? "", today)}` : ""}`} />
            <Fold list="undated" rows={undatedRows} hold={hold} shown={shown} who={stagesOf(undatedRows, isLeft)} what={`${plan.undated.length} with no date`} />
          </Section>
          {isWide ? null : peopleAndLines}
        </div>
        {isWide ? <aside className="d-side" aria-label={state.canEdit ? "Interviews and people" : "Interviews"}>{interviews}{peopleAndLines}</aside> : null}
        <p className="sr" role="status">{hold.message}</p>
      </div>
      <div className="d-foot"><StageSection /></div>
    </div>
  );
}
