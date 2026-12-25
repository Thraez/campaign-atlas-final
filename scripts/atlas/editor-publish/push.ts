/**
 * "Send to GitHub" (E12), on the DM's click only: the content
 * folder and nothing else, committed on a `publish/` branch and pushed there.
 * Never to `main` and never with force: merging the pull request publishes.
 *
 * It refuses when the check isn't green for what is on disk, and when the
 * branch would carry anything that isn't content. The commit runs the repo's
 * own hooks. A push that fails can be tried again: the commit is kept. A commit
 * that turns out to hold anything but the checked content is undone.
 */
import { contentFilter } from "../../../src/atlas/content/scanContentFolder";
import type { PushResult } from "../../../src/editor/publish/types";
import { siteDigest } from "../scansStamp";
import { classifyGitFailure } from "../gitFailure";
import { contentFolder } from "./content";
import { readEditorConfig } from "../editor-routes/contentRoot";
import { notChecked } from "./check";
import { fetchPublished, git, isRepo, PUBLISHED, type GitResult } from "./git";
import { EVERY_COMMIT, nothingPrivate } from "./history";
import { JobFailure, type JobControl } from "./jobs";

export const PUBLISH_BRANCH = /^publish\/[A-Za-z0-9-]+$/;

export const PUSH_STEPS = {
  look: "Look at what will be sent",
  commit: "Save this version. That can take a few minutes",
  push: "Send it to GitHub",
};

const FAILED: Record<ReturnType<typeof classifyGitFailure>, string> = {
  offline: "GitHub can't be reached. Nothing is lost: try again when you are online.",
  auth: "GitHub didn't accept your sign-in. Sign in to git on this computer, then try again.",
  behind:
    "Nothing was sent this time. The branch on GitHub has changes that this computer doesn't have. Get that branch, named below, with git first. Then check and send again.",
  conflict: "The same lines were changed in two places. Choose which to keep in git first.",
  locked:
    "Git is busy, or was cut off before and left a lock file. Close other programs that use git, wait a minute and try again. If you see this again, delete the lock file named below, then try again. Your atlas is not in that file.",
  refused: "GitHub refused it and says why below. Nothing is lost. Solve that, then try again.",
  unknown: "Git stopped with an error. What it said is below.",
};

const refuse = (message: string, detail?: string): never => {
  throw new JobFailure([{ message, detail }]);
};

function need(r: GitResult): string {
  if (r.ok === false) return refuse(FAILED[classifyGitFailure(r.error)], r.error.slice(-1500));
  return r.out;
}

/** The players' keys, and any copy of that file: git ignores them, but keeps following a file it knew before. */
const KEYS = ":(top,icase,glob)**/_dm/**/*character-keys*";
/** What the build reads, so what players would miss if git left it out. */
const READ_BY_BUILD = /\.(md|ya?ml|png|jpe?g|webp|gif|svg|ogg|mp3|m4a|wav)"?$/i;

/** Refuse when a commit since `base`, or what they come to, holds more than the content. */
async function onlyContent(root: string, base: string, folder: string): Promise<void> {
  const outside = ["--name-only", "--", ".", `:(exclude)${folder}`];
  // Every commit that isn't on main yet, and what they come to (a merge may add its own).
  const others = [
    need(await git(root, [...EVERY_COMMIT, "--format=", `${base}..HEAD`, ...outside])),
    need(await git(root, ["diff", base, "HEAD", ...outside])),
  ]
    .join("\n")
    .trim();
  if (others) {
    refuse(
      "This folder also has saved versions (commits) with changes outside the atlas that aren't on main on GitHub yet. Publishing sends only the atlas. Put those on main first, or switch back to main.",
      [...new Set(others.split(/\n+/))].slice(0, 20).join("\n"),
    );
  }
  const keys = ["--format=%h", "--name-only", `${base}..HEAD`, "--", KEYS];
  if (need(await git(root, [...EVERY_COMMIT, ...keys]))) {
    refuse(
      "The players' keys were saved in a version that would be sent along. They must stay on this computer, so nothing was sent. In git, make a new branch from main without that file.",
    );
  }
}

/** Refuse what git would send differently from what the check read. */
async function asChecked(root: string, folder: string): Promise<void> {
  if (need(await git(root, ["ls-files", "--", KEYS]))) {
    refuse(
      "The file with the players' keys would be sent along. Tell git to stop tracking that file first.",
    );
  }
  // "H 100644 ...": a plain file git looks at. Not told to skip it, not a repository inside this one.
  const odd = need(await git(root, ["ls-files", "-v", "-s", "--", folder]))
    .split("\n")
    .filter((l) => l && !/^H 100/.test(l));
  if (odd.length > 0) {
    refuse(
      "Git would send these files differently from how they are here, so players would get something nobody checked.",
      odd
        .slice(0, 20)
        .map((l) => l.slice(l.indexOf("\t") + 1))
        .join("\n"),
    );
  }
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
  if (!(await isRepo(root)))
    refuse("This folder isn't set up with git, so nothing can be sent from it.");
  for (const f of ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD"]) {
    if ((await git(root, ["rev-parse", "--verify", "--quiet", f])).ok) {
      refuse("A merge or rebase was started in git and isn't finished. Finish or cancel it first.");
    }
  }
  need(await fetchPublished(root));
  const address = await git(root, ["remote", "get-url", "origin"]);
  const remote = address.ok ? address.out : "";

  const base = need(await git(root, ["merge-base", "HEAD", PUBLISHED]));
  await onlyContent(root, base, folder);
  await nothingPrivate(root, base, folder, cfg.contentRoot);
  const status = ["status", "--porcelain", "--untracked-files=all", "--", folder];
  const dirty = need(await git(root, status));
  // Folders the build passes over, such as `_dm/` with the players' keys, may be left out.
  const inBuild = contentFilter({ include: [], exclude: cfg.exclude });
  const ignored = need(await git(root, [...status.slice(0, 3), "--ignored", "--", folder]))
    .split("\n")
    .filter((l) => l.startsWith("!! ") && READ_BY_BUILD.test(l))
    .map((l) => l.slice(3).replace(/^"/, ""))
    .filter((f) => inBuild(f.slice(folder.length + 1)));
  if (ignored.length > 0) {
    refuse(
      "Git skips these files, so players would never get them. Give the file or its folder another name.",
      ignored.slice(0, 20).join("\n"),
    );
  }
  const merged = (await git(root, ["merge-base", "--is-ancestor", "HEAD", PUBLISHED])).ok;
  const same = (await git(root, ["diff", "--quiet", PUBLISHED, "HEAD", "--", folder])).ok;
  if (!dirty && (merged || same)) {
    c.job.push = { branch: "", sent: false, compareUrl: null, sendUrl: sendUrl(remote) };
    return;
  }

  c.step(PUSH_STEPS.commit);
  if (dirty) need(await git(root, ["add", "--", folder]));
  await asChecked(root, folder);
  const start = need(await git(root, ["rev-parse", "HEAD"]));
  const current = await git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  let branch = current.ok ? current.out : "";
  const isNew = !PUBLISH_BRANCH.test(branch) || merged;
  if (isNew) {
    branch = `publish/${now.toISOString().slice(0, 19).replace("T", "-").replace(/:/g, "")}`;
    need(await git(root, ["switch", "--quiet", "-c", branch]));
  }
  try {
    if (dirty) {
      // The path again: whatever else is staged stays out of it.
      const commit = ["commit", "--quiet", "-m", "Update the atlas content", "--", folder];
      const made = await git(root, commit);
      if (made.ok === false) {
        if (classifyGitFailure(made.error) === "locked") need(made);
        // Not `classifyGitFailure`: these are mostly the words of the repo's own checks.
        refuse(
          "This version couldn't be saved, so nothing was sent. One of the project's own checks may have refused it. What it said is below.",
          made.error.slice(-1500),
        );
      }
    }
    // A hook may have put more into the commit.
    await onlyContent(root, base, folder);
    await nothingPrivate(root, start, folder, cfg.contentRoot);
    await asChecked(root, folder);
    if (need(await git(root, status)) || siteDigest(cfg.contentRoot) !== checked) {
      refuse("The atlas changed while it was being saved, so nothing was sent. Check it again.");
    }
  } catch (e) {
    // Undo the commit, or the next push would send it along. The files stay as they are.
    await git(root, ["reset", "--quiet", "--soft", start]);
    if (isNew) {
      await git(root, ["switch", "--quiet", ...(current.ok ? [current.out] : ["--detach"])]);
      await git(root, ["branch", "--quiet", "-D", branch]);
    }
    throw e;
  }

  c.step(PUSH_STEPS.push);
  need(
    await git(root, ["push", "--quiet", "--no-follow-tags", "origin", `HEAD:refs/heads/${branch}`]),
  );
  const result: PushResult = {
    branch,
    sent: true,
    compareUrl: compareUrl(remote, branch),
    sendUrl: sendUrl(remote),
  };
  c.job.push = result;
}
