import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { copyText } from "./copyText";

export type ToastKind = "info" | "success" | "error";
interface ToastItem { id: number; message: string; kind: ToastKind; text?: string }
export interface ToastApi {
  /** `text`: what someone typed and the message gives back to them. The message then stays until it is
   * dismissed, whatever page they go to, and has a button to copy it. */
  show(message: string, kind?: ToastKind, text?: string): void;
  copy(text: string): Promise<void>;
}

/** For code that may also run without a provider; the rest calls `useToast`. */
export const ToastContext = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const dismiss = (id: number) => setItems((list) => list.filter((t) => t.id !== id));
  const api = useMemo<ToastApi>(() => ({
    show(message, kind = "info", text) {
      const id = Date.now() + Math.random();
      setItems((list) => [...list, { id, message, kind, text }]);
      if (!text) setTimeout(() => dismiss(id), kind === "error" ? 8000 : 4000);
    },
    async copy(text) {
      if (await copyText(text)) api.show("Copied.", "success");
      else api.show("Could not copy.", "error");
    },
  }), []);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <p>{t.message}</p>
            {t.text ? (
              <div className="row">
                <button type="button" className="btn" onClick={() => void api.copy(t.text!)}>Copy</button>
                <button type="button" className="btn" onClick={() => dismiss(t.id)}>Dismiss</button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const v = useContext(ToastContext);
  if (!v) throw new Error("ToastProvider is missing");
  return v;
}
