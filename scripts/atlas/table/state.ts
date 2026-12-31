/**
 * The table's state and its rules (R-123, part 5): which version is on it, which waits, and where it
 * looks. No I/O.
 */
import type { SeenView, TableState } from "../../../src/atlas/table/messages";
import type { Blocked, DmView, TableMode } from "../../../src/editor/table/types";
import { stillThere, whatTableGets, type Marks, type TableAtlas } from "./whatTableGets";

/** One build that passed every scan. */
export interface Version {
  n: number;
  /** The page the window loads. */
  url: string;
  builtAt: string;
  atlas: TableAtlas;
  /** Of the content it was made from. */
  gets: { marks: Marks };
}

export interface Table<V extends Version = Version> {
  run: string;
  mode: TableMode;
  /** The mode under Blank. */
  before: "follow" | "hold";
  /** The DM's last view, whether or not the table may have it. */
  dm: DmView | null;
  /** What the table was last told. */
  view: DmView | null;
  blocked: Blocked | null;
  /** On the table. */
  up: V | null;
  /** Waits for Show now. */
  ready: V | null;
  /** Notes that changed since the version on the table: they show no card. */
  shut: ReadonlySet<string>;
  /** Of the content as it was last looked at. */
  marks: Marks;
  /** The content is being looked at after a change: the DM's moves wait. */
  checking: boolean;
  /** Text of the version on the table changed since: what holds it is handed to nobody any more. */
  withheld: boolean;
  /** The first version is being made: the window may say so. */
  making: boolean;
}

export const newTable = <V extends Version>(
  run: string,
  mode: TableMode = "follow",
  before: "follow" | "hold" = "follow",
): Table<V> => ({
  run,
  mode,
  before,
  dm: null,
  view: null,
  blocked: null,
  up: null,
  ready: null,
  shut: new Set(),
  marks: new Map(),
  checking: false,
  withheld: false,
  making: false,
});

/** Hold still, also while it is dark. */
export const holds = (t: Table) => (t.mode === "blank" ? t.before : t.mode) === "hold";

/**
 * The window gets this and nothing else of it. The pin a card was opened by is one its version has
 * (`whatTableGets`): the card has that pin's name.
 */
const seenBy = ({ map, center, span, place, by }: DmView): SeenView => ({
  map,
  center,
  span,
  place,
  ...(place !== null && by?.kind === "pin" ? { pin: [by.x, by.y] } : {}),
});

/** What the window is sent. */
export const stateOf = (t: Table): TableState => ({
  run: t.run,
  covered: t.mode === "blank" || !t.up,
  making: t.making && t.mode !== "blank",
  site: t.up && { n: t.up.n, url: t.up.url },
  view: t.up && t.view && seenBy(t.view),
});

/** The same for one window, which has drawn version `drew`. One that would still have to read a withheld version is dark. */
export const stateFor = (t: Table, drew: number | null): TableState =>
  t.withheld && t.up && t.up.n !== drew
    ? { run: t.run, covered: true, making: false, site: null, view: null }
    : stateOf(t);

const withoutShut = (t: Table, view: DmView | null): DmView | null =>
  view?.place && t.shut.has(view.place) ? { ...view, place: null, by: null } : view;

/** Look where the DM looks, as far as the players can. */
function follow(t: Table): void {
  if (!t.up || !t.dm || t.checking || holds(t)) return;
  const { send, blocked } = whatTableGets(t.dm, t.up.atlas, t.marks);
  if (send) t.view = withoutShut(t, send);
  t.blocked = blocked;
}

export function look(t: Table, dm: DmView): void {
  t.dm = dm;
  follow(t);
}

/** Put a version on the table. What it looked at stays only as far as this version has it. */
function put<V extends Version>(t: Table<V>, v: V): void {
  t.up = v;
  t.ready = null;
  t.shut = new Set();
  t.withheld = false;
  t.marks = v.gets.marks;
  t.view = t.view && stillThere(t.view, v.atlas, t.marks);
  follow(t);
}

/** A version has passed. On Hold it waits, unless `lifts`: it only takes away what was hidden. */
export function passed<V extends Version>(t: Table<V>, v: V, lifts = false): void {
  t.making = false;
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

/** The content was looked at, and nothing that is on the table was hidden. */
export function checked(
  t: Table,
  shut: ReadonlySet<string>,
  withheld: boolean,
  marks: Marks = t.marks,
): void {
  t.checking = false;
  t.withheld = withheld;
  t.marks = marks;
  t.shut = shut;
  // A card that is open goes by the pins of its note as they are now, as one to be opened does.
  t.view = withoutShut(t, t.view && t.up ? stillThere(t.view, t.up.atlas, marks) : t.view);
  follow(t);
}

/** Dark, and nothing of the version stays behind it. Where it looked is kept, and not sent. */
export function takeDown(t: Table): void {
  t.up = null;
  t.blocked = null;
}
