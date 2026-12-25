import { spawnSync } from "node:child_process";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../../..");
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");

export interface ScriptResult {
  status: number;
  stdout: string;
  stderr: string;
}

/**
 * Run a TypeScript script as its own process from the repo root, for what only
 * a real process shows: arguments and the exit code. Node starts tsx itself:
 * through `npx` each call took seconds longer.
 */
export function runScript(script: string, args: string[]): ScriptResult {
  const r = spawnSync(process.execPath, [TSX, script, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}
