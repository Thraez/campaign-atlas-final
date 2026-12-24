#!/usr/bin/env tsx
/**
 * `npm run dev:test-world`: the dev server with the new editor on the invented
 * test world (`content-next/`), also once `/atlas/edit` opens the real one
 * (R-73). Other arguments go to Vite. Only the dev server reads the setting, so
 * nothing that is built can change by it.
 */
import { spawn } from "node:child_process";
import { TEST_WORLD_ENV } from "./liveContent";
import { toolArgv } from "./publishPlan";

const args = toolArgv(["vite", "serve", ...process.argv.slice(2)], process.cwd());
const child = spawn(process.execPath, args, {
  stdio: "inherit",
  env: { ...process.env, [TEST_WORLD_ENV]: "1" },
});
child.on("exit", (code) => process.exit(code ?? 1));
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => child.kill(s));
