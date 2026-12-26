import { useId, useMemo, useState, type ClipboardEvent, type ReactNode } from "react";
import { visibleText } from "../../../helper/visible.mjs";
import { shown } from "../../capabilities/ai";
import { Field } from "../../ui/fields";
import { NOT_SAVED, useDraft, type CommitOutcome } from "../../ui/useDraft";

interface Props {
  /** As it is stored. A backup, an import or Claude can have stored what nobody can see. */
  value: string | undefined;
  onCommit: (value: string | undefined) => CommitOutcome;
  /** The box takes no change. It stays the same box, so that the cursor and what was typed until then stay in it. */
  disabled?: boolean;
  /** What works with the text in the box, which can be newer than the stored one: its save takes a while or has failed. */
  children: (inBox: string) => ReactNode;
}

const LABEL = "Job description";
const HINT = "Paste the posting here. Claude uses it when drafting answers and extracting requirements.";
const same = (a: string, b: string) => a === b || shown(a) === shown(b);

/** Chrome puts in this many in a fifth of a second, and twenty times as many in a minute. Posts are shorter. */
const MAX_LINES = 500;
const HALF_SPACE_AT_END = /[\u200c\u200d]$/;

/** Puts a pasted text in as Claude reads it. Else the box would get another text when it is left, and the browser's undo
 * would then join the old post to the new one. The browser pastes by itself what needs no cleaning, and what ends with a
 * half-space, which is only right once a letter follows. Then the text is cleaned when the box is left. */
function pasteCleaned(e: ClipboardEvent<HTMLTextAreaElement>) {
  const { value, selectionStart, selectionEnd } = e.currentTarget;
  const [before, after] = [value.slice(0, selectionStart), value.slice(selectionEnd)];
  const pasted = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
  const all = visibleText(before + pasted + after);
  const inPlace = all.slice(before.length, all.length - after.length);
  if (before + inPlace + after !== all || HALF_SPACE_AT_END.test(pasted)) return;
  // A gap in front of the whole text goes when the box is left. One behind it stays for what is typed next.
  const cleaned = before ? inPlace : inPlace.trimStart();
  if (!cleaned || cleaned === pasted || cleaned.split("\n").length > MAX_LINES) return;
  // The only way to put in a text that undo takes out again.
  if (document.execCommand?.("insertText", false, cleaned)) e.preventDefault();
}

/** The box for a text by strangers. It shows what the person types while they type it, and from the moment they leave it
 * the text as Claude reads it. That is also what is stored, so a save that lands later changes nothing in the box. */
export function JobDescriptionBox({ value, onCommit, disabled, children }: Props) {
  const id = useId();
  const stored = useMemo(() => shown(value), [value]);
  const { draft, unsaved, edit, finish } = useDraft({ label: LABEL, stored, same, asText: shown, save: (text) => (disabled ? false : onCommit(shown(text) || undefined)) });
  /** Not cleaned with each key: a half-space is only right once a letter follows. */
  const [typing, setTyping] = useState(false);
  const inBox = useMemo(() => (typing ? draft : shown(draft)), [typing, draft]);
  const leave = () => {
    finish();
    setTyping(false);
  };
  return (
    <>
      <Field label={LABEL} htmlFor={id} note={unsaved ? NOT_SAVED : undefined}>
        <textarea id={id} rows={10} value={inBox} placeholder={disabled ? undefined : HINT} readOnly={disabled}
          onChange={(e) => { if (!disabled) { setTyping(true); edit(e.target.value); } }}
          onPaste={pasteCleaned}
          // Gone to another window, the person may come back and type on, or never come back. So it is only saved.
          onBlur={(e) => (document.activeElement === e.target ? finish() : leave())} />
      </Field>
      {/* A button can be pressed with the cursor still in the box, as on a phone. */}
      <div onClickCapture={typing ? leave : undefined}>{children(inBox)}</div>
    </>
  );
}
