import { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import { AppContext } from "../store/context";
import { useStoreState, type Store } from "../store/store";

/** Counts the open drawers. Each lies over the line of the page and shows the same one itself. */
export const DrawersOverPage = createContext<Dispatch<SetStateAction<number>>>(() => {});

function Line({ store, covered }: { store: Store; covered?: boolean }) {
  const { readOnly, canEdit } = useStoreState(store);
  // It stays where it is, so that nothing moves below the drawer, but a screen reader finds the words once.
  const hide = covered || undefined;
  if (readOnly) return <div className="banner banner-warn" role="alert" aria-hidden={hide}>Storage is unavailable in this view. You can browse, but changes will not be saved.</div>;
  if (!canEdit) return <div className="banner" role="note" aria-hidden={hide}>You can look at this tracker but not change it. Only its owner and Editors can.</div>;
  return null;
}

/** Says why nothing can be changed here, as long as nothing can. `covered`: a drawer that says it too lies over it. */
export function WhyReadOnly({ covered }: { covered?: boolean }) {
  const store = useContext(AppContext)?.store;
  return store ? <Line store={store} covered={covered} /> : null;
}
