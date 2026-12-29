import { useRef, type MouseEvent } from "react";

/** For what lies around the box of a drawer or a question: `close` runs at a click there whose press began there too. Text that is
 * selected can end beside the box, and a browser can make a click on what lies around it of that. The box stops its own clicks. */
export function usePressBeside(close: () => void): { onMouseDown(e: MouseEvent): void; onClick(): void } {
  const beganInside = useRef(false);
  return {
    onMouseDown: (e) => { beganInside.current = e.target !== e.currentTarget; },
    onClick: () => { if (!beganInside.current) close(); },
  };
}
