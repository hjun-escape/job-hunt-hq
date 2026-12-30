import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { flushSync } from "react-dom";
import { entryNow } from "../../app/router";
import { useAtEntry } from "../../app/wayBack";
import { saveFile } from "../../capabilities/downloads";
import { todayIso } from "../../domain/dates";
import { beforeEnd, boardOf, flowOf, type FlowBand, type FlowStart } from "../../domain/flow";
import { FLOW, layoutFlow, shapeOf, type FlowLayout, type PlacedBox } from "../../domain/flowLayout";
import { companyLabel, isOnItsWay } from "../../domain/notLoaded";
import { byCompany, byStage, jobOf, progressOf, stageRules, type Job, type StageRules } from "../../domain/stage";
import type { Application, Company, Settings } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { useCapability } from "../../store/useCapability";
import { onePress } from "../../ui/ownClicks";
import type { Column } from "../../ui/sortRows";
import { Table } from "../../ui/Table";
import { useToast } from "../../ui/Toast";
import { flowPicture, lookOf } from "./flowPicture";
import { loadTitlesHidden, saveTitlesHidden } from "./titlePrefs";

/** From one column to the next in the drawing, which is stretched to the room that it has. */
const STEP = 100;
/** So many jobs of a box are there before anybody asks for more, and more where that would hide one that got past Applied. */
const FIRST = 10;
/** No more jobs than this never wait behind a button, which would only be in the way. */
const SPARE = 5;
/** So many jobs the card of a box names. */
const IN_CARD = 8;
/** The pointer rests so long on a box, in milliseconds, before its card opens. */
const REST = 150;
/** A pointer that moves no further than this, in pixels, still rests: a hand trembles, and a pen shows it. */
const TREMBLE = 4;
/** In pixels: between the edge of the window and a card or what a press brings into sight, between a card and its box, and the room
 * for the hand that points. */
const EDGE = 8, BESIDE = 6, HAND = 20;
/** A card beside its box is at least so wide, in pixels, or its last line would take two. */
const NARROWEST = 240;
/** The page glides as long as it was seen to move within this time, in milliseconds. Longer than a busy computer takes from one step to
 * the next. */
const STEP_MS = 200;
/** The id of the heading of the part below the flow. */
const HEADING = "flow-chosen";

/** In the order of their buttons. */
const STARTS: readonly FlowStart[] = ["all", "applied", "source"];

/** A press on a box. `showsJobs`: whether the page moves to its jobs. */
interface Press { id: string; showsJobs: boolean }

/** What went from one box to another. */
interface Line { id: string; from: PlacedBox; to: PlacedBox; count: number }

const COLUMNS: Column<Line>[] = [
  { key: "from", header: "From", render: ({ from }) => from.name },
  { key: "to", header: "To", render: ({ to }) => to.name },
  { key: "count", header: "Jobs", render: ({ count }) => count },
];

const jobsIn = ({ apps: { length } }: PlacedBox): string => `${length} ${length === 1 ? "job" : "jobs"}`;
const nameOf = (box: PlacedBox): string => `${box.name} (${jobsIn(box)})`;
const idOf = ({ from, to }: FlowBand): string => JSON.stringify([from, to]);
/** Whether all jobs of a box are at the same place now, so that no line has to say where. */
const isEnd = ({ kind }: PlacedBox): boolean => kind === "won" || kind === "lost";
/** From left to right, and from top to bottom. */
const byPlace = (a: PlacedBox, b: PlacedBox): number => a.column - b.column || a.top - b.top;
/** Moves the page and the flow just as far as it takes to see all of it. */
const bringIntoSight = (el: Element) => el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
/** How far down in the window something can reach and be seen, in pixels. The bar of a phone lies over the lower edge. */
const lowestInSight = () => window.innerHeight - (parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0) - EDGE;

/** What moves the page for the boxes of a flow. One move ends what is still to come of the one before. */
interface PageMoves {
  /** Tells the page to stay where this box is in sight. */
  stayAt(box: Element): void;
  /** Brings a box into sight that is pressed. */
  goTo(box: Element): void;
  /** Then moves the page to the jobs of that box, which has this id. */
  showJobs(id: string): void;
  /** Whether the page still glides to the jobs of this box. */
  isOnItsWayTo(id: string): boolean;
  /** Ends the last move where the page is. */
  end(): void;
}
function usePageMoves(): PageMoves {
  const [{ hear, ...moves }] = useState(() => {
    /** The frame in which something is still to come, or 0. */
    let frame = 0;
    /** Where the page glides to, and to the jobs of which box. `movedAt`: when it was seen to move last, and `left`: how far it was from there
     * then. `wasStill`: whether it stood still on the way for so long that it may be somebody else who moves it since. */
    let glide: { id: string; top: number; left: number; movedAt: number; wasStill: boolean } | undefined;
    /** Whether the page jumped or was stopped for the press, just now. */
    let isMoved = false;
    const nextFrame = (then: () => void) => { frame = requestAnimationFrame(() => { frame = 0; then(); }); };
    const topNow = () => document.scrollingElement?.scrollTop ?? 0;
    const stay = () => document.scrollingElement?.scrollTo({ top: topNow(), behavior: "auto" });
    const isRecent = (time: number) => performance.now() - time < STEP_MS;
    const leftTo = (top: number) => Math.abs(topNow() - top);
    // Somebody can stop it with a wheel or a finger, and no browser tells of that.
    const isOnItsWay = () => !!glide && isRecent(glide.movedAt) && leftTo(glide.top) >= 1;
    const forget = () => { cancelAnimationFrame(frame); frame = 0; glide = undefined; };
    const end = () => { if (isOnItsWay()) stay(); forget(); };
    /** The page may still glide after a press, and would carry this box away. In Chromium the glide runs on for a moment all the same,
     * so the box is brought into sight once more in the next frame. */
    const stayAt = (box: Element) => {
      forget();
      stay();
      nextFrame(() => bringIntoSight(box));
    };
    const goTo = (box: Element) => {
      const top = topNow(), isInMotion = frame !== 0 || isOnItsWay();
      end();
      bringIntoSight(box);
      isMoved = isInMotion || topNow() !== top;
    };
    /** Just so far up that the jobs are in sight, or as many as fit below the box. Where not even the first one does, the box goes, and as
     * many are in sight as fit below their heading. */
    const showJobs = (id: string) => {
      const page = document.scrollingElement, box = document.querySelector('.flow-box[aria-pressed="true"]');
      const heading = document.querySelector(".flow-heading"), jobs = document.querySelector(".flow-jobs");
      if (!page || !box || !heading || !jobs?.firstElementChild) return;
      const isGlide = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (isGlide && isMoved) {
        // Chromium would lose the glide. It begins one where the page was before a jump in the same frame, and one that begins just after
        // another was ended goes with that. So the page stands still for two frames first.
        isMoved = false;
        nextFrame(() => { bringIntoSight(box); nextFrame(() => showJobs(id)); });
        return;
      }
      const lowest = lowestInSight();
      const missing = (el: Element) => el.getBoundingClientRect().bottom - lowest;
      const room = (el: Element) => Math.max(0, el.getBoundingClientRect().top - EDGE);
      const by = Math.min(missing(jobs), room(missing(jobs.firstElementChild) <= room(box) ? box : heading));
      if (by <= 0) return stayAt(box);
      const top = page.scrollTop + by;
      if (isGlide) glide = { id, top, left: by, movedAt: performance.now(), wasStill: false };
      // Not by `scrollBy`, which Safari counts from a place a little further on while the page still glides after another press.
      page.scrollTo({ top, behavior: isGlide ? "smooth" : "auto" });
    };
    const isOnItsWayTo = (id: string) => glide?.id === id && !glide.wasStill && isOnItsWay();
    /** The page has moved. Where it goes away from the jobs, it is somebody else who moves it, and the glide is over. */
    const hear = () => {
      if (!glide) return;
      const left = leftTo(glide.top);
      if (left > glide.left) glide = undefined;
      else glide = { ...glide, left, movedAt: performance.now(), wasStill: glide.wasStill || !isRecent(glide.movedAt) };
    };
    return { stayAt, goTo, showJobs, isOnItsWayTo, end, hear };
  });
  useEffect(() => {
    window.addEventListener("scroll", hear); // only of the page: that of the flow, which is moved sideways, does not come up here
    return () => { window.removeEventListener("scroll", hear); moves.end(); };
  }, []);
  return moves;
}

/** A job of a box, with all that says where it stands among the others. `words`: what came before its end, see `beforeEnd`. `isPast`:
 * whether it is past Applied, or was before its end. In their order these come first. */
interface Placed extends Job { part: number; place: number; words: string; isPast: boolean; isUnnamed: boolean }
const IN_PROGRESS = 0, CLOSED = 1, WAITS = 2;
const partOf = (app: Application, rules: StageRules): number => {
  const progress = progressOf(app, rules);
  return progress === null ? CLOSED : progress === "inProgress" ? IN_PROGRESS : WAITS;
};
/** The jobs that are past Applied, the furthest stage first, then the closed ones by the stage before their end, which their line says.
 * Below them stand those that still wait at Applied, of which there are often many with nothing to tell yet, and last the ones not applied
 * to. By their companies where that is the same, and those whose company has not come in yet behind the others, as in a table. */
const furthestFirst = (a: Placed, b: Placed): number =>
  a.part - b.part || (a.part === CLOSED ? b.place - a.place : byStage(a, b)) || Number(a.isUnnamed) - Number(b.isUnnamed) || byCompany(a, b);

/** The jobs of a box, in the order of now. */
function useJobs(box: PlacedBox): Placed[] {
  const { companies, fromServer, restoring, gone } = useAppState();
  const settings = useSettings();
  return useMemo(() => {
    const rules = stageRules(settings), board = boardOf(settings)!, lists = { companies, fromServer, restoring, gone };
    const placed = (app: Application): Placed => {
      const part = partOf(app, rules), end = beforeEnd(app, board);
      return {
        ...jobOf(app, companies, rules), company: companyLabel(lists, app.companyId), isUnnamed: isOnItsWay(lists, "companies", app.companyId),
        ...end, part, isPast: part === IN_PROGRESS || (part === CLOSED && end.place > board.places.get(board.applied.id)!),
      };
    };
    return box.apps.map(placed).sort(furthestFirst);
  }, [box, companies, fromServer, restoring, gone, settings]);
}

/** The stage of a job, and what came before its end. In a box where all jobs ended the same way only the second, if there is one. */
function Beside({ box, job: { stage, words }, className }: { box: PlacedBox; job: Placed; className: string }) {
  const text = isEnd(box) ? words : `${stage} ${words}`.trim();
  return text ? <> <span className={className} dir="auto">{text}</span></> : null;
}

/** The boxes and what went between them, both in the order in which the stages stand. Null without an open stage Applied. */
function drawn(apps: Application[], settings: Settings, start: FlowStart): { layout: FlowLayout; boxes: PlacedBox[]; lines: Line[] } | null {
  const flow = flowOf(apps, settings, start);
  if (!flow) return null;
  const layout = layoutFlow(flow), boxes = [...layout.boxes].sort(byPlace), boxOf = new Map(boxes.map((box) => [box.id, box]));
  const lines = layout.bands.map((band): Line => ({ id: idOf(band), from: boxOf.get(band.from)!, to: boxOf.get(band.to)!, count: band.count }));
  return { layout, boxes, lines: lines.sort((a, b) => byPlace(a.from, b.from) || byPlace(a.to, b.to)) };
}

/** Saves a flow as a picture, and says how that went. Null where this view of the page can save nothing. */
function usePicture(): { save: (layout: FlowLayout) => Promise<void>; isOnItsWay: boolean } | null {
  const downloads = useCapability(useApp().caps.downloads);
  const { homeTz } = useSettings();
  const toast = useToast();
  const [isOnItsWay, setOnItsWay] = useState(false);
  /** The same, but known at once, also to a second press before the page has shown the first. */
  const running = useRef(false);
  if (!downloads) return null;
  const save = async (layout: FlowLayout) => {
    if (running.current) return;
    running.current = true;
    const filename = `job-flow-${todayIso(homeTz)}.png`;
    setOnItsWay(true);
    try {
      if (await saveFile(downloads, filename, await flowPicture(layout, lookOf(document.body)))) toast.show(`Saved ${filename}.`, "success");
    } catch (e) {
      toast.show(e instanceof Error ? e.message : "Could not save the file.", "error");
    } finally {
      running.current = false;
      setOnItsWay(false);
    }
  };
  return { save, isOnItsWay };
}

interface Props {
  /** The jobs that the filters of the page leave, the closed ones among them. */
  apps: Application[];
  /** Stands there when these are none. */
  emptyText: string;
  /** Why these can be too few, as long as not all have arrived. Empty once they have. */
  late: string;
  /** The job that is open over the page. */
  openedId?: string;
  /** The address of a job, from which closing it leads back here. */
  hrefOf: (id: string) => string;
}

/** The jobs as a flow from stage to stage, and below it which those of one box are, where they came from and where they went on to. */
export function FlowView({ apps, emptyText, late, openedId, hrefOf }: Props) {
  const settings = useSettings();
  const picture = usePicture();
  const [start, setStart] = useAtEntry<FlowStart>("flow start", "all");
  // Each press stores a new one, also on the same box.
  const [pressed, setPressed] = useAtEntry<Press | undefined>("flow box", undefined);
  // As the page showed it last, and with which start: it is still to be said when no job is there any more, or not even the stage.
  const [last, setLast] = useAtEntry<{ name: string; start: FlowStart }>("flow box last", { name: "", start });
  const [isTableOpen, setTableOpen] = useAtEntry("flow table open", false);
  /** For somebody who shows the flow to others: the list and the card then name the companies only. */
  const [isUntitled, setUntitled] = useState(loadTitlesHidden);
  const moves = usePageMoves();
  /** The press that was made just now. One that Back finds again moves nothing: the page goes to where the person was. */
  const isNew = useRef<Press>(undefined);
  const flow = useMemo(() => drawn(apps, settings, start), [apps, settings, start]);
  useEffect(() => {
    if (pressed?.showsJobs && pressed === isNew.current) moves.showJobs(pressed.id);
    isNew.current = undefined;
  }, [pressed]);
  const found = flow?.boxes.find(({ id }) => id === pressed?.id), missingId = found ? undefined : pressed?.id;
  // Then it is either there still with the start that it was seen with last, or the filters took all its jobs away. That another start
  // has it says nothing: "Recruiter reached out" has fewer jobs with every job than with how it started.
  const isByStart = useMemo(
    () => missingId !== undefined && !!flowOf(apps, settings, last.start)?.boxes.some(({ id }) => id === missingId),
    [apps, settings, missingId, last.start],
  );

  const { applied } = stageRules(settings);
  if (apps.length === 0) return <div className="empty">{emptyText}</div>;
  if (!flow || !applied) return <div className="empty">The flow starts from the stage Applied, and your open stages have none.</div>;

  const { layout, boxes, lines } = flow;
  // The box where the flow starts, so no job is missing below it: with every job Added, where also those are to which a recruiter wrote
  // first. Of the channels it is the largest, the last one from the top.
  const chosen: PlacedBox | undefined = found ?? (start === "source" ? boxes.filter(({ kind }) => kind === "source").at(-1) : boxes[0]);
  if (found && (found.name !== last.name || start !== last.start)) setLast({ name: found.name, start });
  // A name can go over to another stage of that label once its own has no job any more, and then it would say something wrong of that.
  const gone = boxes.some(({ name }) => name === last.name) ? "The stage you chose has no jobs here now." : isByStart ? `${last.name} has no box with this start.` : `${last.name}: no jobs here now`;
  const startNames: Record<FlowStart, string> = { all: "Every job", applied: applied.label, source: "How it started" };
  return (
    <div onClickCapture={onePress}>
      <div className="row flow-start">
        <div className="row" role="group" aria-label="Start with">
          <span className="field-label" aria-hidden="true">Start with</span>
          {STARTS.map((id) => (
            <button key={id} type="button" className={start === id ? "btn primary" : "btn"} aria-pressed={start === id} onClick={() => setStart(id)}>{startNames[id]}</button>
          ))}
        </div>
        {/* It keeps the focus: a browser takes it from a `disabled` button. A picture of too few jobs would not say so once it is saved. */}
        {picture && chosen ? <button type="button" className="btn" aria-disabled={picture.isOnItsWay || !!late || undefined} title={late || undefined} onClick={() => { if (!late) void picture.save(layout); }}>Save as picture</button> : null}
      </div>
      {chosen ? (
        <>
          <Drawing layout={layout} boxes={boxes} chosenId={chosen.id} isUntitled={isUntitled} moves={moves} onPress={(press) => { isNew.current = press; setPressed(press); }} />
          {/* Below the flow, which so stays where it is when the last ones arrive. */}
          {late ? <p className="muted flow-late">{late}</p> : null}
          <p role="status" className={missingId === undefined ? "sr" : "muted"}>
            {found ? `${found.name}: ${jobsIn(found)}` : missingId === undefined ? "" : gone}
          </p>
          <Chosen
            key={chosen.id} box={chosen} press={pressed} boxes={boxes} lines={lines} openedId={openedId} hrefOf={hrefOf}
            isUntitled={isUntitled} onUntitled={(is) => { setUntitled(is); saveTitlesHidden(is); }}
          />
          <details className="flow-table" open={isTableOpen} onToggle={(e) => setTableOpen(e.currentTarget.open)}>
            <summary>As a table</summary>
            <Table rows={lines} columns={COLUMNS} />
          </details>
        </>
      ) : <div className="empty">None of these jobs was applied to.{late ? ` ${late}` : ""}</div>}
    </div>
  );
}

/** A box on which the pointer rested. `y`: how far down in the window it was then. */
interface Pointed { id: string; el: Element; y: number }

/** The card of the box under the pointer, and what the boxes have to tell for it. Only a mouse and a pen open one: a finger and the
 * keyboard have the press. */
function useCard(boxes: PlacedBox[], isUntitled: boolean) {
  const [open, setOpen] = useState<Pointed>();
  /** Where it is, on the whole page. `hasMoved`: whether it moved itself. Safari also tells of a page that moved under it. */
  const pointer = useRef({ x: Infinity, y: Infinity, hasMoved: false });
  /** Where the pointer rests on a box while the timer runs. */
  const rest = useRef<{ x: number; y: number; timer: number }>(undefined);
  /** After a press or Escape no card opens until the pointer comes to a box anew. */
  const isDismissed = useRef(false);
  /** Where the pointer was when it pressed, until it is away from there: the page moves after a press, and brings other boxes under it. */
  const pressedAt = useRef<{ x: number; y: number }>(undefined);
  /** When the pointer left a box with its card open: the next box has its own at once, also over the gap between two. */
  const leftAt = useRef(-Infinity);

  const close = () => {
    window.clearTimeout(rest.current?.timer);
    rest.current = undefined;
    setOpen(undefined);
  };
  const dismiss = () => { isDismissed.current = true; close(); };
  useEffect(() => {
    const unmounted = new AbortController();
    const hear = <Type extends keyof WindowEventMap>(type: Type, then: (e: WindowEventMap[Type]) => void, capture = true) =>
      window.addEventListener(type, then, { capture, signal: unmounted.signal });
    hear("pointermove", ({ clientX: x, clientY: y }) => {
      const { current: last } = pointer, hasMoved = Math.hypot(x - last.x, y - last.y) >= 1;
      pointer.current = hasMoved ? { x, y, hasMoved } : { ...last, hasMoved };
      if (pressedAt.current && Math.hypot(x - pressedAt.current.x, y - pressedAt.current.y) > TREMBLE) pressedAt.current = undefined;
    });
    hear("keydown", ({ key }) => { if (key === "Escape") dismiss(); });
    // Of the page and of the flow. Safari also tells of a name in the card that is cut off, where it is written from right to left.
    hear("scroll", ({ target }) => { if (!(target instanceof Element && target.closest(".flow-card"))) close(); });
    hear("resize", close);
    hear("blur", close, false); // of the window, and not of a field in it
    return () => { unmounted.abort(); window.clearTimeout(rest.current?.timer); };
  }, []);

  const box = boxes.find(({ id }) => id === open?.id);
  if (open && !box) setOpen(undefined); // or it would come back with its box
  return {
    card: open && box ? <Card box={box} at={open} isUntitled={isUntitled} /> : null,
    onPress: () => { pressedAt.current = pointer.current; dismiss(); },
    onPointerEnter: () => { isDismissed.current = false; },
    onPointerMove: (id: string, { currentTarget: el, pointerType, buttons }: ReactPointerEvent) => {
      const { x, y, hasMoved } = pointer.current;
      if ((pointerType !== "mouse" && pointerType !== "pen") || buttons || !hasMoved || isDismissed.current || pressedAt.current || open?.id === id) return;
      if (rest.current && Math.hypot(x - rest.current.x, y - rest.current.y) <= TREMBLE) return;
      window.clearTimeout(rest.current?.timer);
      const show = () => { rest.current = undefined; setOpen({ id, el, y: pointer.current.y }); };
      if (Date.now() - leftAt.current < REST) show();
      else rest.current = { x, y, timer: window.setTimeout(show, REST) };
    },
    onPointerLeave: () => {
      if (open) leftAt.current = document.querySelector(".flow-card") ? Date.now() : -Infinity; // there may have been no room for it
      close();
    },
  };
}

/** The bands as shapes that stretch with the page, and over them the boxes as buttons, whose words nothing stretches. */
function Drawing({ layout: { columns, height, bands }, boxes, chosenId, isUntitled, moves, onPress }: { layout: FlowLayout; boxes: PlacedBox[]; chosenId: string; isUntitled: boolean; moves: PageMoves; onPress: (press: Press) => void }) {
  const steps = columns - 1, colorOf = new Map(boxes.map(({ id, color }) => [id, color]));
  // The box that moves nothing when the focus comes to it next. One that is being pressed has to stay under the finger, or the press
  // ends on something else and chooses nothing. And one that kept the focus while the window lost it is told of the focus again when
  // somebody comes back from another window, and by then the page may have been scrolled to its jobs.
  const still = useRef<Element | null>(null);
  // Nor does any box as the page comes to another entry of the history, by Back or as a job closes: whatever had the focus there gets it
  // again, and the page has a place of its own.
  const isOtherEntry = useRef(false), entry = entryNow();
  useLayoutEffect(() => { isOtherEntry.current = true; }, [entry]); // before a job that closes gives the focus back
  useEffect(() => { queueMicrotask(() => { isOtherEntry.current = false; }); }, [entry]); // after the page has given it, which it does last
  const { card, onPress: dismiss, onPointerEnter, onPointerMove, onPointerLeave } = useCard(boxes, isUntitled);
  const press = (id: string, el: Element) => {
    if (moves.isOnItsWayTo(id)) return;
    dismiss();
    // With the keyboard somebody can press the chosen box once more after its jobs have pushed it out above the window. There is
    // nothing more to show then.
    const showsJobs = id !== chosenId || el.getBoundingClientRect().bottom >= 0;
    if (showsJobs) moves.goTo(el);
    else moves.end();
    onPress({ id, showsJobs });
  };
  return (
    <div className="flow" role="group" aria-label="Stages">
      <div className="flow-area" style={{ height, minWidth: steps * FLOW.column }}>
        <svg viewBox={`0 0 ${steps * STEP} ${height}`} preserveAspectRatio="none" aria-hidden="true">
          {bands.map((band) => (
            <path key={idOf(band)} d={shapeOf(band, STEP)}
              className={`flow-${colorOf.get(band.to)}${band.from === chosenId || band.to === chosenId ? " on" : ""}`} />
          ))}
        </svg>
        {boxes.map((box) => (
          <button key={box.id} id={`flow-box-${box.id}`} type="button" className={`flow-box flow-${box.color}`} aria-pressed={box.id === chosenId} aria-label={nameOf(box)}
            style={{
              left: `${(box.column / steps) * 100}%`, top: box.top, minHeight: Math.max(FLOW.row, box.height), // more, where its name takes two lines
              width: box.column < steps ? `calc(${100 / steps}% - 4px)` : undefined, // up to the next column
            }}
            onPointerEnter={onPointerEnter} onPointerMove={(e) => onPointerMove(box.id, e)} onPointerLeave={onPointerLeave}
            onMouseDown={(e) => {
              dismiss();
              still.current = e.currentTarget;
              window.addEventListener("mouseup", () => { still.current = null; }, { once: true }); // also beside the box
            }}
            onBlur={(e) => { if (document.activeElement === e.currentTarget) still.current = e.currentTarget; }}
            onFocus={(e) => {
              if (still.current !== e.currentTarget && !isOtherEntry.current) { moves.stayAt(e.currentTarget); bringIntoSight(e.currentTarget); }
              still.current = null;
            }}
            onClick={(e) => press(box.id, e.currentTarget)}>
            <span className="flow-bar" style={{ height: box.height }} />
            <span className="flow-words"><span className="flow-name" dir="auto">{box.label}</span><b>{box.apps.length}</b></span>
          </button>
        ))}
      </div>
      {card}
    </div>
  );
}

/** Where the card of a box stands, and how many of its jobs it names there. It never lies on the words of the box or on the pointer: it is
 * below both, or above the box. Where the window is too low for one job there, it is beside the box, on the side with more room. No jobs
 * where there is no room for it at all. It is measured with all jobs that a card can name, in its own width and in the one beside the box. */
function placeOf(card: HTMLElement, { el, y }: Pointed, count: number): { rows: number; style: CSSProperties } {
  const width = card.offsetWidth, lines = card.querySelectorAll("li"), all = lines.length;
  let height = card.offsetHeight;
  // The line that says how many more there are is as high as that of a job.
  const linesOf = (rows: number) => rows + (rows < count ? 1 : 0);
  const heightOf = (rows: number) => height - (linesOf(all) - linesOf(rows)) * lines[0].offsetHeight;
  const rowsIn = (room: number) => { let n = all; while (n > 0 && heightOf(n) > room) n -= 1; return n; };

  const own = el.getBoundingClientRect(), words = el.querySelector(".flow-words")!.getBoundingClientRect();
  const lowest = lowestInSight(), right = document.documentElement.clientWidth - EDGE;
  const top = Math.max(words.bottom + BESIDE, y + HAND), bottom = own.top - BESIDE;
  const below = lowest - top, above = bottom - EDGE, isBelow = height <= below || below >= above;
  const rows = rowsIn(isBelow ? below : above);
  if (rows > 0) return { rows, style: { left: Math.max(EDGE, Math.min(own.left + 14, right - width)), ...(isBelow ? { top } : { bottom: window.innerHeight - bottom }) } };

  const before = own.left - BESIDE - EDGE, after = right - own.right - BESIDE, isAfter = after >= before;
  const wide = Math.min(width, isAfter ? after : before);
  if (wide < NARROWEST) return { rows: 0, style: {} };
  card.style.width = `${wide}px`; // where the name can take one line more
  height = card.offsetHeight;
  card.style.width = "";
  const rowsBeside = rowsIn(lowest - EDGE);
  return { rows: rowsBeside, style: {
    width: wide, left: isAfter ? own.right + BESIDE : own.left - BESIDE - wide, top: Math.max(EDGE, Math.min(y, lowest - heightOf(rowsBeside))),
  } };
}

/** The jobs of the box under the pointer. A press shows the same and more below the flow, so a screen reader hears nothing of it. */
function Card({ box, at, isUntitled }: { box: PlacedBox; at: Pointed; isUntitled: boolean }) {
  const card = useRef<HTMLDivElement>(null);
  const jobs = useJobs(box);
  // It is measured with all that it can name, and nobody sees it before it has its place.
  const [place, setPlace] = useState<{ of: Placed[]; rows: number; style: CSSProperties }>();
  const { rows, style } = place?.of === jobs ? place : { rows: IN_CARD, style: { visibility: "hidden" } as const };
  const named = jobs.slice(0, rows), more = jobs.length - named.length;
  useLayoutEffect(() => { setPlace({ of: jobs, ...placeOf(card.current!, at, jobs.length) }); }, [jobs, at]);
  if (rows === 0) return null;
  return (
    <div ref={card} className="flow-card" aria-hidden="true" style={style}>
      <p><b dir="auto">{box.name}</b> <span className="muted">{jobsIn(box)}</span></p>
      <ul>
        {named.map((job) => (
          <li key={job.id}><span dir="auto"><b>{job.company}</b>{isUntitled ? null : <> {job.role}</>}</span><Beside box={box} job={job} className="flow-now muted" /></li>
        ))}
      </ul>
      {more > 0 ? <p className="muted">and {more} more. Click for the list.</p> : null}
    </div>
  );
}

/** What the chosen box holds. It is made anew for each box, so that each begins with its first jobs. */
function Chosen({ box, press, boxes, lines, openedId, hrefOf, isUntitled, onUntitled }: {
  box: PlacedBox; press: Press | undefined; boxes: PlacedBox[]; lines: Line[]; isUntitled: boolean; onUntitled: (is: boolean) => void;
} & Pick<Props, "openedId" | "hrefOf">) {
  const now = useJobs(box);
  // The jobs as the last press found them, and those that came in since as they were then. They say who stands where, so that a job
  // which is rejected from the list stays in its place and the page does not jump.
  const [held, setHeld] = useState({ press, found: now });
  const { jobs, first, risen } = useMemo(() => {
    const byId = new Map(now.map((job) => [job.id, job])), there = held.found.filter(({ id }) => byId.has(id));
    return {
      jobs: there.map(({ id }) => byId.get(id)!),
      first: Math.max(FIRST, there.map(({ isPast }) => isPast).lastIndexOf(true) + 1),
      risen: new Set(there.filter(({ id, isPast }) => !isPast && byId.get(id)!.isPast).map(({ id }) => id)), // those that got past Applied since
    };
  }, [held, now]);

  /** The box whose jobs all stand there. Back finds it again. Another box begins with its first jobs, also when it is this one's turn again. */
  const [wholeId, setWholeId] = useAtEntry("flow box shown whole", "");
  if (wholeId && wholeId !== box.id) setWholeId("");
  const isWhole = wholeId === box.id, setWhole = () => setWholeId(box.id);
  // The job that was opened last since the press. By its address it can be one behind the first ones, and one that comes in can push it
  // there. Its row stays in the list all the same, or the focus would have nothing to go back to.
  const [lastId, setLastId] = useState(openedId);
  if (held.press !== press || (openedId !== undefined && openedId !== lastId)) setLastId(openedId);
  const list = useRef<HTMLUListElement>(null);
  const isCut = !isWhole && jobs.length > first + SPARE, more = isCut ? jobs.length - first : 0;
  if (isCut && jobs.findIndex(({ id }) => id === lastId) >= first) setWhole();
  // One that got past Applied while it is on the page keeps its place there, whatever comes in above it. One behind the button comes in
  // anew, as nobody sees it leave its old place.
  const hidden = new Set(jobs.slice(jobs.length - more).map(({ id }) => id));
  const found = held.press !== press ? [] : held.found.filter(({ id }) => !(risen.has(id) && hidden.has(id))).map((job) => (risen.has(job.id) ? { ...job, isPast: true } : job));
  const known = new Set(found.map(({ id }) => id)), added = now.filter(({ id }) => !known.has(id));
  if (held.press !== press || added.length > 0 || risen.size > 0) setHeld({ press, found: [...found, ...added].sort(furthestFirst) });
  /** The button is gone then, so the focus goes to the first job that it brought. */
  const showAll = () => {
    flushSync(setWhole);
    list.current?.querySelectorAll("a")[first]?.focus();
  };

  const mostFirst = (a: Line, b: Line) => b.count - a.count;
  const side = (end: "from" | "to", other: "from" | "to"): Count[] =>
    lines.filter((line) => line[end].id === box.id).sort(mostFirst).map(({ id, [other]: { name, color }, count }) => ({ id, name, color, count }));
  // Only at a later stage can some have gone on while others are still there. Every other box holds all of its jobs or none.
  const here: Count[] = box.kind === "stage" && box.here > 0 ? [{ id: "here", name: "Still here", color: box.color, count: box.here }] : [];
  const ofStage = box.stage === undefined ? [] : boxes.filter(({ stage }) => stage === box.stage);
  return (
    <section className="flow-panel" aria-labelledby={HEADING}>
      <div>
        <div className="row flow-heading">
          <h2 id={HEADING}>{nameOf(box)}</h2>
          {/* By its id the focus finds it again below another box. */}
          <button id="flow-titles" type="button" className="btn ghost flow-titles" onClick={() => onUntitled(!isUntitled)}>{isUntitled ? "Show job titles" : "Hide job titles"}</button>
        </div>
        {/* No job is in two boxes of one stage. */}
        {ofStage.length > 1 ? <p className="muted">{ofStage.reduce((sum, { apps }) => sum + apps.length, 0)} jobs were at {box.stageName} in all.</p> : null}
        <ul ref={list} className={isUntitled ? "flow-jobs untitled" : "flow-jobs"} role="list" aria-label="Jobs">
          {jobs.slice(0, jobs.length - more).map((job) => (
            <li key={job.id} className={job.id === openedId ? "selected" : undefined}>
              <a href={hrefOf(job.id)}><strong>{job.company}</strong>{isUntitled ? null : <> {job.role}</>}</a><Beside box={box} job={job} className="muted" />
            </li>
          ))}
        </ul>
        {more > 0 ? <button type="button" className="btn" onClick={showAll}>Show {more} more</button> : null}
      </div>
      <div className="flow-sides">
        <Side title="Came from" counts={side("to", "from")} />
        <Side title="Went on to" counts={[...side("from", "to"), ...here]} />
      </div>
    </section>
  );
}

interface Count extends Pick<PlacedBox, "id" | "name" | "color"> { count: number }

/** Where the jobs of a box came from, or where they went on to. Nothing where no line is there to say it. */
function Side({ title, counts }: { title: string; counts: Count[] }) {
  if (counts.length === 0) return null;
  return (
    <div>
      <h3>{title}</h3>
      <ul role="list">
        {counts.map(({ id, name, color, count }) => <li key={id}><span className={`flow-key flow-${color}`} /><span>{name}</span> <b>{count}</b></li>)}
      </ul>
    </div>
  );
}
