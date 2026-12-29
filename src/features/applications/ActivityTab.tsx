import { DateTime } from "luxon";
import { atWords, rawDate } from "../../domain/dates";
import { isRow } from "../../domain/profile";
import { logOf } from "../../domain/status";
import type { ActivityEntry, Application } from "../../domain/types";
import { useApp, useSettings } from "../../store/context";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsentHere } from "../../ui/useUnsent";

export function ActivityTab({ app }: { app: Application }) {
  const { repo } = useApp();
  const settings = useSettings();
  const { run, status } = useSaver();
  const [note, setNote, sendNote] = useUnsentHere("note", "");
  const label = (id?: string) => settings.pickLists.statuses.find((s) => s.id === id)?.label ?? rawDate(id);
  const add = () => {
    if (note.trim() && !repo.readOnly) sendNote((text) => run(() => repo.logActivity(app.id, { type: "note", text: text.trim() })));
  };
  const now = DateTime.utc();
  // The newest first. Imports write into the log too: an entry can be missing or a bare text, and its text can be anything.
  // One of another shape shows what it holds, and one that holds nothing has no line.
  const lines = logOf(app).flatMap((entry: unknown): { when: string; what: string }[] => {
    const { at, type, text, ...rest }: Partial<ActivityEntry> = isRow(entry) ? entry : { text: entry as string };
    const when = atWords(at ?? "", settings.homeTz, now);
    const move = type === "status" && (rest.from || rest.to) ? `${label(rest.from)} → ${label(rest.to)}` : "";
    const other = Object.values(rest).some((value) => rawDate(value)) ? rawDate(rest) : "";
    const what = [move, rawDate(text)].filter(Boolean).join(" · ") || other;
    return when || what ? [{ when, what }] : [];
  }).reverse();
  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <input aria-label="New note" value={note} {...lockedBox(repo.readOnly, note)} placeholder={repo.readOnly ? undefined : "Log a note (emailed recruiter, got the OA link…)"}
          onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) add(); }} />
        <button type="button" className="btn" onClick={add} disabled={repo.readOnly}>Add note</button>
        <SaveIndicator status={status} />
      </div>
      {lines.length === 0 ? (
        <p className="muted">No activity yet. Status changes and notes appear here.</p>
      ) : (
        <ul className="activity">
          {lines.map(({ when, what }, i) => (
            <li key={`${when}-${i}`}>
              <span className="muted">{when}</span>{" "}
              {what}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
