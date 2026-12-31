/**
 * Write the viewer's query string to the address bar without going through
 * react-router (a router navigation on every pan would re-render the route
 * tree), while keeping the router's own history bookkeeping intact.
 *
 * react-router's BrowserRouter stores `{ usr, key, idx }` in `history.state`
 * and reads `idx` back on every push and Back/Forward. A raw
 * `pushState(null, …)` or `replaceState(null, …)` wipes it: later router
 * pushes count from a lost index, and those entries get the "default" key.
 *
 * The pin a story was opened by is kept beside them, and not in the address: Back, Forward and a
 * reload show its name again.
 */
import type { PinSpot } from "./pins/pinName";

type RouterState = { usr?: unknown; key?: string; idx?: number; atlasPin?: unknown } | null;

function currentState(): RouterState {
  const s = window.history.state as unknown;
  return s && typeof s === "object" ? (s as RouterState) : null;
}

function urlFor(search: string): string {
  return search ? `?${search}` : window.location.pathname;
}

/** The pin of the entry one is at, or null. It may be gone from the atlas by now. */
export function pinOfEntry(): PinSpot | null {
  const pin = currentState()?.atlasPin as Partial<PinSpot> | null | undefined;
  if (!pin || typeof pin !== "object") return null;
  const { entityId, mapId, x, y } = pin;
  return typeof entityId === "string" &&
    typeof mapId === "string" &&
    typeof x === "number" &&
    typeof y === "number"
    ? { entityId, mapId, x, y }
    : null;
}

function withPin(state: RouterState, pin: PinSpot | null): RouterState {
  const { atlasPin: _, ...rest } = state ?? {};
  if (!pin) return state && rest;
  const { entityId, mapId, x, y } = pin;
  return { ...rest, atlasPin: { entityId, mapId, x, y } };
}

/** Same entry, new query (pan, zoom, map switch). Keeps the router's state, and the pin when none is given. */
export function replaceViewerSearch(search: string, pin?: PinSpot | null): void {
  const state = currentState();
  window.history.replaceState(pin === undefined ? state : withPin(state, pin), "", urlFor(search));
}

/** New Back entry with the next router index and a fresh key. */
export function pushViewerSearch(search: string, pin: PinSpot | null = null): void {
  const prev = currentState();
  const idx = typeof prev?.idx === "number" ? prev.idx + 1 : undefined;
  const next = {
    usr: null,
    key: Math.random().toString(36).substring(2, 10),
    ...(idx !== undefined ? { idx } : {}),
  };
  window.history.pushState(withPin(next, pin), "", urlFor(search));
}
