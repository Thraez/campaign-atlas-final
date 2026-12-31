/**
 * How the table hears that the content changed (R-123, part 5): from every editor route that can
 * write, and from the content folder itself, for edits from outside. It says only that something may
 * have changed; the table looks at what. Imports nothing heavy: the routes' list loads it.
 */
import fs from "node:fs";
import type { DevRoute } from "../../vite-plugin-atlas-save";

/** So long nothing more is written: the save is over. */
const QUIET_MS = 150;
/** But it doesn't wait longer than this for quiet. */
const MOST_MS = 1000;

const listeners = new Map<string, () => void>();

/** Any route that isn't only for reading. One too many costs a look at the content, one too few a leak. */
export const tellsTable = (route: DevRoute): DevRoute =>
  route.method === "GET"
    ? route
    : {
        ...route,
        handle: async (req) => {
          try {
            return await route.handle(req);
          } finally {
            listeners.get(req.root)?.();
          }
        },
      };

/** Calls `begins` at each change, and `rests` once it is quiet. */
export function hearChanges(
  root: string,
  contentRoot: string,
  on: { begins: () => void; rests: () => void },
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let since = 0;
  const heard = () => {
    if (timer) clearTimeout(timer);
    else since = Date.now();
    on.begins();
    const wait = Math.max(0, Math.min(QUIET_MS, since + MOST_MS - Date.now()));
    timer = setTimeout(() => {
      timer = undefined;
      on.rests();
    }, wait);
  };
  listeners.set(root, heard);
  const watcher = fs.watch(contentRoot, { recursive: true, persistent: false }, heard);
  // The folder itself is gone or can't be watched: that is a change too.
  watcher.on("error", heard);
  return () => {
    clearTimeout(timer);
    watcher.close();
    if (listeners.get(root) === heard) listeners.delete(root);
  };
}
