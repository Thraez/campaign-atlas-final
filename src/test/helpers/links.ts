/**
 * Links for tests that check a link is refused. Windows only lets an account
 * create symlinks with Developer Mode or admin rights, so a folder is linked
 * with a junction there (Node reports it as a symlink), and a test that needs
 * a link to a file runs only where this account can make one.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Whether this account can link to a file. Always true on macOS and Linux. */
export const CAN_LINK_FILES: boolean = (() => {
  if (process.platform !== "win32") return true;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-link-probe-"));
  try {
    fs.writeFileSync(path.join(dir, "a"), "");
    fs.symlinkSync(path.join(dir, "a"), path.join(dir, "b"), "file");
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

/** Link `link` to the folder `target`. */
export function linkDir(target: string, link: string): void {
  fs.symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
}
