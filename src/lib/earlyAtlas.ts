/**
 * Ask for `atlas.json` at the very start, while the page's own code is still
 * coming in: on a phone that saves the wait for one more round after another.
 * The loader takes the answer once (`takeEarlyAtlas`); every later load asks
 * again as before. Same request as the loader's, sign-in cookie included.
 *
 * PLAYER-SAFE.
 */
let early: Promise<Response> | null = null;

export function requestAtlasEarly(url: string): void {
  early = fetch(url, { cache: "no-cache" });
  // The loader reports a failure; without it there is nobody to tell.
  early.catch(() => undefined);
}

/** The early answer, the first time it is asked for. */
export function takeEarlyAtlas(): Promise<Response> | null {
  const p = early;
  early = null;
  return p;
}
