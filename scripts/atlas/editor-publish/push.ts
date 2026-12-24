/**
 * "Commit and push for publishing" (E12), on the DM's click only: the content
 * folder and nothing else, committed on a `publish/` branch and pushed there.
 * Never to `main` and never with force: merging the pull request publishes.
 *
 * It refuses when the check isn't green for what is on disk, and when the
 * branch would carry anything that isn't content. The commit runs the repo's
 * own hooks. A push that fails can be tried again: the commit is kept.
 */
import type { PushResult } from "../../../src/editor/publish/types";
import { siteDigest } from "../scansStamp";
import { classifyGitFailure } from "../gitFailure";
import { contentFolder } from "./content";
import { readEditorConfig } from "../editor-routes/contentRoot";
import { notChecked } from "./check";
import { fetchPublished, git, isRepo, PUBLISHED, type GitResult } from "./git";
import { JobFailure, type JobControl } from "./jobs";

export const PUBLISH_BRANCH = /^publish\/[A-Za-z0-9-]+$/;

export const PUSH_STEPS = {
  look: "Look at what will be sent",
  commit: "Save the atlas as a commit. The repo's own checks can take a few minutes",
  push: "Send it to GitHub",
};

const FAILED: Record<ReturnType<typeof classifyGitFailure>, string> = {
  offline: "GitHub can't be reached. Your commit is kept: try again when you are online.",
  auth: "GitHub didn't accept your sign-in. Sign in to git on this computer, then try again.",
  behind: "The branch on GitHub has something this computer doesn't. Fetch it in git first.",
  conflict: "Git found a conflict. Sort that out in git first.",
  unknown: "Git couldn't do it.",
};

const refuse = (message: string, detail?: string): never => {
  throw new JobFailure([{ message, detail }]);
};

function need(r: GitResult): string {
  if (r.ok === false) return refuse(FAILED[classifyGitFailure(r.error)], r.error.slice(-1500));
  return r.out;
}

/** The repo's page on GitHub, from the remote's address; null when it isn't there. */
function repoUrl(remote: string): string | null {
  const m =
    /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
      remote.trim(),
    );
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

/** GitHub's "open a pull request" page for `branch`. */
export function compareUrl(remote: string, branch: string): string | null {
  const repo = repoUrl(remote);
  return repo && `${repo}/compare/main...${branch}?expand=1`;
}

/** GitHub's page of "Send a private site" (ADR-0007). */
export function sendUrl(remote: string): string | null {
  const repo = repoUrl(remote);
  return repo && `${repo}/actions/workflows/deploy-private.yml`;
}

export async function commitAndPush(
  c: JobControl,
  root: string,
  { now = new Date(), problem = notChecked }: { now?: Date; problem?: typeof notChecked } = {},
): Promise<void> {
  c.plan(Object.values(PUSH_STEPS));
  c.step(PUSH_STEPS.look);
  const cfg = readEditorConfig(root);
  const why = problem(root, cfg.contentRoot);
  if (why) refuse(why);
  const checked = siteDigest(cfg.contentRoot);
  const folder = contentFolder(root, cfg);
  if (!(await isRepo(root))) refuse("This folder isn't a git repository, so it can't be sent.");
  for (const f of ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD"]) {
    if ((await git(root, ["rev-parse", "--verify", "--quiet", f])).ok) {
      refuse("Git is in the middle of a merge or rebase. Finish that first.");
    }
  }
  need(await fetchPublished(root));
  const address = await git(root, ["remote", "get-url", "origin"]);
  const remote = address.ok ? address.out : "";

  const base = need(await git(root, ["merge-base", "HEAD", PUBLISHED]));
  // Every commit that isn't on main yet, and what they come to (a merge may add its own).
  const outside = ["--name-only", "--", ".", `:(exclude)${folder}`];
  const others = [
    need(await git(root, ["log", "--format=", `${base}..HEAD`, ...outside])),
    need(await git(root, ["diff", base, "HEAD", ...outside])),
  ]
    .join("\n")
    .trim();
  if (others) {
    refuse(
      "This copy of the repo has other changes that aren't on main yet. Publishing sends the atlas only. Get those onto main first, or go back to main.",
      [...new Set(others.split(/\n+/))].slice(0, 20).join("\n"),
    );
  }
  const dirty = need(
    await git(root, ["status", "--porcelain", "--untracked-files=all", "--", folder]),
  );
  if (!dirty && (await git(root, ["diff", "--quiet", PUBLISHED, "HEAD", "--", folder])).ok) {
    c.job.push = { branch: "", sent: false, compareUrl: null, sendUrl: sendUrl(remote) };
    return;
  }

  c.step(PUSH_STEPS.commit);
  const current = await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const merged = (await git(root, ["merge-base", "--is-ancestor", "HEAD", PUBLISHED])).ok;
  let branch = current.ok ? current.out : "";
  if (!PUBLISH_BRANCH.test(branch) || merged) {
    branch = `publish/${now.toISOString().slice(0, 19).replace("T", "-").replace(/:/g, "")}`;
    need(await git(root, ["switch", "--quiet", "-c", branch]));
  }
  if (dirty) {
    need(await git(root, ["add", "--", folder]));
    // The path again: whatever else is staged stays out of it.
    need(await git(root, ["commit", "--quiet", "-m", "Update the atlas content", "--", folder]));
  }
  const rest = need(
    await git(root, ["status", "--porcelain", "--untracked-files=all", "--", folder]),
  );
  if (rest || siteDigest(cfg.contentRoot) !== checked) {
    refuse("The atlas changed while it was being saved, so nothing was sent. Check it again.");
  }

  c.step(PUSH_STEPS.push);
  need(await git(root, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]));
  const result: PushResult = {
    branch,
    sent: true,
    compareUrl: compareUrl(remote, branch),
    sendUrl: sendUrl(remote),
  };
  c.job.push = result;
}
