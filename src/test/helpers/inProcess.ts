/**
 * A script's own function run in the test's process, with what it printed. A
 * real process (`runScript`) costs over a second to start, so each script gets
 * one or two of those, for its arguments and exit code, and the rest run here.
 */
import { vi } from "vitest";
import type { ScriptResult } from "./runScript";

/** What `run` returns, and what it printed meanwhile. */
export async function captured<T>(run: () => T | Promise<T>) {
  const out: string[] = [];
  const err: string[] = [];
  const fmt = (a: unknown[]) => a.map((x) => (typeof x === "string" ? x : String(x))).join(" ");
  const spies = [
    vi.spyOn(console, "log").mockImplementation((...a) => void out.push(fmt(a))),
    vi.spyOn(console, "warn").mockImplementation((...a) => void err.push(fmt(a))),
    vi.spyOn(console, "error").mockImplementation((...a) => void err.push(fmt(a))),
  ];
  try {
    return { result: await run(), out, err };
  } finally {
    for (const s of spies) s.mockRestore();
  }
}

/** `run` as `runScript` would show it, when it returns the exit code. */
export async function inProcess(run: () => number | Promise<number>): Promise<ScriptResult> {
  const { result, out, err } = await captured(run);
  return { status: result, stdout: out.join("\n"), stderr: err.join("\n") };
}
