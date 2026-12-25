/**
 * The service worker of a campaign's site, which will sit behind a sign-in
 * page on another address (Cloudflare Access; H-01, ADR-0007).
 *
 * With the usual setup the stored page answers every visit. Once a player's
 * sign-in runs out, that page starts without the network, its requests for the
 * atlas are sent to the sign-in page and fail, and the player sees the last
 * stored atlas for good, with nothing asking them to sign in. A picture asked
 * for then is worse: the sign-in page's answer would be stored as the picture.
 *
 * So here every visit asks the network first, which lets the sign-in page
 * appear, and the stored page is for when there is no network. Only real
 * answers (200, 206) are stored.
 */

/** A page: from the network, else the stored `index.html` of this same service worker. */
export const SIGN_IN_NAVIGATION = {
  urlPattern: ({ request }: { request: Request }) => request.mode === "navigate",
  handler: "NetworkOnly" as const,
  options: { precacheFallback: { fallbackURL: "index.html" } },
};

/** No stored page for `/` or for an unknown path: `SIGN_IN_NAVIGATION` answers both. */
export const SIGN_IN_PRECACHE = { navigateFallback: null, directoryIndex: null };

/** Statuses to store: 0 is an answer from another site, which may be the sign-in page. */
export function storableStatuses(signIn: boolean, statuses: number[]): number[] {
  return signIn ? statuses.filter((s) => s !== 0) : statuses;
}
