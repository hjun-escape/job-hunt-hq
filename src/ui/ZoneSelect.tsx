import type { ComponentProps } from "react";
import { allTimeZones } from "./timeZones";

/** Picks a time zone. A zone in use that the list lacks, such as PST in an imported record, is offered
 * too: the browser would otherwise show the first of the list as the chosen one. */
export function ZoneSelect({ value, ...rest }: Omit<ComponentProps<"select">, "value" | "children"> & { value: string }) {
  const known = allTimeZones();
  return (
    <select value={value} {...rest}>
      {(known.includes(value) ? known : [value, ...known]).map((z) => <option key={z} value={z}>{z}</option>)}
    </select>
  );
}
