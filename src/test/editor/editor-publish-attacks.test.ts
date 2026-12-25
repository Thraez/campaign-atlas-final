// @vitest-environment node
/**
 * What "Send to GitHub" must never do, tried on a real
 * repository with a bare remote on disk (review of phase 6).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { __resetBuildLockForTests } from "../../../scripts/atlas/buildLock";
import {
  __resetJobsForTests,
  startJob,
  type JobControl,
} from "../../../scripts/atlas/editor-publish/jobs";
import { commitAndPush, PUSH_STEPS } from "../../../scripts/atlas/editor-publish/push";
import { classifyGitFailure } from "../../../scripts/atlas/gitFailure";
import { bareOf, publishedRepo } from "../helpers/publishedRepo";

const REPO = process.cwd();
const NOTE = "content-next/quessaly/places/oskmark.md";
const BRANCH = "publish/2026-12-23-101112";
let root: string;
let bare: string;

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
const onRemote = (...args: string[]) =>
  execFileSync("git", ["-C", bare, ...args], { encoding: "utf8", stdio: "pipe" }).trim();
const put = (rel: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const edit = (text: string) => fs.appendFileSync(path.join(root, NOTE), text);
const hook = (name: string, lines: string) =>
  fs.writeFileSync(path.join(root, ".git/hooks", name), `#!/bin/sh\n${lines}\n`, { mode: 0o755 });

/** The push job; `atStep` runs as a step starts. */
async function push(atStep: (label: string) => void = () => {}) {
  const job = startJob("push", (c) => {
    const control: JobControl = {
      ...c,
      step(label) {
        c.step(label);
        atStep(label);
      },
    };
    return commitAndPush(control, root, {
      now: new Date("2026-12-23T10:11:12Z"),
      problem: () => null,
    });
  });
  while (job.state === "running") await new Promise((r) => setTimeout(r, 5));
  await new Promise((r) => setTimeout(r, 0));
  return job;
}
const sentFiles = () => onRemote("diff", "--name-only", "main", BRANCH).split("\n").sort();
const remoteBranches = () => onRemote("for-each-ref", "--format=%(refname)");

let start: ReturnType<typeof publishedRepo>;
beforeAll(() => {
  start = publishedRepo((dir) => {
    fs.cpSync(path.join(REPO, "content-next"), path.join(dir, "content-next"), { recursive: true });
    for (const f of ["atlas.next.config.json", ".gitignore"]) {
      fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
    }
  });
});
afterAll(() => start.remove());
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "publish attack ")));
  bare = bareOf(root);
  start.copyTo(root);
});
afterEach(async () => {
  await __resetJobsForTests();
  __resetBuildLockForTests();
  for (const d of [root, bare]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
});

describe("only the checked content is sent", () => {
  it("sends nothing when a hook puts another file into the commit", async () => {
    put("src/private.ts", "// not for sending");
    hook("pre-commit", "git add src/private.ts");
    edit("\nMore.\n");
    const job = await push();
    expect(remoteBranches()).toBe("refs/heads/main");
    expect(job.state).toBe("failed");
  });

  it("never sends what was in the atlas for a moment after the check", async () => {
    edit("\nChecked.\n");
    const before = fs.readFileSync(path.join(root, NOTE), "utf8");
    const first = await push((l) => l === PUSH_STEPS.commit && edit("\nNot checked.\n"));
    expect(first.state).toBe("failed");
    expect(remoteBranches()).toBe("refs/heads/main");
    expect(git("branch", "--show-current")).toBe("main");
    fs.writeFileSync(path.join(root, NOTE), before);
    expect((await push()).push!.sent).toBe(true);
    expect(onRemote("log", "-p", `main..${BRANCH}`)).not.toContain("Not checked.");
  });

  it("refuses when git leaves out a note the check read", async () => {
    put("content-next/quessaly/logs/voyage.md", "---\ntitle: Voyage\n---\n");
    edit("\nMore.\n");
    const job = await push();
    expect(remoteBranches()).toBe("refs/heads/main");
    expect(job.findings[0].detail).toMatch(/logs\/voyage\.md/);
  });

  it("refuses when git is told to look past a changed note", async () => {
    git("update-index", "--skip-worktree", NOTE);
    edit("\nMore.\n");
    put("content-next/quessaly/new.md", "---\ntitle: New\n---\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it("refuses a folder that is a repository of its own", async () => {
    put("content-next/quessaly/inner/a.md", "---\ntitle: A\n---\n");
    execFileSync("git", ["init", "--quiet"], {
      cwd: path.join(root, "content-next/quessaly/inner"),
    });
    const g = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.c", ...a], {
        cwd: path.join(root, "content-next/quessaly/inner"),
        stdio: "pipe",
      });
    g("add", ".");
    g("commit", "-m", "x");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  // The file itself, Windows' own name for a copy, a backup, and one in a folder of its own.
  // One sending push serves all four (R-94). Each then needs a push of its own while git follows
  // it: the refusal names no file, so one push could not tell which of them it missed.
  it("never sends the players' keys or a copy, also when git already follows one (R-88)", async () => {
    const copies = [
      "character-keys.yaml",
      "character-keys - Copy.yaml",
      "character-keys.bak.yaml",
      "old/Character-Keys.yaml",
    ].map((name) => `content-next/quessaly/_dm/${name}`);
    for (const copy of copies) put(copy, "Gilda: first-key\n");
    // Git leaves every one of them alone; what it would take is listed here by name.
    expect(git("status", "--porcelain", "--untracked-files=all")).toBe("");
    edit("\nMore.\n");
    expect((await push()).push!.sent).toBe(true);
    expect(sentFiles()).toEqual([NOTE]);
    const missed: string[] = [];
    for (const copy of copies) {
      git("add", "--force", copy);
      const said = (await push()).findings[0]?.message ?? "sent";
      if (!said.startsWith("The file with the players' keys would be sent along"))
        missed.push(copy);
      git("reset", "--quiet", "--", copy);
    }
    expect(missed).toEqual([]);
    expect(onRemote("log", "--all", "--name-only")).not.toMatch(/character-keys/i);
  });

  // Committed and removed again: only the commits in between still hold it.
  const comeAndGo = (rel: string) => {
    put(rel, "Gilda: first-key\n");
    git("add", "--force", rel);
    git("commit", "--quiet", "-m", "add");
    git("rm", "--quiet", "--cached", rel);
    git("commit", "--quiet", "-m", "remove");
    fs.rmSync(path.join(root, rel));
  };
  const KEYS = "content-next/quessaly/_dm/character-keys.yaml";

  it("never sends a player's key, whatever file it is in (R-88)", async () => {
    put(KEYS, "Gilda: k3y-of-gilda\n");
    put("content-next/quessaly/_dm/keys for the table.txt", "Gilda has k3y-of-gilda\n");
    edit("\nMore.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(job.findings[0].detail).toBe("content-next/quessaly/_dm/keys for the table.txt");
    expect(JSON.stringify(job.findings)).not.toContain("k3y-of-gilda");
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it("leaves out a file that was still being written (R-88)", async () => {
    put("content-next/quessaly/_atlas/world.yaml.4242.tmp", "half");
    edit("\nMore.\n");
    expect((await push()).push!.sent).toBe(true);
    expect(sentFiles()).toEqual([NOTE]);
  });

  describe("a note from the vault in an earlier commit (R-88)", () => {
    const VAULT = "content-next/quessaly/places/from the vault.md";
    const MARKED = "---\ntitle: Vault\natlas:\n  source: vault\n---\nOnly in the vault.\n";
    const comeAndGone = (text = MARKED) => {
      put(VAULT, text);
      git("add", VAULT);
      git("commit", "--quiet", "-m", "add");
      git("rm", "--quiet", VAULT);
      git("commit", "--quiet", "-m", "remove");
    };

    it("is not sent while hosting is public, also from a branch that was merged in", async () => {
      git("switch", "--quiet", "-c", "side");
      comeAndGone();
      git("switch", "--quiet", "main");
      edit("\nMore.\n");
      git("commit", "--quiet", "-am", "more");
      git("merge", "--quiet", "--no-edit", "side");
      const job = await push();
      expect(job.state).toBe("failed");
      expect(job.findings[0].detail).toBe(VAULT);
      expect(remoteBranches()).toBe("refs/heads/main");
    });

    it.each([
      ["a git merge", "<<<<<<< HEAD\nOne.\n=======\nTwo.\n>>>>>>> other\n"],
      ["zeros", "\0".repeat(20)],
    ])("is not sent with %s in it either (R-97)", async (_, damage) => {
      comeAndGone(MARKED + damage);
      edit("\nMore.\n");
      const job = await push();
      expect(job.state).toBe("failed");
      expect(job.findings[0].detail).toBe(VAULT);
      expect(remoteBranches()).toBe("refs/heads/main");
    });

    it("may be sent once hosting is private", async () => {
      const config = path.join(root, "atlas.next.config.json");
      const cfg = JSON.parse(fs.readFileSync(config, "utf8"));
      fs.writeFileSync(config, JSON.stringify({ ...cfg, hosting: "private" }));
      git("commit", "--quiet", "-am", "private");
      git("push", "--quiet", "origin", "main");
      comeAndGone();
      edit("\nMore.\n");
      expect((await push()).push!.sent).toBe(true);
    });
  });

  it.each([KEYS, "src/private.ts"])("sees %s in an earlier commit", async (rel) => {
    comeAndGo(rel);
    edit("\nMore.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    if (rel !== KEYS) expect(job.findings[0]).toMatchObject({ detail: rel });
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it.each([KEYS, "src/private.ts"])("sees %s on a branch that was merged in", async (rel) => {
    git("switch", "--quiet", "-c", "side");
    comeAndGo(rel);
    git("switch", "--quiet", "main");
    edit("\nMore.\n");
    git("commit", "--quiet", "-am", "more");
    git("merge", "--quiet", "--no-edit", "side");
    expect((await push()).state).toBe("failed");
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it("still sends when main's own other changes were merged in", async () => {
    git("switch", "--quiet", "-c", "publish/mine");
    edit("\nMore.\n");
    git("commit", "--quiet", "-am", "more");
    git("switch", "--quiet", "main");
    put("src/code.ts", "// on main");
    git("add", ".");
    git("commit", "--quiet", "-m", "code");
    git("push", "--quiet", "origin", "main");
    git("switch", "--quiet", "publish/mine");
    git("merge", "--quiet", "--no-edit", "main");
    const job = await push();
    expect(job.findings).toEqual([]);
    expect(job.push!.sent).toBe(true);
  });

  it("sends no tag along", async () => {
    git("config", "push.followTags", "true");
    edit("\nMore.\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "mine");
    git("tag", "-a", "-m", "the villain is the king", "private-note");
    expect((await push()).push!.sent).toBe(true);
    expect(remoteBranches()).toBe(`refs/heads/main\nrefs/heads/${BRANCH}`);
  });

  it("sees a file that only a merge brought in, also when it was taken back", async () => {
    git("switch", "--quiet", "-c", "side");
    edit("\nSide.\n");
    git("commit", "--quiet", "-am", "side");
    git("switch", "--quiet", "main");
    put("content-next/quessaly/new.md", "---\ntitle: New\n---\n");
    git("add", ".");
    git("commit", "--quiet", "-m", "new");
    git("merge", "--quiet", "--no-commit", "side");
    put("src/private.ts", "// not for sending");
    git("add", ".");
    git("commit", "--quiet", "-m", "merge");
    git("rm", "--quiet", "src/private.ts");
    git("commit", "--quiet", "-m", "back");
    edit("\nMore.\n");
    const job = await push();
    expect(job.findings[0]?.detail).toBe("src/private.ts");
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it("keeps to the content folder with odd names and files moved across its edge", async () => {
    git("mv", "atlas.next.config.json", "content-next/moved.json");
    put(
      "atlas.next.config.json",
      fs.readFileSync(path.join(root, "content-next/moved.json"), "utf8"),
    );
    fs.mkdirSync(path.join(root, "src"));
    git("mv", NOTE, "src/out.md");
    for (const n of ["-rf.md", "a b.md", "æ'é.md", "[x].md", "#(top)!.md"]) {
      put(`content-next/quessaly/${n}`, "---\ntitle: X\n---\n");
    }
    put(
      "content-next/quessaly/_drafts/logs/later.md",
      "Not in the build, so git may leave it out.",
    );
    const job = await push();
    expect(job.findings).toEqual([]);
    expect(sentFiles().every((f) => /^"?content-next\//.test(f))).toBe(true);
    expect(sentFiles()).toHaveLength(7);
  });
});

describe("what the DM is told", () => {
  it("has nothing to send when this computer is only behind", async () => {
    edit("\nMore.\n");
    git("commit", "--quiet", "-am", "more");
    git("push", "--quiet", "origin", "main");
    git("reset", "--quiet", "--hard", "HEAD~1");
    expect((await push()).push).toEqual({
      branch: "",
      sent: false,
      compareUrl: null,
      sendUrl: null,
    });
    expect(remoteBranches()).toBe("refs/heads/main");
  });

  it("calls a refused ssh key a sign-in, not a lost connection", () => {
    expect(
      classifyGitFailure(
        "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.",
      ),
    ).toBe("auth");
  });

  it("doesn't take the words of a failing check for a git conflict", async () => {
    hook("pre-commit", "echo 'FAIL world-yaml-conflict-recovers.test.tsx' >&2; exit 1");
    edit("\nMore.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(remoteBranches()).toBe("refs/heads/main");
    expect(job.findings[0].message).not.toMatch(/conflict/);
    expect(job.findings[0].detail).toMatch(/FAIL/);
    // Back where the DM was, so the next try starts clean.
    expect(git("branch", "--format=%(refname:short)")).toBe("main");
    expect(git("branch", "--show-current")).toBe("main");
  });

  it("never shows a password from the remote's address", async () => {
    git("remote", "set-url", "origin", "https://user:hunter2@127.0.0.1:1/o/r.git");
    edit("\nMore.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(JSON.stringify(job)).not.toContain("hunter2");
  });
});
