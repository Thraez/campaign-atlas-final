// @vitest-environment node
/**
 * "Commit and push for publishing" from a repository in an odd state: what
 * `runPublishPush.integration` showed for v1 and `editor-publish` doesn't show
 * for v2 (it has the scope, the check, the hook, other changes and no force).
 * A bare repository on disk plays GitHub.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { __resetJobsForTests, startJob } from "../../../scripts/atlas/editor-publish/jobs";
import { commitAndPush } from "../../../scripts/atlas/editor-publish/push";
import { scanProject, type ScanProject } from "./scanProject";

const BRANCH = "publish/2026-12-23-101112";
const NOTE = "content/vale/tollhouse.md";
let project: ScanProject;
let root: string;
let bare: string;

const run = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const git = (...args: string[]) => run(root, ...args);
const onRemote = (...args: string[]) => run(bare, ...args);
const change = (text: string) => fs.appendFileSync(path.join(root, NOTE), text);

async function push() {
  const job = startJob("push", (c) =>
    commitAndPush(c, root, { now: new Date("2026-12-23T10:11:12Z"), problem: () => null }),
  );
  while (job.state === "running") await new Promise((r) => setTimeout(r, 5));
  return job;
}

const CONFIG = `[user]
	email = test@example.com
	name = Test
[core]
	autocrlf = false
[remote "origin"]
	url = ../remote
	fetch = +refs/heads/*:refs/remotes/origin/*
`;

// One repository whose main is published; each test gets a copy of it and of its remote.
beforeAll(async () => {
  project = await scanProject({ build: false });
  root = path.join(project.root, "start", "repo");
  bare = path.join(project.root, "start", "remote");
  fs.cpSync(path.join(project.root, "content"), path.join(root, "content"), { recursive: true });
  fs.copyFileSync(project.config, path.join(root, "atlas.config.json"));
  // It keeps the players' keys out of git; a followed keys file is refused.
  fs.copyFileSync(".gitignore", path.join(root, ".gitignore"));
  fs.mkdirSync(bare);
  run(bare, "init", "--quiet", "--bare", "-b", "main");
  git("init", "--quiet", "-b", "main");
  fs.appendFileSync(path.join(root, ".git", "config"), CONFIG);
  git("add", ".");
  git("commit", "--quiet", "-m", "start");
  git("push", "--quiet", "origin", "main");
}, 60_000);
afterAll(() => project?.remove());

let copies = 0;
beforeEach(() => {
  const copy = path.join(project.root, `copy-${copies++}`);
  fs.cpSync(path.join(project.root, "start"), copy, { recursive: true });
  root = path.join(copy, "repo");
  bare = path.join(copy, "remote");
});
afterEach(() => __resetJobsForTests());

describe("publishing v2 content", () => {
  it("with no branch checked out, or a tag called main, still sends only its own branch", async () => {
    const main = onRemote("rev-parse", "main");
    git("tag", "main");
    git("checkout", "--quiet", "--detach");
    change("Late news.\n");
    const job = await push();
    expect(job.findings).toEqual([]);
    expect(job.push).toMatchObject({ branch: BRANCH, sent: true });
    expect(onRemote("rev-parse", `refs/heads/${BRANCH}`)).toBe(git("rev-parse", "HEAD"));
    expect(onRemote("rev-parse", "refs/heads/main")).toBe(main);
    expect(onRemote("for-each-ref", "--format=%(refname)").split("\n")).toEqual([
      "refs/heads/main",
      `refs/heads/${BRANCH}`,
    ]);
  });

  it("in the middle of a merge, refuses and commits nothing", async () => {
    const head = git("rev-parse", "HEAD");
    fs.writeFileSync(path.join(root, ".git", "MERGE_HEAD"), `${head}\n`);
    change("Late news.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(job.findings[0].message).toMatch(/middle of a merge/);
    expect(git("rev-parse", "HEAD")).toBe(head);
    expect(onRemote("branch", "--list")).toBe("* main");
  });

  it("sends nothing when the atlas changes while it is committed", async () => {
    // What was checked is not what the commit's own hook leaves behind.
    fs.writeFileSync(
      path.join(root, ".git/hooks/pre-commit"),
      `#!/bin/sh\necho "The keeper lies." >> ${NOTE}\ngit add ${NOTE}\n`,
      { mode: 0o755 },
    );
    change("Late news.\n");
    const job = await push();
    expect(job.state).toBe("failed");
    expect(job.findings[0].message).toMatch(/changed while it was being saved/);
    expect(onRemote("branch", "--list")).toBe("* main");
  });

  it("outside a git repository, refuses", async () => {
    fs.rmSync(path.join(root, ".git"), { recursive: true });
    const job = await push();
    expect(job.state).toBe("failed");
    expect(job.findings[0].message).toMatch(/isn't a git repository/);
  });
});
