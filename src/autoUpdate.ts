/**
 * When a new version may be taken without asking (R-120): as the atlas is
 * opened, before the player has done anything. Losing the reader's place is
 * worse than asking, so every doubt means asking.
 */

/** How long after opening still counts as opening it. */
export const FIRST_MOMENTS_MS = 10_000;

/** Left for the next page by one that reloads itself for a new version. */
const RELOADED = "atlas-reloaded-for-update";
/** Held by every open tab of the atlas, so one can tell whether there are others. */
const OPEN_LOCK = "atlas-open";

const TOUCHES = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

let watching = false;
let touched = false;
let justReloaded = false;

export function watchOpening(): void {
  watching = true;
  try {
    justReloaded = sessionStorage.getItem(RELOADED) !== null;
    sessionStorage.removeItem(RELOADED);
  } catch {
    justReloaded = true; // without the mark, a reload loop couldn't be stopped
  }
  const touch = () => (touched = true);
  for (const type of TOUCHES) {
    window.addEventListener(type, touch, { capture: true, passive: true, once: true });
  }
  void navigator.locks
    ?.request(OPEN_LOCK, { mode: "shared" }, () => new Promise(() => {}))
    .catch(() => undefined);
}

/** A reload now would take nothing from the player, and they can't be stuck in a loop. */
export function mayReloadByItself(): boolean {
  return (
    watching &&
    !touched &&
    !justReloaded &&
    navigator.onLine &&
    performance.now() < FIRST_MOMENTS_MS
  );
}

/**
 * No other tab of the atlas is open. Taking a new version changes it under all
 * of them, and someone may be reading there.
 */
export async function onlyTab(): Promise<boolean> {
  try {
    const { held = [] } = await navigator.locks.query();
    return held.filter((l) => l.name === OPEN_LOCK).length === 1;
  } catch {
    return false;
  }
}

/** Reload the page for a new version; the address stays. */
export function reloadForUpdate(): void {
  try {
    sessionStorage.setItem(RELOADED, "1");
  } catch {
    // The next page can't read it either, and so won't reload by itself.
  }
  window.location.reload();
}
