// Vitest config for the app's unit tests.
//
// Slice 2d / commit 5: only need it to scope test discovery to
// `src/**/__tests__/**/*.test.ts` and exclude Playwright e2e specs +
// the Next.js build output. No JSDOM env needed — current tests are
// pure-function (DOMPurify ships its own DOM shim).
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "e2e", "playwright"],
  },
});
