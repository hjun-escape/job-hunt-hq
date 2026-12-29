import { useId, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { rawDate } from "../domain/dates";
import { numberIn } from "../domain/status";
import type { PickEntry, Rating } from "../domain/types";
import { yesOrNo } from "../domain/whole";
import { boxText, HALF_TYPED, lookAgain, readBox } from "./halfTyped";
import { namingChoice, useChosen, useDropDown } from "./useChosen";
import { boxDate, useDateDraft } from "./useDateDraft";
import { NOT_SAVED, useDraft, type CommitOutcome } from "./useDraft";
import { useGoOn } from "./useGoOn";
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

/** Whether a box shows nothing of what is stored, because it cannot. */
const isUnshown = (stored: string, shown: string) => shown === "" && stored !== "";
/** Says what is stored then. */
const storedAs = (stored: string, shown: string) => (isUnshown(stored, shown) ? `Stored as "${stored}", which this box cannot show.` : undefined);

/** What an empty box says about what to type. One that takes no change says nothing: it would look like its text. */
const hintFor = (placeholder: string | undefined, disabled: boolean | undefined) => (disabled ? undefined : placeholder);

/** What a box of one line shows of a text: a blank for each line break. A browser drops those, so the words would be joined,
 * and also cuts the blanks around an address. */
const oneLine = (text: string, type: string): string => {
  const line = rawDate(text).replace(/\r\n?|\n/g, " ");
  return type === "text" ? line : line.trim();
};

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
export const TextField = (props: TextProps) => useTextField(props)[1];

/** What the box shows by now, and the field itself. */
function useTextField({ label, draftName, value, onCommit, placeholder, type = "text", disabled, inTable }: TextProps): [shown: string, field: ReactNode] {
  const id = useId();
  // The draft begins as what the box shows, so that nobody has changed it by leaving the box.
  const { draft, unsaved, edit, finish } = useDraft({ label, draftName, stored: oneLine(value, type), save: (text) => (disabled ? false : onCommit(text)) });
  return [draft, (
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
  )];
}

const SAFE_URL = /^https?:\/\//i;
/** A url TextField plus an "Open <label>" link to the address in the box, shown only for an http(s) one. */
export function UrlField(props: Omit<TextProps, "type">) {
  const [shown, field] = useTextField({ ...props, type: "url" }), { label } = props;
  return (
    <div className="url-field">
      {field}
      {SAFE_URL.test(shown) ? <a className="btn ghost url-open" href={shown} target="_blank" rel="noreferrer" aria-label={`Open ${label}`}>Open</a> : null}
    </div>
  );
}

interface TextAreaProps {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
  value: string;
  onCommit: (value: string) => CommitOutcome;
  rows?: number;
  placeholder?: string;
  /** As for `TextField`. */
  disabled?: boolean;
}
export function TextArea({ label, draftName, value, onCommit, rows = 4, placeholder, disabled }: TextAreaProps) {
  const id = useId();
  const { draft, unsaved, edit, finish } = useDraft({ label, draftName, stored: value, save: (text) => (disabled ? false : onCommit(text)) });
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
  /** See `useDraft`. */
  draftName?: string;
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
/** The number in `text` as a number box can show it: without blanks, a plus before it or a point at its end. "" for a text that is
 * no number: an import can have stored "30 days" there. As for a date, the field then takes "" for stored, so that an empty box is
 * no change and only a new number is one. */
const boxNumber = (text: string): string => (numberIn(text) === undefined ? "" : text.trim().replace(/^\+/, "").replace(/\.(?=e|$)/i, ""));
export function NumberField({ label, draftName, value, onCommit, min, max, step, disabled, inTable }: NumberProps) {
  const id = useId();
  const box = useRef<HTMLInputElement>(null);
  const stored = rawDate(value);
  const shown = boxNumber(stored);
  const { draft, unsaved, edit, finish } = useDraft({
    label,
    draftName,
    stored: shown,
    onScreen: (last) => lookAgain(box.current, last),
    asText: boxText,
    same: (a, b) => Object.is(toNumber(a), toNumber(b)),
    // An empty box is no reason to remove what it cannot show, also when that was stored only just now.
    isUnfinished: (text) => Number.isNaN(toNumber(text)) || (text === "" && isUnshown(stored, shown)),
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

/** What a select offers: the entries that are not archived, and always the stored one. An id that no list has stands there
 * as itself, and where nothing is stored there is an empty entry: a browser would show the first of the list for either.
 * `empty` is the name of the entry for none, where none can be chosen. `chosen`: what is chosen and not saved yet. The stored one
 * stands there until then, so that somebody can go back to it. */
export function offered<T extends { id: string; label: string; archived?: boolean }>(options: T[], stored: unknown, empty?: string, chosen: unknown = stored): (T | { id: string; label: string })[] {
  const ids = [...new Set([rawDate(stored), rawDate(chosen)])];
  return [
    ...(empty !== undefined || ids.includes("") ? [{ id: "", label: empty ?? "—" }] : []),
    ...ids.filter((id) => id && !options.some((o) => o.id === id)).map((id) => ({ id, label: id })),
    ...options.filter((o) => !o.archived || ids.includes(o.id)),
  ];
}
/** The same as the entries of a select, whose value is then `rawDate` of what is stored. */
export const offeredOptions = (...of: Parameters<typeof offered>) => offered(...of).map((o) => <option key={o.id} value={o.id}>{o.label}</option>);

interface DropDownProps extends Omit<ComponentProps<"select">, "children" | keyof ReturnType<typeof useDropDown>> {
  /** What is stored, whatever that is. */
  value: unknown;
  options: { id: string; label: string; archived?: boolean }[];
  /** See `offered`. */
  empty?: string;
  /** What the message about a choice that was not saved calls it. Needed only where there is no `aria-label`. */
  called?: string;
  /** As for `SelectField`. */
  onChange: (id: string) => CommitOutcome;
}
/** The drop-down of a field that is stored, see `useDropDown`. */
export function DropDown({ value, options, empty, called, onChange, ...rest }: DropDownProps) {
  const name = called ?? rest["aria-label"];
  const box = useDropDown(rawDate(value), (id) => (name ? namingChoice(name, () => onChange(id)) : onChange(id)));
  return <select {...rest} {...box}>{offeredOptions(options, value, empty, box.value)}</select>;
}

interface SelectProps {
  label: string;
  value: string;
  options: PickEntry[];
  /** Return the save's promise, so that the choice shows at once and not only when it is stored. */
  onChange: (value: string) => CommitOutcome;
  allowEmpty?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
}
export function SelectField({ label, value, options, onChange, allowEmpty = true, emptyLabel = "—", disabled }: SelectProps) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <DropDown id={id} called={label} value={value} options={options} empty={allowEmpty ? emptyLabel : undefined} disabled={disabled} onChange={onChange} />
    </Field>
  );
}

interface DateProps {
  label: string;
  /** See `useDraft`. */
  draftName?: string;
  value: string;
  onCommit: (value: string) => CommitOutcome;
  /** Said under the box, unless there is something to say about what is typed or stored in it. */
  note?: string;
  disabled?: boolean;
}
export function DateField({ label, draftName, value, onCommit, note, disabled }: DateProps) {
  const id = useId();
  const [stored, shown] = [rawDate(value), boxDate(rawDate(value), false)];
  const { dateBox, hint } = useDateDraft({ label, draftName, stored: { date: shown }, save: ({ date }) => onCommit(date) });
  return (
    <Field label={label} htmlFor={id} note={hint ?? storedAs(stored, shown) ?? note}>
      <input id={id} disabled={disabled} {...dateBox(false)} />
    </Field>
  );
}

interface RatingProps {
  label: string;
  value: Rating | null;
  /** Return the save's promise, so that a message about a rating that was not saved can name it. */
  onChange: (value: Rating | null) => CommitOutcome;
  disabled?: boolean;
}
export function RatingField({ label, value, onChange, disabled }: RatingProps) {
  // It shows what is stored, and a press only once that is saved. Of several quick ones, the last has the name in its message.
  const { choose } = useChosen(value);
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="rating" role="group" aria-label={label}>
        {([1, 2, 3, 4, 5] as Rating[]).map((n) => (
          <button key={n} type="button" aria-label={`${label} ${n}`} aria-pressed={value === n}
            className={value != null && n <= value ? "rating-dot on" : "rating-dot"}
            disabled={disabled}
            onClick={() => { const next = value === n ? null : n; choose(next, namingChoice(label, () => onChange(next))); }}>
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
  const [draft, setDraft, sendDraft, readDraft] = useUnsentHere(label, "");
  /** The person has typed since this box came on screen or last sent a tag. */
  const typed = useRef(false);
  const goOn = useGoOn();
  const add = () => {
    if (disabled) return;
    typed.current = false;
    // Something can take the focus out of the box before the page has drawn what was typed.
    if (!readDraft().trim()) return setDraft("");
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
            <button type="button" className="chip-x" aria-label={`Remove ${t}`} disabled={disabled} onClick={(e) => { goOn(e, { add: "input" }); onChange((current) => current.filter((x) => x !== t)); }}>×</button>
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
  /** As for `SelectField`. */
  onChange: (value: boolean | null) => CommitOutcome;
  yesLabel?: string;
  noLabel?: string;
  disabled?: boolean;
}
export function TriStateField({ label, value, onChange, yesLabel = "Yes", noLabel = "No", disabled }: TriProps) {
  const id = useId();
  // A word that is neither a yes nor a no stays in a whole record, so one can stand there.
  const answer = yesOrNo(value) as TriProps["value"];
  const current = answer == null ? "unknown" : answer === true ? "yes" : answer === false ? "no" : answer;
  const answers = [{ id: "unknown", label: "Unknown" }, { id: "yes", label: yesLabel }, { id: "no", label: noLabel }];
  return (
    <Field label={label} htmlFor={id}>
      <DropDown id={id} called={label} value={current} options={answers} disabled={disabled} onChange={(chosen) => onChange(chosen === "unknown" ? null : chosen === "yes")} />
    </Field>
  );
}
