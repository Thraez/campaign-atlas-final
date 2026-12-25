/**
 * A repository whose `main` is published to a bare remote on disk. Making one
 * takes a dozen git processes, so a test file makes it once and gives each test
 * a copy of its own.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Where the remote of the copy in `root` is. */
export const bareOf = (root: string) => `${root}.bare`;

const inConfig = (dir: string) => dir.split(path.sep).join("/");

/** Git's own clean-up is a process more after each commit and fetch, for a repo that lives a second. */
const NO_UPKEEP = "[gc]\n\tauto = 0\n[maintenance]\n\tauto = false\n[receive]\n\tautogc = false\n";
/** Git makes no commit without a name, and a computer that builds has none. */
const NAME = "[user]\n\temail = test@example.com\n\tname = Test\n";
const DM = NAME + "[core]\n\tautocrlf = false\n" + NO_UPKEEP;

/** `fill` writes the files of the first commit. */
export function publishedRepo(fill: (root: string) => void) {
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "published-repo-")));
  const from = path.join(box, "repo");
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });
  fs.mkdirSync(from);
  fs.mkdirSync(bareOf(from));
  fill(from);
  git(bareOf(from), "init", "--quiet", "--bare", "--template=");
  git(from, "init", "--quiet", "--template=", "-b", "main");
  fs.mkdirSync(path.join(from, ".git/hooks"));
  fs.appendFileSync(path.join(from, ".git/config"), DM);
  fs.appendFileSync(path.join(bareOf(from), "config"), NAME + NO_UPKEEP);
  git(from, "remote", "add", "origin", inConfig(bareOf(from)));
  git(from, "add", ".");
  git(from, "commit", "--quiet", "-m", "start");
  git(from, "push", "--quiet", "origin", "main");
  // One pack each, so a copy is a few files.
  for (const d of [from, bareOf(from)]) git(d, "gc", "--quiet");

  return {
    /**
     * Make `root` such a repository. It may hold the files already; what it
     * has beside or instead of them is published too.
     */
    copyTo(root: string) {
      const copy = { recursive: true, preserveTimestamps: true };
      if (fs.existsSync(root) && fs.readdirSync(root).length > 0) {
        fs.cpSync(path.join(from, ".git"), path.join(root, ".git"), copy);
      } else fs.cpSync(from, root, copy);
      fs.cpSync(bareOf(from), bareOf(root), copy);
      const config = path.join(root, ".git/config");
      const text = fs.readFileSync(config, "utf8");
      const old = inConfig(bareOf(from));
      if (!text.includes(old)) throw new Error("the copy would still push to the first one");
      fs.writeFileSync(config, text.replace(old, inConfig(bareOf(root))));
      // This also tells git's index about the copied files.
      if (git(root, "status", "--porcelain") === "") return;
      git(root, "add", ".");
      git(root, "commit", "--quiet", "-m", "more");
      git(root, "push", "--quiet", "origin", "main");
    },
    remove: () => fs.rmSync(box, { recursive: true, force: true, maxRetries: 5 }),
  };
}
