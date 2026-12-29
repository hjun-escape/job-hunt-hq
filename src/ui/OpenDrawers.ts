import { createContext } from "react";

/** Hears of every drawer that opens (1) or closes (-1), for everybody, and of an open question, which counts like one. The page
 * counts them, and is out of reach for as long as one lies over it. */
export const OpenDrawers = createContext<(by: 1 | -1) => void>(() => {});
