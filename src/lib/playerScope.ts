/**
 * Which campaign this page's player-local data (notes, visited places, the
 * character key and unlocked secrets) belongs to. Campaign sites can share an
 * origin, and with it one localStorage, so each v2 campaign gets its own keys.
 * A v1 site has no campaign and keeps the plain keys it always used.
 *
 * Set by the atlas loader as soon as the atlas names its campaign. Device
 * preferences (sound, calm mode) are not campaign data and don't use this.
 */
let scope: string | null = null;
const listeners = new Set<() => void>();

export function setPlayerScope(campaignId: string | null): void {
  if (campaignId === scope) return;
  scope = campaignId;
  listeners.forEach((l) => l());
}

export function getPlayerScope(): string | null {
  return scope;
}

export function subscribePlayerScope(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The storage key for `base` in the current campaign. */
export function playerKey(base: string): string {
  return scope === null ? base : `${base}:c=${scope}`;
}
