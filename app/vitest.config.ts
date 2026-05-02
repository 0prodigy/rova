// Vitest config for the app's unit tests.
//
// Slice 2d / commit 5: scope discovery to `src/**/__tests__/**/*.test.{ts,tsx}`
// and exclude Playwright e2e specs + the Next.js build output. The 2d
// suite was pure-function so no JSDOM env was needed.
//
// Slice 2e / commit 2: chat-rail tests render React components and need
// the `@/...` path alias the rest of the app uses. We resolve the alias
// the same way `tsconfig.json` does (`./src/*`); per-test
// `// @vitest-environment jsdom` pragmas opt suites into a DOM env so
// the existing pure-function suites stay fast.
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", ".next", "e2e", "playwright"],
  },
});
