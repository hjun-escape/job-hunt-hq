import { createContext, useContext, useLayoutEffect, type Dispatch, type SetStateAction } from "react";
import { AppContext } from "../store/context";
import { mayBeOld, useStoreState, type Store } from "../store/store";

/** Counts the open drawers that show this line. Each lies over the line of the page. */
export const DrawersOverPage = createContext<Dispatch<SetStateAction<number>>>(() => {});

interface Where {
  /** A drawer that shows the line too lies over this one. */
  covered?: boolean;
  /** It stands in a drawer, over the line of the page. */
  inDrawer?: boolean;
}

function Line({ store, covered, inDrawer }: Where & { store: Store }) {
  const state = useStoreState(store), { readOnly, canEdit } = state;
  const count = useContext(DrawersOverPage);
  // Counting draws the whole page once more, so a drawer without the line is not counted.
  const covers = inDrawer && (readOnly || !canEdit);
  useLayoutEffect(() => {
    if (!covers) return;
    count((n) => n + 1);
    return () => count((n) => n - 1);
  }, [covers, count]);
  // It stays where it is, so that nothing moves below the drawer, but a screen reader finds the words once.
  const hide = covered || undefined;
  // One line for the whole app: people go from page to page. So it counts what this page does not show, and says "may".
  if (readOnly) return <div className="banner banner-warn" role="alert" aria-hidden={hide}>Storage is unavailable in this view. {mayBeOld(state) ? "What you see may be out of date, and" : "You can browse, but"} changes will not be saved.</div>;
  // The platform also answers that somebody cannot edit when it could not find out (user.d.ts), so the owner can read this.
  if (!canEdit) return <div className="banner" role="note" aria-hidden={hide}>You can look at this tracker but not change it. Only its owner and Editors can. If you are one of them, reload the page.</div>;
  return null;
}

/** Says why nothing can be changed here, as long as nothing can. */
export function WhyReadOnly(where: Where) {
  const store = useContext(AppContext)?.store;
  return store ? <Line store={store} {...where} /> : null;
}
