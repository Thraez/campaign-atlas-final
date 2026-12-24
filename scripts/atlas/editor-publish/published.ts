/**
 * The player builds of what is published now, to compare with: the content
 * folder as `origin/main` holds it, built like any other. Kept by the folder's
 * git tree, so it is built once per publish.
 *
 * When `main` has atlas changes this copy lacks, the version this copy started
 * from is compared with instead: merging keeps what is only on `main`, so it
 * must not be listed as gone.
 */
import fs from "node:fs";
import path from "node:path";
import type { PlayerAtlas } from "../../../src/atlas/publish/campaignChanges";
import { campaignStoreDir } from "../build/campaignStore";
import { toolArgv } from "../publishPlan";
import { runChild, type RunChild } from "./child";
import { configPathOf, contentFolder, type Content } from "./content";
import { fetchPublished, git, isRepo, PUBLISHED } from "./git";

export type Published =
  /** The dir holding each campaign's store; null when nothing is published yet. */
  /** `behind`: this copy lacks atlas changes that are published already. */
  { ok: true; stores: string | null; behind?: true } | { ok: false; why: string };

export async function publishedStores(
  content: Content,
  dir: string,
  signal: AbortSignal,
  run: RunChild = runChild,
): Promise<Published> {
  const { root, cfg } = content;
  const folder = contentFolder(root, cfg);
  if (!(await isRepo(root))) return { ok: false, why: "This folder isn't a git repository." };
  await fetchPublished(root);
  if (!(await git(root, ["rev-parse", "--verify", "--quiet", PUBLISHED])).ok) {
    return { ok: false, why: "The published version can't be read. Is there a connection?" };
  }
  const base = await git(root, ["merge-base", "HEAD", PUBLISHED]);
  const lacks =
    base.ok && !(await git(root, ["diff", "--quiet", base.out, PUBLISHED, "--", folder])).ok;
  const from = lacks ? base.out : PUBLISHED;
  const behind = lacks ? { behind: true as const } : {};
  const tree = await git(root, ["rev-parse", "--verify", "--quiet", `${from}:${folder}`]);
  if (!tree.ok) return { ok: true, stores: null, ...behind };

  const own = path.join(dir, "published");
  const at = path.join(own, tree.out);
  const stores = path.join(at, "stores");
  if (fs.existsSync(path.join(at, "done"))) return { ok: true, stores, ...behind };
  fs.rmSync(own, { recursive: true, force: true });
  fs.mkdirSync(at, { recursive: true });
  // Through an index of its own, so the DM's staged files stay as they are.
  const index = { env: { GIT_INDEX_FILE: path.join(at, "index") } };
  // Git reads forward slashes only here.
  const files = path.join(at, "content").split(path.sep).join("/");
  const read = await git(root, ["read-tree", tree.out], index);
  const wrote = await git(root, ["checkout-index", "-a", `--prefix=${files}/`], index);
  if (!read.ok || !wrote.ok) return { ok: false, why: "The published version can't be read." };
  const config = JSON.parse(fs.readFileSync(configPathOf(root), "utf8")) as object;
  const file = path.join(at, "config.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ ...config, contentRoot: "content", outputDir: "stores" }),
  );
  const args = ["--player", "--strict", "--config", file, "--out", stores];
  const { code } = await run(toolArgv(["tsx", "scripts/build-atlas.ts", ...args], root), {
    cwd: root,
    signal,
  });
  if (code !== 0) return { ok: false, why: "The published version doesn't build any more." };
  fs.writeFileSync(path.join(at, "done"), "");
  return { ok: true, stores, ...behind };
}

/** A campaign's player atlas in a dir of stores, or null when it has none. */
export function readStore(stores: string | null, campaign: string): PlayerAtlas | null {
  const file = stores && path.join(campaignStoreDir(stores, campaign), "atlas.json");
  if (!file || !fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as PlayerAtlas;
}
