/** How many rows a page shows. Where it has none and more can come, `coming` says so in the list, and a zero beside it would say that
 * there is none. The room for the number stays, so nothing beside it moves. */
export const Shown = ({ rows, coming }: { rows: number; coming: string }) => <span className="muted shown">{rows === 0 && coming ? null : `${rows} shown`}</span>;
