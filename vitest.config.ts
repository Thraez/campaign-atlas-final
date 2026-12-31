import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import os from "node:os";
import path from "path";
import { ShardsBySeconds } from "./scripts/dev/testWeights";

/**
 * Workers at once: each holds a whole jsdom or build heap, so by memory and
 * cores. 3 on a small machine or a CI runner (more ran out of memory there).
 */
const MAX_WORKERS = Math.max(
  3,
  Math.min(6, Math.floor(os.totalmem() / 2 ** 31), Math.floor(os.cpus().length / 2)),
);

export default defineConfig({
  plugins: [react()],
  // Mirror the build-time flag from vite.config.ts so editor-gated code
  // (src/App.tsx, src/pages/Landing.tsx, etc.) compiles under tests.
  // Tests run as if the editor build is enabled; per-test gate behavior is
  // exercised via runtime mocks of isDmToolsEnabled().
  define: {
    __INCLUDE_EDITOR__: "true",
    __LIVE_CONTENT_V2__: "false",
    __CAMPAIGN_SITE__: "false",
    __APP_VERSION__: '"0.0.0-test"',
  },
  test: {
    globals: true,
    // Vitest 4's restoreAllMocks leaves a vi.fn()'s calls: one test's must not count in the next.
    clearMocks: true,
    // Named, since vitest prints less when an AI runs it: run-sharded-tests.ts reads these lines.
    reporters: ["default"],
    setupFiles: ["./src/test/setup.ts"],
    sequence: { sequencer: ShardsBySeconds },
    // Starting jsdom costs a file more than most of its tests do, so only
    // component tests get it. A `.test.ts` that needs a DOM (localStorage, a
    // hook) asks with `// @vitest-environment jsdom` on its first line.
    projects: [
      {
        extends: true,
        // The sanitizer as browsers get it, working in the test's own page. Its entry for
        // Node starts a second jsdom, a second or so for each file. The sanitizer's own
        // tests run in Node; one of them starts Node itself, for the very files the build loads.
        resolve: {
          alias: {
            "isomorphic-dompurify": path.resolve(
              __dirname,
              "node_modules/isomorphic-dompurify/dist/browser.mjs",
            ),
          },
        },
        test: { name: "dom", environment: "jsdom", include: ["src/**/*.{test,spec}.tsx"] },
      },
      {
        extends: true,
        // Loaded when first used: its own page takes over a second to start.
        resolve: {
          alias: {
            "isomorphic-dompurify": path.resolve(__dirname, "src/test/helpers/lazySanitizer.ts"),
          },
        },
        test: {
          name: "node",
          environment: "node",
          include: ["src/**/*.{test,spec}.ts", "scripts/**/*.test.ts"],
        },
      },
    ],
    testTimeout: 60_000,
    // A build of the whole real world takes over a minute on GitHub's machines.
    hookTimeout: 180_000,
    teardownTimeout: 30_000,
    // Fork pool with a bounded worker count: on a 4GB CI/dev-machine budget,
    // vitest's default (one worker per CPU core, unbounded) piles up enough
    // concurrent jsdom heaps across this suite's ~200 files to OOM the
    // coordinator. Forks (separate processes, isolate: true) reclaim memory
    // on exit unlike threads sharing one V8 heap, and the cap keeps
    // peak concurrent memory bounded without serializing the whole run.
    pool: "forks",
    maxWorkers: MAX_WORKERS,
    isolate: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      // Signal for the risky surfaces (secret scrubbing, Save, build); the
      // shadcn ui primitives and test files are noise here.
      include: ["src/**/*.{ts,tsx}", "scripts/atlas/**/*.ts"],
      exclude: ["src/test/**", "src/**/*.test.{ts,tsx}", "src/components/ui/**", "**/*.d.ts"],
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
