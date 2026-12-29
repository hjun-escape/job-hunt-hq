import { it, expect, vi } from "vitest";
import { StrictMode } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ToastProvider, useToast, type ToastApi } from "../../src/ui/Toast";

function mount(strict = false): ToastApi & { unmount(): void } {
  let api!: ToastApi;
  const Page = () => { api = useToast(); return null; }, page = <ToastProvider><Page /></ToastProvider>;
  const { unmount } = render(strict ? <StrictMode>{page}</StrictMode> : page);
  return { ...api, unmount };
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

it("a message that came in the same moment as another one stays for its own time", () => {
  vi.useFakeTimers();
  const drawn = vi.spyOn(Math, "random").mockReturnValue(0.5);
  try {
    const { show } = mount();
    act(() => { show("Saved."); show("Could not save.", "error"); });
    act(() => { vi.advanceTimersByTime(4000); });
    expect(messages()).toEqual(["Could not save."]);
    act(() => { vi.advanceTimersByTime(4000); });
    expect(messages()).toEqual([]);
  } finally {
    vi.useRealTimers();
    drawn.mockRestore();
  }
});

it.each([["", false], [" in strict mode", true]])("leaves no timer behind when the messages go with their page, nor for one that comes after that%s", (_, strict) => {
  vi.useFakeTimers();
  const warned = vi.spyOn(console, "error");
  try {
    const { show, unmount } = mount(strict);
    act(() => { show("Saved."); show("Could not save.", "error"); });
    act(() => { vi.advanceTimersByTime(5000); });
    expect([messages(), vi.getTimerCount()]).toEqual([["Could not save."], 1]);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => { show("Could not save.", "error"); });
    expect([vi.getTimerCount(), warned.mock.calls]).toEqual([0, []]);
  } finally {
    vi.useRealTimers();
    warned.mockRestore();
  }
});

it("scrolls to a new message, for a window in which they have no room beside each other, and not as an older one goes", () => {
  const { show } = mount();
  const list = document.querySelector(".toasts") as HTMLElement;
  let height = 0;
  Object.defineProperty(list, "scrollHeight", { get: () => height });
  for (height of [100, 250]) {
    act(() => { show(`Not saved at ${height}.`, "error", "ten minutes of typing"); });
    expect(list.scrollTop).toBe(height);
  }
  list.scrollTop = 0; // they go up to the older one, and take it away
  height = 150;
  fireEvent.click(screen.getAllByText("Dismiss")[0]);
  expect([messages(), list.scrollTop]).toEqual([["Not saved at 250."], 0]);
});
