/** Git for the publish: no shell, no prompt, and never a force. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { childEnv } from "./child";

export type GitResult = { ok: true; out: string } | { ok: false; error: string };

/** Commits run the repo's own checks, which can take minutes. */
const TIMEOUT_MS = 10 * 60_000;

export function git(
  root: string,
  args: string[],
  { env = {}, timeout = TIMEOUT_MS }: { env?: Record<string, string>; timeout?: number } = {},
): Promise<GitResult> {
  return new Promise((resolve) => {
    execFile(
      "git",
      args,
      {
        cwd: root,
        env: childEnv({ GIT_TERMINAL_PROMPT: "0", ...env }),
        windowsHide: true,
        timeout,
        maxBuffer: 64 * 1024 * 1024,
      },
      (e, stdout, stderr) =>
        resolve(
          e
            ? { ok: false, error: stderr.trim() || stdout.trim() || e.message }
            : { ok: true, out: stdout.trim() },
        ),
    );
  });
}

/** Players get what is on this branch: merging into it publishes. */
export const PUBLISHED = "refs/remotes/origin/main";

/** Learn what is published now. Not being able to is not a failure here. */
export const fetchPublished = (root: string) =>
  git(root, ["fetch", "--quiet", "origin", `+refs/heads/main:${PUBLISHED}`], { timeout: 60_000 });

/** Whether `root` is the top of a git checkout. */
export async function isRepo(root: string): Promise<boolean> {
  const top = await git(root, ["rev-parse", "--show-toplevel"]);
  return top.ok && path.resolve(fs.realpathSync(top.out)) === path.resolve(fs.realpathSync(root));
}
