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
            ? {
                ok: false,
                error: [stderr.trim() || stdout.trim() || e.message, e.killed && "git timed out"]
                  .filter(Boolean)
                  .join("\n"),
              }
            : { ok: true, out: stdout.trim() },
        ),
    );
  });
}

/** The files git keeps under these names, as text. Throws when one can't be read. */
export function readBlobs(root: string, shas: string[]): Promise<Map<string, string>> {
  if (shas.length === 0) return Promise.resolve(new Map());
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      ["cat-file", "--batch"],
      {
        cwd: root,
        env: childEnv(),
        windowsHide: true,
        timeout: TIMEOUT_MS,
        maxBuffer: Infinity,
        encoding: "buffer",
      },
      (e, out) => {
        if (e) return reject(e);
        const blobs = new Map<string, string>();
        // For each: "<sha> blob <size>", a line break, the bytes, a line break.
        let at = 0;
        for (const sha of shas) {
          const end = out.indexOf(10, at);
          const m = /^[0-9a-f]+ blob (\d+)$/.exec(out.toString("latin1", at, end));
          if (!m) return reject(new Error(`git can't read ${sha}`));
          const start = end + 1;
          at = start + Number(m[1]);
          blobs.set(sha, out.toString("utf8", start, at));
          at += 1;
        }
        resolve(blobs);
      },
    );
    // A git that ends early is told about above.
    child.stdin!.on("error", () => {});
    child.stdin!.end(shas.join("\n") + "\n");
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
