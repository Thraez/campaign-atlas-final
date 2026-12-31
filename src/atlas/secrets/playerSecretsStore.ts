/**
 * Player-local secret-unlock state — browser-only, never uploaded.
 * Holds the active character key (the player's own key, on their own device)
 * and the set of unlocked password-secret ids.
 * Mirrors notes/playerNotes.ts storage rules.
 * What a password opened stays open for this visit only: it is never stored.
 */
import { playerKey } from "@/lib/playerScope";
import { getStorage } from "@/lib/safeStorage";
import type { PlayerSecret } from "@/atlas/content/schema";

const STORAGE_KEY = "atlas-unlocked-secrets-v1";

interface SecretState {
  characterKey: string | null;
  unlocked: string[];
}

function load(): SecretState {
  const s = getStorage();
  if (!s) return { characterKey: null, unlocked: [] };
  try {
    const raw = s.getItem(playerKey(STORAGE_KEY));
    if (!raw) return { characterKey: null, unlocked: [] };
    const p = JSON.parse(raw);
    return {
      characterKey: typeof p?.characterKey === "string" ? p.characterKey : null,
      unlocked: Array.isArray(p?.unlocked)
        ? p.unlocked.filter((x: unknown) => typeof x === "string")
        : [],
    };
  } catch {
    return { characterKey: null, unlocked: [] };
  }
}

function save(state: SecretState): void {
  const s = getStorage();
  if (!s) return;
  try {
    s.setItem(playerKey(STORAGE_KEY), JSON.stringify(state));
  } catch {
    // quota — ignore
  }
}

export function getCharacterKey(): string | null {
  return load().characterKey;
}

export function setCharacterKey(key: string | null): void {
  const st = load();
  st.characterKey = key;
  save(st);
}

export function isUnlocked(secretId: string): boolean {
  return load().unlocked.includes(secretId);
}

export function markUnlocked(secretId: string): void {
  const st = load();
  if (!st.unlocked.includes(secretId)) {
    st.unlocked.push(secretId);
    save(st);
  }
}

/**
 * The safe HTML of what was opened in this visit, by its sealed text: that is another one in
 * every campaign, and after every change of the secret.
 */
const opened = new Map<string, string>();
const listeners = new Set<() => void>();
let forgotten = 0;

export function keepOpened(secret: PlayerSecret, safeHtml: string): void {
  opened.set(secret.ciphertext, safeHtml);
  listeners.forEach((f) => f());
}

export function anyOpenedInVisit(): boolean {
  return opened.size > 0;
}

/** Calls `f` whenever something is opened or all is forgotten. Returns the way to stop. */
export function onOpenedChange(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}

/** How often all was forgotten in this visit: a password tried before the last time opens nothing. */
export function timesForgotten(): number {
  return forgotten;
}

export function openedInVisit(secret: PlayerSecret): string | undefined {
  return opened.get(secret.ciphertext);
}

export function forgetAll(): void {
  opened.clear();
  forgotten++;
  save({ characterKey: null, unlocked: [] });
  listeners.forEach((f) => f());
}

export function _resetForTests(): void {
  opened.clear();
  const s = getStorage();
  try {
    s?.removeItem(playerKey(STORAGE_KEY));
  } catch {
    // ignore
  }
}
