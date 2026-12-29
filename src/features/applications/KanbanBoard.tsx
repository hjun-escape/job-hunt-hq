import { useContext, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { daysToDeadline, formatForHome, rawDate, urgency } from "../../domain/dates";
import { nowIso } from "../../domain/ids";
import { kanbanColumns } from "../../domain/kanban";
import { appLabel, companyLabel } from "../../domain/notLoaded";
import { textOf, titleOf } from "../../domain/stage";
import type { Application, ColorToken } from "../../domain/types";
import { useApp, useAppState, useSettings } from "../../store/context";
import { Chip } from "../../ui/Chip";
import { offeredOptions } from "../../ui/fields";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { countAt, naming, pastChoices, useChoices, useDropDown } from "../../ui/useChosen";
import { useSaver } from "../../ui/useSaver";
import { DraftPlace, UnsentContext } from "../../ui/useUnsent";

const URGENCY_COLOR: Record<ReturnType<typeof urgency>, ColorToken> = { overdue: "red", urgent: "red", soon: "amber", later: "gray" };

/** The path of a job's own page, which is the place of its drawer too. A choice on its card counts there, and so for the job. */
const pageOf = (appId: string) => `/applications/${appId}`;

interface Props {
  apps: Application[];
  /** Whether there is no job here and more can still come. The columns are not called empty then. */
  notKnown: boolean;
  includeClosed: boolean;
  selectedId?: string;
  onOpen: (id: string) => void;
}

interface MoveMenuProps {
  name: string;
  /** The stage that is stored. The card can stand at another one, while a move is on its way. */
  stored: string;
  move: (statusId: string) => Promise<boolean>;
  hold: (waits: boolean) => void;
  moved: Parameters<typeof useDropDown>[3];
}
/** A component of its own, so that each card keeps the choice that waits in its drop-down. */
function MoveMenu({ name, stored, move, hold, moved }: MoveMenuProps) {
  const { repo } = useApp();
  const { statuses } = useSettings().pickLists;
  const menu = useDropDown(stored, move, hold, moved);
  return (
    <select className="kanban-move" aria-label={name} disabled={repo.readOnly} {...menu}
      onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); menu.onKeyDown(e); }}>
      {offeredOptions(statuses, stored, undefined, menu.value)}
    </select>
  );
}

export function KanbanBoard({ apps, notKnown, includeClosed, selectedId, onOpen }: Props) {
  const { repo, store } = useApp();
  const state = useAppState();
  const settings = useSettings();
  const { status, run } = useSaver();
  const { choosing } = useContext(UnsentContext);
  const [over, setOver] = useState<string | null>(null);
  // A move also makes a job the one that was changed last. Without that, its card would stand further down until it is saved.
  const moves = useChoices<Partial<Pick<Application, "statusId" | "updatedAt">>>();
  const asMoved = (a: Application): Application => ({ ...a, ...moves.shown(a.id, {}) });
  /** The card in whose drop-down a choice made by keys waits. Its stage and its time are held until that ends, also when news of them
   * come in, so that it does not go from under the person's hands. News of the job's ratings can still move it within its column. */
  const [held, setHeld] = useState<Application | null>(null);
  const asShown = (a: Application): Application => (a.id === held?.id ? { ...a, statusId: held.statusId, updatedAt: held.updatedAt } : asMoved(a));
  const columns = kanbanColumns(apps.map(asShown), settings, includeClosed);
  const cardOf = (appId: string) => document.getElementById(`kanban-card-${appId}`);
  /** Whether somebody is at this card, and at nothing else. */
  const isAt = (appId: string) => {
    const at = document.activeElement;
    return !at || at === document.body || !!cardOf(appId)?.contains(at);
  };
  /** The job whose card is about to change its column. It is another element there, so the focus has to go with it. `inMenu`: to its
   * drop-down. One that is held stays where it is. */
  const changing = useRef<{ appId: string; inMenu?: boolean } | null>(null);
  useLayoutEffect(() => {
    const card = changing.current && changing.current.appId !== held?.id ? cardOf(changing.current.appId) : null;
    (changing.current?.inMenu ? card?.querySelector("select") : card)?.focus();
    changing.current = null;
  });
  /** The held card goes where it belongs by now. Someone who is still in its drop-down stays there: they may go on, and an Enter that
   * comes late would open the job from the card. They can also have left it, with Tab or a press elsewhere. */
  const letGo = (appId: string) => {
    setHeld(null);
    changing.current = isAt(appId) ? { appId, inMenu: document.activeElement instanceof HTMLSelectElement } : null;
  };
  /** The save of the last move of each job. Only when that fails does the card go back. */
  const lastMove = useRef(new Map<string, Promise<boolean>>());
  /** The moves of each job so far, which its card forgets in another column. */
  const pasts = useRef(new Map<string, ReturnType<typeof pastChoices>>());
  const pastOf = (appId: string) => {
    const past = pasts.current.get(appId) ?? pastChoices(store);
    pasts.current.set(appId, past);
    return past;
  };
  const storedStage = (appId: string) => rawDate(state.applications[appId]?.statusId);
  const move = (appId: string, statusId: string): Promise<boolean> => {
    const { title, companyId } = state.applications[appId], name = [title, state.companies[companyId]?.name].map(textOf).filter(Boolean).join(", ") || "This job";
    const saved = naming(`${name} was not moved.`, () => run(() => repo.changeStatus(appId, statusId)));
    lastMove.current.set(appId, saved);
    // This hears of a refusal before `moves` does, which then takes the card back. Someone who has gone on to something else stays there.
    void saved.then((ok) => {
      const goesBack = !ok && lastMove.current.get(appId) === saved && store.getState().applications[appId]?.statusId !== statusId;
      if (goesBack && isAt(appId)) changing.current = { appId };
    });
    moves.choose(appId, { statusId, updatedAt: nowIso() }, saved);
    // After a choice made by keys, `letGo` has said where the focus goes.
    if (held?.id !== appId) changing.current = { appId };
    return saved;
  };
  // Later occurrences of a status label (two statuses sharing a display name) get a
  // disambiguated region name so screen readers and tests can tell the columns apart.
  const labelCounts = new Map<string, number>();
  for (const { status: s } of columns) labelCounts.set(s.label, (labelCounts.get(s.label) ?? 0) + 1);
  const seenLabels = new Set<string>();
  const regionName = (s: { id: string; label: string }) => {
    const isRepeat = (labelCounts.get(s.label) ?? 0) > 1 && seenLabels.has(s.label);
    seenLabels.add(s.label);
    return isRepeat ? `${s.label} (${s.id})` : s.label;
  };
  const onDrop = (e: DragEvent<HTMLElement>, statusId: string) => {
    if (repo.readOnly) return;
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/plain");
    if (!id || !state.applications[id] || asMoved(state.applications[id]).statusId === statusId) return;
    pastOf(id).see(storedStage(id));
    const saved = move(id, statusId);
    pastOf(id).follow(statusId, saved);
    countAt(choosing, pageOf(id), saved);
  };
  return (
    <div>
      <div className="row" style={{ justifyContent: "flex-end" }}><SaveIndicator status={status} /></div>
      <div className="kanban">
        {columns.map(({ status: s, apps: cards, gone }) => (
          <section key={s.id} className={over === s.id ? "kanban-col over" : "kanban-col"} aria-label={regionName(s)}
            onDragOver={(e) => { if (repo.readOnly || gone) return; e.preventDefault(); if (over !== s.id) setOver(s.id); }} onDragLeave={() => setOver(null)} onDrop={(e) => { if (!gone) onDrop(e, s.id); }}>
            <h3 className="kanban-head">{s.label} {notKnown ? null : <span className="muted">{cards.length}</span>}</h3>
            {cards.map((a) => {
              const deadline = a.deadline ? formatForHome(a.deadline, settings.homeTz) : null;
              return (
                <article key={a.id} id={`kanban-card-${a.id}`} className={selectedId === a.id ? "kanban-card selected" : "kanban-card"} draggable={!repo.readOnly} tabIndex={0}
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", a.id); e.dataTransfer.effectAllowed = "move"; }}
                  onClick={() => onOpen(a.id)} onKeyDown={(e) => { if (e.key === "Enter") onOpen(a.id); }}>
                  <div><strong>{companyLabel(state, a.companyId)}</strong></div>
                  <div>{titleOf(a)}</div>
                  <div className="row" style={{ marginTop: 4 }}>
                    {a.tier ? <Chip color="blue">{a.tier}</Chip> : null}
                    {a.deadline && deadline?.home ? <Chip color={URGENCY_COLOR[urgency(daysToDeadline(a.deadline, settings.homeTz))]} title={deadline.source ?? undefined}>{deadline.home}</Chip> : null}
                  </div>
                  <DraftPlace value={pageOf(a.id)}>
                    <MoveMenu name={`Move ${appLabel(state, a)} to`} stored={storedStage(a.id)} move={(statusId) => move(a.id, statusId)}
                      hold={(waits) => (waits ? setHeld(a) : letGo(a.id))} moved={{ shown: rawDate(a.statusId), past: pastOf(a.id) }} />
                  </DraftPlace>
                </article>
              );
            })}
            {cards.length === 0 && !repo.readOnly && !notKnown ? <p className="muted kanban-empty">Drop here</p> : null}
          </section>
        ))}
      </div>
    </div>
  );
}
