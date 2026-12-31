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
/** How long after a watcher that can't be had the next try is. */
const AGAIN_MS = 1000;

const listeners = new Map<string, () => void>();

/** Any route that isn't only for reading. One too many costs a look at the content, one too few a leak. */
export const tellsTable = (route: DevRoute): DevRoute =>
  // Not there yet when a test imports one route's own file first: files here import each other in a ring.
  // The dev server never starts so, and its list would fail at once with a gap.
  (route as DevRoute | undefined) === undefined || route.method === "GET"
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

export interface Ears {
  /** Whether the folder is being watched. If not, a change can go by unseen. */
  hears(): boolean;
  /** As if something had changed. */
  heard(): void;
  stop(): void;
}

/** Calls `begins` at each change, and `rests` once it is quiet. A watcher that breaks is a change too. */
export function hearChanges(
  root: string,
  contentRoot: string,
  on: { begins: () => void; rests: () => void },
): Ears {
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
  let watcher: fs.FSWatcher | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  const watch = () => {
    try {
      const mine = fs.watch(contentRoot, { recursive: true, persistent: false }, heard);
      watcher = mine;
      mine.on("error", () => {
        if (watcher !== mine) return;
        mine.close();
        watcher = null;
        watch();
        // Something may have changed while nobody listened.
        heard();
      });
    } catch {
      again = setTimeout(() => {
        watch();
        if (watcher) heard();
      }, AGAIN_MS);
      again.unref();
    }
  };
  watch();
  return {
    hears: () => watcher !== null,
    heard,
    stop: () => {
      clearTimeout(timer);
      clearTimeout(again);
      const last = watcher;
      watcher = null;
      last?.close();
      if (listeners.get(root) === heard) listeners.delete(root);
    },
  };
}
