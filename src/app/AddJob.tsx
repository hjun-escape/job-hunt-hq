import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import type { Application } from "../domain/types";
import { QuickAdd, useJobTyped } from "../features/applications/QuickAdd";
import { useApp, useAppState } from "../store/context";
import { useToast } from "../ui/Toast";
import { navigate } from "./router";

const AddJob = createContext<(() => void) | null>(null);

/** Opens the form for a new job over the page that is shown. Null where there is nothing to open it for: before the
 * storage has answered, and where nothing can be changed. There it still opens for as long as a text stands in the form,
 * which could not be read or copied otherwise. */
export const useAddJob = (): (() => void) | null => useContext(AddJob);

/** Holds the form for a new job, one for all pages. `address` is the one that is open. With any other the form closes, also with
 * that of a record on the same page: the record would lie over the form, and be taken away once the save of the form lands. */
export function AddJobProvider({ address, children }: { address: string; children: ReactNode }) {
  const { repo } = useApp();
  const state = useAppState();
  const toast = useToast();
  const hasText = useJobTyped();
  /** The number of the last opening, and the address it is open on, or null once it is closed. */
  const [last, setLast] = useState<{ opening: number; address: string | null }>({ opening: 0, address: null });
  const isOpen = last.address === address;
  const close = () => setLast(({ opening }) => ({ opening, address: null }));
  // Else it would be open again when the person comes back to that address.
  if (last.address !== null && !isOpen) close();
  const open = useCallback(() => setLast(({ opening }) => ({ opening: opening + 1, address })), [address]);

  const added = (app: Application, company: string, isStillOpen: boolean) => {
    if (isStillOpen) {
      close();
      navigate(`/applications/${app.id}`);
    } else {
      // The person has closed the form since, and perhaps opened it again for the next job or gone somewhere else.
      toast.show(`Added ${app.title}, ${company}.`, "success");
    }
  };

  return (
    <AddJob value={state.ready && (!repo.readOnly || hasText) ? open : null}>
      {state.settings ? <QuickAdd open={isOpen} opening={last.opening} onClose={close} onAdded={added} /> : null}
      {children}
    </AddJob>
  );
}
