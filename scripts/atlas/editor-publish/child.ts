/**
 * One child process of a job: Node itself (no `npx`, no shell), so the process
 * we stop is the one that works and none is left behind on Windows.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { CAMPAIGN_PUBLIC_DIR_ENV } from "../campaignSitePublicDir";
import { TEST_WORLD_ENV } from "../liveContent";

/** Thrown where a job notices the DM stopped it. */
export class Stopped extends Error {
  constructor() {
    super("stopped");
  }
}

export interface ChildResult {
  code: number;
  /** The last lines it printed, both streams. */
  lines: string[];
}

export interface ChildOptions {
  cwd: string;
  signal: AbortSignal;
  /** Overrides; `undefined` removes the variable. */
  env?: Record<string, string | undefined>;
  /** Open a message channel and hand on what the child sends. */
  onMessage?: (m: unknown) => void;
}

export type RunChild = (argv: string[], o: ChildOptions) => Promise<ChildResult>;

const KEEP_LINES = 2000;

/**
 * This process's environment without what the dev server set for itself: with
 * them a player build would be a development or an editor build.
 */
export function childEnv(over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  const mine = {
    NODE_ENV: undefined,
    VITE_USER_NODE_ENV: undefined,
    INCLUDE_EDITOR: undefined,
    ATLAS_BASE: undefined,
    [CAMPAIGN_PUBLIC_DIR_ENV]: undefined,
    [TEST_WORLD_ENV]: undefined,
    ...over,
  };
  for (const [k, v] of Object.entries(mine)) {
    if (v === undefined) delete env[k];
    else env[k] = v;
  }
  return env;
}

const running = new Set<ChildProcess>();
// The dev server is closing: nothing it started goes on without it.
process.on("exit", () => {
  for (const c of running) c.kill();
});

/** Run Node with `argv`. Rejects with `Stopped` once the child has ended after a stop. */
export const runChild: RunChild = (argv, { cwd, signal, env, onMessage }) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Stopped());
    const child = spawn(process.execPath, argv, {
      cwd,
      env: childEnv(env),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe", ...(onMessage ? (["ipc"] as const) : [])],
    });
    running.add(child);
    const lines: string[] = [];
    for (const stream of [child.stdout!, child.stderr!]) {
      let rest = "";
      stream.setEncoding("utf8");
      stream.on("data", (text: string) => {
        const parts = (rest + text).split(/\r?\n/);
        rest = parts.pop()!;
        lines.push(...parts);
        if (lines.length > KEEP_LINES) lines.splice(0, lines.length - KEEP_LINES);
      });
      stream.on("end", () => {
        if (rest) lines.push(rest);
      });
    }
    if (onMessage) child.on("message", onMessage);
    const stop = () => child.kill();
    signal.addEventListener("abort", stop, { once: true });
    const over = () => {
      running.delete(child);
      signal.removeEventListener("abort", stop);
    };
    child.once("error", (e) => {
      over();
      reject(e);
    });
    child.once("close", (code) => {
      over();
      if (signal.aborted) reject(new Stopped());
      else resolve({ code: code ?? 1, lines });
    });
  });
