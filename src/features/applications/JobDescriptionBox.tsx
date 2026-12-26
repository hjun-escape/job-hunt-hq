import { useId, useMemo, useState, type ReactNode } from "react";
import { shown } from "../../capabilities/ai";
import { Field, TextArea } from "../../ui/fields";
import { NOT_SAVED, useDraft, type CommitOutcome } from "../../ui/useDraft";

interface Props {
  /** As it is stored. A backup, an import or Claude can have stored what nobody can see. */
  value: string | undefined;
  onCommit: (value: string | undefined) => CommitOutcome;
  disabled?: boolean;
  /** What works with the text in the box, which can be newer than the stored one: its save takes a while or has failed. */
  children: (inBox: string) => ReactNode;
}

const LABEL = "Job description";
const HINT = "Paste the posting here. Claude uses it when drafting answers and extracting requirements.";
const same = (a: string, b: string) => a === b || shown(a) === shown(b);

/** The box for a text by strangers. It shows what the person types while they type it, and from the moment they leave it
 * the text as Claude reads it. That is also what is stored, so a save that lands later changes nothing in the box. */
export function JobDescriptionBox({ value, onCommit, disabled, children }: Props) {
  const id = useId();
  const stored = useMemo(() => shown(value), [value]);
  const { draft, unsaved, edit, finish } = useDraft({ label: LABEL, stored, same, asText: shown, save: (text) => onCommit(shown(text) || undefined) });
  /** Not cleaned with each key: a half-space is only right once a letter follows. */
  const [typing, setTyping] = useState(false);
  const inBox = useMemo(() => (typing && !disabled ? draft : shown(draft)), [typing, disabled, draft]);
  const leave = () => {
    finish();
    setTyping(false);
  };
  return (
    <>
      {disabled ? <TextArea label={LABEL} rows={10} value={inBox} onCommit={() => false} placeholder={HINT} disabled /> : (
        <Field label={LABEL} htmlFor={id} note={unsaved ? NOT_SAVED : undefined}>
          <textarea id={id} rows={10} value={inBox} placeholder={HINT}
            onChange={(e) => { setTyping(true); edit(e.target.value); }}
            // Gone to another window, the person may come back and type on, or never come back. So it is only saved.
            onBlur={(e) => (document.activeElement === e.target ? finish() : leave())} />
        </Field>
      )}
      {/* A button can be pressed with the cursor still in the box, as on a phone. */}
      <div onClickCapture={typing ? leave : undefined}>{children(inBox)}</div>
    </>
  );
}
