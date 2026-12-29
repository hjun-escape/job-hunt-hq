import type { LineButton, StartLine } from "./added";

/** A link when it leads to an address, else a button. */
export function PressButton({ button: { label, go }, primary = false }: { button: LineButton; primary?: boolean }) {
  const look = primary ? "btn primary" : "btn";
  return typeof go === "string" ? <a className={look} href={go}>{label}</a> : <button type="button" className={look} onClick={() => go()}>{label}</button>;
}

/** What other parts of the tracker can start or have found, one line each. */
export function StartLines({ lines }: { lines: StartLine[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="d-starts" role="list">
      {lines.map(({ id, text, rest, href, buttons = [] }) => {
        const words = <><b>{text}</b>{rest ? ` ${rest}` : null}</>;
        return (
          <li key={id}>
            {href ? <a href={href}>{words}</a> : <span>{words}</span>}
            {buttons.map((button) => <PressButton key={button.label} button={button} />)}
          </li>
        );
      })}
    </ul>
  );
}
