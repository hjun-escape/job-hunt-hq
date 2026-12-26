import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { rawDate } from "../domain/dates";
import type { PickEntry, Rating } from "../domain/types";
import { HALF_TYPED, lookAgain, readBox } from "./halfTyped";
import { boxDate, useDateDraft } from "./useDateDraft";
import { NOT_SAVED, useDraft, type CommitOutcome } from "./useDraft";
import { isEnter, lockedBox, useUnsentHere } from "./useUnsent";

/** A hint that comes and goes. It takes no room, since that may be in the middle of a click on something below. */
export const Note = ({ text }: { text?: string }) => (text ? <span className="field-hint field-note" title={text}>{text}</span> : null);

/** `inTable` leaves the label to the column heading; the box then needs it as its `aria-label`. */
export function Field({ label, children, hint, note, htmlFor, inTable }: { label: string; children: ReactNode; hint?: string; note?: string; htmlFor?: string; inTable?: boolean }) {
  return (
    <div className="field">
      {inTable ? null : <label className="field-label" htmlFor={htmlFor}>{label}</label>}
      {children}
      {hint ? <span className="field-hint">{hint}</span> : null}
      <Note text={note} />
    </div>
  );
}

/** Says what is stored when the box shows something else, which is then nothing. */
const storedAs = (stored: string, shown: string) => (stored === shown ? undefined : `Stored as "${stored}", which this box cannot show.`);

/** What an empty box says about what to type. One that takes no change says nothing: it would look like its text. */
const hintFor = (placeholder: string | undefined, disabled: boolean | undefined) => (disabled ? undefined : placeholder);

interface TextProps {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
  value: string;
  onCommit: (value: string) => CommitOutcome;
  placeholder?: string;
  type?: "text" | "url" | "email";
  /** The box takes no change, but it can be reached, scrolled and copied from, since its text may be longer than it. */
  disabled?: boolean;
  /** See `Field`. */
  inTable?: boolean;
}
export function TextField({ label, draftName, value, onCommit, placeholder, type = "text", disabled, inTable }: TextProps) {
  const id = useId();
  const { draft, unsaved, edit, finish } = useDraft({ label, draftName, stored: value, save: (text) => (disabled ? false : onCommit(text)) });
  return (
    <Field label={label} htmlFor={id} note={unsaved ? NOT_SAVED : undefined} inTable={inTable}>
      <input
        id={id}
        aria-label={inTable ? label : undefined}
        type={type}
        value={draft}
        placeholder={hintFor(placeholder, disabled)}
        readOnly={disabled}
        onChange={(e) => { if (!disabled) edit(e.target.value); }}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish();
        }}
      />
    </Field>
  );
}

const SAFE_URL = /^https?:\/\//i;
/** A url TextField plus an "Open <label>" link, shown only for http(s) values. */
export function UrlField(props: Omit<TextProps, "type">) {
  const { label, value } = props;
  const safe = SAFE_URL.test(value.trim());
  return (
    <div className="url-field">
      <TextField {...props} type="url" />
      {safe ? <a className="btn ghost url-open" href={value.trim()} target="_blank" rel="noreferrer" aria-label={`Open ${label}`}>Open</a> : null}
    </div>
  );
}

interface TextAreaProps {
  label: string;
  value: string;
  onCommit: (value: string) => CommitOutcome;
  rows?: number;
  placeholder?: string;
  /** As for `TextField`. */
  disabled?: boolean;
}
export function TextArea({ label, value, onCommit, rows = 4, placeholder, disabled }: TextAreaProps) {
  const id = useId();
  const { draft, unsaved, edit, finish } = useDraft({ label, stored: value, save: (text) => (disabled ? false : onCommit(text)) });
  return (
    <Field label={label} htmlFor={id} note={unsaved ? NOT_SAVED : undefined}>
      <textarea
        id={id}
        rows={rows}
        value={draft}
        placeholder={hintFor(placeholder, disabled)}
        readOnly={disabled}
        onChange={(e) => { if (!disabled) edit(e.target.value); }}
        onBlur={finish}
      />
    </Field>
  );
}

interface NumberProps {
  label: string;
  value: number | null;
  onCommit: (value: number | null) => CommitOutcome;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** See `Field`. */
  inTable?: boolean;
}
/** NaN for a half-typed number. */
const toNumber = (text: string): number | null => (text.trim() === "" ? null : Number(text));
/** `text` if a number box can show it, else "". An import can have stored "30 days" there. As for a date, the
 * field then takes "" for stored, so that an empty box is no change and only a new number is one. */
const boxNumber = (text: string): string => (/^-?(\d+|\d*\.\d+)(e[-+]?\d+)?$/i.test(text) && Number.isFinite(Number(text)) ? text : "");
export function NumberField({ label, value, onCommit, min, max, step, disabled, inTable }: NumberProps) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const stored = rawDate(value);
  const shown = boxNumber(stored);
  const { draft, unsaved, edit, finish } = useDraft({
    label,
    stored: shown,
    onScreen: (last) => lookAgain(box.current, last),
    same: (a, b) => Object.is(toNumber(a), toNumber(b)),
    // An empty box is no reason to remove what it cannot show, also when that was stored only just now.
    isUnfinished: (text) => Number.isNaN(toNumber(text)) || (text === "" && stored !== shown),
    save: (text) => onCommit(toNumber(text)),
  });
  return (
    <Field label={label} htmlFor={id} note={!unsaved ? storedAs(stored, shown) : draft === HALF_TYPED ? `${NOT_SAVED} Finish the number.` : NOT_SAVED} inTable={inTable}>
      <input ref={box} id={id} aria-label={inTable ? label : undefined} type="number" inputMode="decimal" value={draft === HALF_TYPED ? "" : draft} min={min} max={max} step={step} disabled={disabled}
        onChange={(e) => edit(readBox(e.target))} onBlur={finish}
        onKeyDown={(e) => { if (e.key === "Enter") finish(); }} />
    </Field>
  );
}

interface SelectProps {
  label: string;
  value: string;
  options: PickEntry[];
  onChange: (value: string) => void;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
}
export function SelectField({ label, value, options, onChange, allowEmpty = true, emptyLabel = "—", disabled }: SelectProps) {
  const id = useId();
  const visible = options.filter((o) => !o.archived || o.id === value);
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {allowEmpty ? <option value="">{emptyLabel}</option> : null}
        {visible.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </select>
    </Field>
  );
}

interface DateProps {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
  value: string;
  onCommit: (value: string) => CommitOutcome;
  disabled?: boolean;
}
export function DateField({ label, draftName, value, onCommit, disabled }: DateProps) {
  const id = useId();
  const [stored, shown] = [rawDate(value), boxDate(rawDate(value), false)];
  const { dateBox, hint } = useDateDraft({ label, draftName, stored: { date: shown }, save: ({ date }) => onCommit(date) });
  return (
    <Field label={label} htmlFor={id} note={hint ?? storedAs(stored, shown)}>
      <input id={id} disabled={disabled} {...dateBox(false)} />
    </Field>
  );
}

interface RatingProps {
  label: string;
  value: Rating | null;
  onChange: (value: Rating | null) => void;
  disabled?: boolean;
}
export function RatingField({ label, value, onChange, disabled }: RatingProps) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="rating" role="group" aria-label={label}>
        {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
          <button key={n} type="button" aria-label={`${label} ${n}`} aria-pressed={value === n}
            className={value != null && n <= value ? "rating-dot on" : "rating-dot"}
            disabled={disabled}
            onClick={() => onChange(value === n ? null : n)}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

interface TagProps {
  label: string;
  value: string[];
  /** Return the save's promise, so that a tag that could not be saved is put back in the box. */
  onChange: (update: (current: string[]) => string[]) => CommitOutcome;
  placeholder?: string;
  suggestions?: string[];
  disabled?: boolean;
}
export function TagInput({ label, value, onChange, placeholder = "Add and press Enter", suggestions, disabled }: TagProps) {
  const id = useId();
  const listId = useId();
  const [draft, setDraft, sendDraft] = useUnsentHere(label, "");
  /** The person has typed since this box came on screen or last sent a tag. */
  const typed = useRef(false);
  const add = () => {
    if (disabled) return;
    typed.current = false;
    if (!draft.trim()) return setDraft("");
    sendDraft((text) => {
      const tag = text.trim();
      // Re-checked against `current` at write time, so a tag a concurrent write already added
      // is never duplicated.
      return onChange((current) => (current.includes(tag) ? current : [...current, tag]));
    });
  };
  // Leaving the box adds the tag, also when a page change takes the box away with the cursor still in it.
  const leave = useRef(() => {});
  useLayoutEffect(() => { leave.current = () => { if (typed.current) add(); }; });
  useLayoutEffect(() => () => leave.current(), []);
  return (
    <Field label={label} htmlFor={id}>
      <div className="tags">
        {value.map((t) => (
          <span key={t} className="chip chip-gray">
            {t}
            <button type="button" className="chip-x" aria-label={`Remove ${t}`} disabled={disabled} onClick={() => onChange((current) => current.filter((x) => x !== t))}>×</button>
          </span>
        ))}
        <input id={id} value={draft} placeholder={hintFor(placeholder, disabled)} list={suggestions ? listId : undefined}
          {...lockedBox(!!disabled, draft)}
          onChange={(e) => { typed.current = true; setDraft(e.target.value); }}
          onKeyDown={(e) => {
            if (isEnter(e) || e.key === ",") { e.preventDefault(); add(); }
            else if (e.key === "Backspace" && draft === "" && value.length && !disabled) onChange((current) => current.slice(0, -1));
          }}
          onBlur={add} />
        {suggestions ? <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist> : null}
      </div>
    </Field>
  );
}

interface TriProps {
  label: string;
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  yesLabel?: string;
  noLabel?: string;
  disabled?: boolean;
}
export function TriStateField({ label, value, onChange, yesLabel = "Yes", noLabel = "No", disabled }: TriProps) {
  const id = useId();
  const current = value === null ? "unknown" : value ? "yes" : "no";
  return (
    <Field label={label} htmlFor={id}>
      <select id={id} value={current} disabled={disabled} onChange={(e) => onChange(e.target.value === "unknown" ? null : e.target.value === "yes")}>
        <option value="unknown">Unknown</option>
        <option value="yes">{yesLabel}</option>
        <option value="no">{noLabel}</option>
      </select>
    </Field>
  );
}
