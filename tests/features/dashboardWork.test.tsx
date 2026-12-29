import { afterEach, expect, it, vi } from "vitest";
import { tasksOf } from "../../src/domain/tasks";
import { media, openAt, press, rowsOf } from "../app/openAt";
import { app, now, round, step } from "../domain/made";
import { heldDb } from "../store/gatedDb";

/** How often the page works out what it shows, which takes long with hundreds of jobs. */
vi.mock("../../src/domain/tasks", async (original) => {
  const real = await original<typeof import("../../src/domain/tasks")>();
  return { ...real, tasksOf: vi.fn(real.tasksOf) };
});

afterEach(() => { media(); vi.useRealTimers(); });

it("a press works nothing out again before the storage has answered", async () => {
  let slow!: ReturnType<typeof heldDb>;
  const apps = [app("Ada", "saved", step("Call", "2026-12-25")), app("Ben", "final", { appliedAt: "2026-12-01", ...step("Write", "2026-12-25") })];
  await openAt(now, { apps, interviews: [round("Ben", "2026-12-28T10:00")], db: (real) => (slow = heldDb(real)).db });
  const worked = vi.mocked(tasksOf);
  expect(worked).toHaveBeenCalled();
  worked.mockClear();
  await press("Done: Call, Ada");
  expect([rowsOf("Due today")[1], worked.mock.calls.length]).toEqual(["Done: Call, AdaUndo", 0]);
});
