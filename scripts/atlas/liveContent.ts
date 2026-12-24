/**
 * Which content the editors work on (R-67). `atlas.config.json` names the live
 * content. While that is schema v1 the old editor owns it and the new one
 * works on the test world; once it is v2 the new editor owns it, `/atlas/edit`
 * opens it, and the old editor's writes are refused. The switch is therefore
 * a change of content, and going back is the same change undone.
 *
 * Node builtins only: `vite.config.ts` loads it.
 */
import fs from "node:fs";
import path from "node:path";

export const LIVE_CONFIG = "atlas.config.json";
export const TEST_WORLD_CONFIG = "atlas.next.config.json";
/** Set to 1 by `npm run dev:test-world`: the new editor opens the test world whatever is live. */
export const TEST_WORLD_ENV = "ATLAS_TEST_WORLD";

/** Whether the live content is schema v2. False when its config can't be read. */
export function liveContentIsV2(root: string): boolean {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(root, LIVE_CONFIG), "utf8")) as {
      contentRoot?: unknown;
    };
    return (
      typeof cfg.contentRoot === "string" &&
      fs.existsSync(path.resolve(root, cfg.contentRoot, "_atlas", "atlas.yaml"))
    );
  } catch {
    return false;
  }
}

/** The config the new editor and its canvas read: the live one once it is v2. */
export const editorConfigFile = (root: string): string =>
  liveContentIsV2(root) && process.env[TEST_WORLD_ENV] !== "1" ? LIVE_CONFIG : TEST_WORLD_CONFIG;
