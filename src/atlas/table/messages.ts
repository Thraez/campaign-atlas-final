/**
 * What the table window is told (R-123, part 5). The server always sends the whole state, never a
 * change to it, and only what the players' own atlas holds: no names, no reasons, no failures.
 *
 * PLAYER-SAFE: the player page imports this file. Import nothing editor-only.
 */
import type { Point } from "../content/schema";

/** Where the table looks. */
export interface TableView {
  /** null: the ocean. */
  map: string | null;
  /** In that view's own pixels. */
  center: Point;
  /** The width and height the DM sees, in the same pixels. */
  span: Point;
  /** The note whose card is open. */
  place: string | null;
}

/** From the server to the window. */
export interface TableState {
  /** New for each start of the server. */
  run: string;
  covered: boolean;
  /** There is no map yet, and the first is being made. */
  making: boolean;
  /** The build to show. */
  site: { n: number; url: string } | null;
  view: TableView | null;
}

/** From the window to the player page inside it. */
export interface TableMessage {
  /** The build's number, for the answer. */
  n: number;
  view: TableView | null;
}

/** The page's answer: 0 once it listens, a build's number once its map is drawn. */
export interface TableReady {
  ready: number;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isPoint = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n));
const isId = (v: unknown): v is string => typeof v === "string" && v !== "" && v.length <= 200;

/** A view someone sent, or null when it isn't one. */
export function readTableView(v: unknown): TableView | null {
  if (!isRecord(v)) return null;
  const { map, center, span, place } = v;
  if (map !== null && !isId(map)) return null;
  if (place !== null && !isId(place)) return null;
  if (!isPoint(center) || !isPoint(span) || !(span[0] > 0 && span[1] > 0)) return null;
  return { map, center: [center[0], center[1]], span: [span[0], span[1]], place };
}

/** A message for the page, or null when it isn't one. */
export function readTableMessage(v: unknown): TableMessage | null {
  if (!isRecord(v) || typeof v.n !== "number" || !Number.isInteger(v.n) || v.n < 1) return null;
  if (v.view === null) return { n: v.n, view: null };
  const view = readTableView(v.view);
  return view && { n: v.n, view };
}

/** The window's own origin, from the page's address (`?host=4290`): only that one is listened to. */
export function hostOrigin(search: string): string | null {
  const port = new URLSearchParams(search).get("host") ?? "";
  return /^\d{1,5}$/.test(port) ? `http://127.0.0.1:${Number(port)}` : null;
}
