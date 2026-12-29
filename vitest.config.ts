import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    // A wait for something that never comes ends after 5 seconds, see tests/setup.ts, and then says what was wrong. A test that
    // ends before that says only that it took too long.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
