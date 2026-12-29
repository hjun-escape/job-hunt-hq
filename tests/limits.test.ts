import { getConfig } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import config from "../vitest.config";

// The real one brings the whole builder with it, which does not run on a made-up page.
vi.mock("vitest/config", () => ({ defineConfig: (config: object) => config }));

it("gives a test and a hook more time than a wait in them has, so that a wait for nothing ends first and says what was wrong", () => {
  const { testTimeout = 5000, hookTimeout = 10_000 } = config.test ?? {}, wait = getConfig().asyncUtilTimeout;
  expect([wait >= 5000, testTimeout > 3 * wait, hookTimeout > 3 * wait]).toEqual([true, true, true]);
});
