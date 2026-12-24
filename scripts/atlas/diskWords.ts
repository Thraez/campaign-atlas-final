/** Why a file couldn't be written, for the DM (R-97). */
import path from "node:path";

export function diskWords(e: unknown): string {
  const { code, path: file, message } = (e ?? {}) as NodeJS.ErrnoException;
  const name = file ? `"${path.basename(file).replace(/\.\d+\.tmp$|\.tmp$/, "")}"` : "a file";
  switch (code) {
    case "ENOSPC":
    case "EDQUOT":
      return "The disk is full. Make some room, then try again.";
    case "EPERM":
    case "EACCES":
    case "EBUSY":
      return `This computer doesn't let the editor write ${name}. It may be open in another program or read-only. Close or unlock it, then try again.`;
    case "EROFS":
      return "The disk can only be read, not written.";
    case "EEXIST":
    case "ENOTDIR":
      return `There is a file named ${name} where a folder should be. Move it away, then try again.`;
    default:
      return message ?? String(e);
  }
}
