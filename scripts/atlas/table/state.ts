/**
 * The table's state and its rules (R-123, part 5): which version is on it, which waits, and where it
 * looks. No I/O.
 */
import type { TableState, TableView } from "../../../src/atlas/table/messages";
import type { Blocked, TableMode } from "../../../src/editor/table/types";
import { whatTableGets, type TableAtlas } from "./whatTableGets";

/** One build that passed every scan. */
export interface Version {
  n: number;
  /** The page the window loads. */
  url: string;
  builtAt: string;
  atlas: TableAtlas;
}

export interface Table<V extends Version = Version> {
  run: string;
  mode: TableMode;
  /** The mode under Blank. */
  before: "follow" | "hold";
  /** The DM's last view, whether or not the table may have it. */
  dm: TableView | null;
  /** What the table was last told. */
  view: TableView | null;
  blocked: Blocked | null;
  /** On the table. */
  up: V | null;
  /** Waits for Show now. */
  ready: V | null;
}

export const newTable = <V extends Version>(
  run: string,
  mode: TableMode = "follow",
  before: "follow" | "hold" = "follow",
): Table<V> => ({ run, mode, before, dm: null, view: null, blocked: null, up: null, ready: null });

/** Hold still, also while it is dark. */
export const holds = (t: Table) => (t.mode === "blank" ? t.before : t.mode) === "hold";

/** What the window is sent. */
export const stateOf = (t: Table): TableState => ({
  run: t.run,
  covered: t.mode === "blank" || !t.up,
  site: t.up && { n: t.up.n, url: t.up.url },
  view: t.up && t.view,
});

/** Look where the DM looks, as far as the players can. */
function follow(t: Table): void {
  if (!t.up || !t.dm || holds(t)) return;
  const { send, blocked } = whatTableGets(t.dm, t.up.atlas);
  if (send) t.view = send;
  t.blocked = blocked;
}

export function look(t: Table, dm: TableView): void {
  t.dm = dm;
  follow(t);
}

/** Put a version on the table. What it looked at stays only as far as this version has it. */
function put<V extends Version>(t: Table<V>, v: V): void {
  t.up = v;
  t.ready = null;
  t.view = t.view && whatTableGets(t.view, v.atlas).send;
  follow(t);
}

/** A version has passed. On Hold it waits, unless `lifts`: it only takes away what was hidden. */
export function passed<V extends Version>(t: Table<V>, v: V, lifts = false): void {
  if (holds(t) && !lifts) t.ready = v;
  else put(t, v);
}

export function showNow(t: Table): void {
  if (t.ready) put(t, t.ready);
}

export function setMode(t: Table, mode: TableMode): void {
  t.mode = mode;
  if (mode !== "blank") t.before = mode;
  if (holds(t)) t.blocked = null;
  else if (t.ready) put(t, t.ready);
  else follow(t);
}

/** Dark, and nothing of the version stays behind it. */
export function takeDown(t: Table): void {
  t.up = null;
  t.view = null;
  t.blocked = null;
}
