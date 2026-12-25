import { it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider, useToast, type ToastApi } from "../../src/ui/Toast";

function mount(): ToastApi {
  let api!: ToastApi;
  const Page = () => { api = useToast(); return null; };
  render(<ToastProvider><Page /></ToastProvider>);
  return api;
}
const messages = () => [...document.querySelectorAll(".toast p")].map((p) => p.textContent);

it("a message goes by itself, but one with a text to copy stays until it is dismissed", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    const toast = mount();
    act(() => { toast.show("Saved.", "success"); toast.show('Not saved: "ten minutes of typing".', "error", "ten minutes of typing"); });
    expect(messages()).toHaveLength(2);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(messages()).toEqual(['Not saved: "ten minutes of typing".']);
    await act(async () => { fireEvent.click(screen.getByText("Copy")); });
    expect(writeText).toHaveBeenCalledWith("ten minutes of typing");
    expect(messages().at(-1)).toBe("Copied.");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(messages()).toEqual(["Copied."]);
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
