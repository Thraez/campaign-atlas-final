/** Where the earlier versions of an atlas are kept, also when its own folder is gone. */
import fs from "node:fs";
import path from "node:path";

export const HISTORY_DIR = ".atlas-backups/editor-history";

/** `contentRoot`: absolute. */
export function historyDirOf(root: string, contentRoot: string): string {
  const real = fs.realpathSync(root);
  const from = contentRoot.startsWith(real + path.sep) ? real : path.resolve(root);
  const rel = path.relative(from, contentRoot);
  return path.join(root, ...HISTORY_DIR.split("/"), rel.split(path.sep).join("+"));
}

/** Whether an atlas in `contentRoot` was saved with the editor before. */
export function hadAtlas(root: string, contentRoot: string): boolean {
  const dir = path.join(historyDirOf(root, contentRoot), "versions");
  return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => f.endsWith(".json"));
}
