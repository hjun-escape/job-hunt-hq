import { formatInstant } from "../../domain/dates";
import type { Application } from "../../domain/types";
import { useApp, useSettings } from "../../store/context";
import { SaveIndicator } from "../../ui/SaveIndicator";
import { useSaver } from "../../ui/useSaver";
import { isEnter, lockedBox, useUnsentHere } from "../../ui/useUnsent";

export function ActivityTab({ app }: { app: Application }) {
  const { repo } = useApp();
  const settings = useSettings();
  const { run, status } = useSaver();
  const [note, setNote, sendNote] = useUnsentHere("note", "");
  const label = (id?: string) => settings.pickLists.statuses.find((s) => s.id === id)?.label ?? id ?? "";
  const add = () => {
    if (note.trim() && !repo.readOnly) sendNote((text) => run(() => repo.logActivity(app.id, { type: "note", text: text.trim() })));
  };
  const entries = [...app.activity].reverse();
  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <input aria-label="New note" value={note} {...lockedBox(repo.readOnly, note)} placeholder={repo.readOnly ? undefined : "Log a note (emailed recruiter, got the OA link…)"}
          onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (isEnter(e)) add(); }} />
        <button type="button" className="btn" onClick={add} disabled={repo.readOnly}>Add note</button>
        <SaveIndicator status={status} />
      </div>
      {entries.length === 0 ? (
        <p className="muted">No activity yet. Status changes and notes appear here.</p>
      ) : (
        <ul className="activity">
          {entries.map((e, i) => (
            <li key={`${e.at}-${i}`}>
              <span className="muted">{formatInstant(e.at, settings.homeTz)}</span>{" "}
              {e.type === "status" ? `${label(e.from)} → ${label(e.to)}${e.text ? ` · ${e.text}` : ""}` : e.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
