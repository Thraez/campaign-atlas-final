/**
 * The blended pictures the editor's canvas shows, made by the build's engine on
 * the editor's server (R-122).
 *
 * One request at a time, and always for what is wanted now: while a slider
 * moves, what it passed on the way is never asked for. A moving picture is made
 * small first and whole once it rests. The one on screen stays until the next
 * has loaded. When one can't be made, its original shows and `problem` says why.
 */
import type { BlendV2 } from "@/atlas/content/schemaV2";
import type { BlendApi, FadesOn, PictureOn, Sea, SeaRequest } from "./api";

export interface WantedPicture {
  /** Which picture of which map. */
  slot: string;
  path: string;
  blend: BlendV2;
  /** Engine 2: the map it lies on. Its other pictures change this one's water. Into land: they say what fades. */
  on?: PictureOn | FadesOn;
  /** Being changed right now: a small one first. */
  moving: boolean;
}

export interface ShownPicture {
  url?: string;
  problem?: string;
  /** Another one is on its way. */
  busy: boolean;
}

export interface Shown {
  pictures: ReadonlyMap<string, ShownPicture>;
  sea: Sea | null;
  seaProblem?: string;
}

/** How long a slider rests before the whole picture is made: that takes a second or more. */
const REST_MS = 350;
/** Whole pictures kept for undo, redo and going back to a map. */
const KEPT = 24;
const KEPT_SEAS = 24;

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));
const keyOf = (w: WantedPicture) => JSON.stringify([w.path, w.blend, w.on]);

interface Slot {
  /** What `url` was made from; `whole` when it isn't the small one. */
  key?: string;
  whole?: boolean;
  url?: string;
  failed?: { key: string; why: string };
  /** Since when this is wanted. */
  want?: { key: string; at: number };
}

/** Ready to be drawn: a picture swapped in before it is decoded would blink. */
async function decoded(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode?.();
}

export class BlendPreviews {
  private shown: Shown = { pictures: new Map(), sea: null };
  private readonly listeners = new Set<() => void>();
  private wanted: WantedPicture[] = [];
  private readonly slots = new Map<string, Slot>();
  /** Whole pictures by what they were made from, the one used last at the end. */
  private readonly whole = new Map<string, string>();
  private wantedSea: { key: string; request: SeaRequest } | null = null;
  private readonly seas = new Map<string, Sea | null>();
  /** The sea on screen, and the view it was made for: it lies wrong on any other. */
  private seaNow: { key: string; view: string | null; sea: Sea | null } | null = null;
  private seaFailed: { key: string; why: string } | null = null;
  private current: { slot: string; key: string; quick: boolean; stop: AbortController } | null =
    null;
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly api: BlendApi,
    private readonly ready: (url: string) => Promise<void> = decoded,
  ) {}

  readonly subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  readonly getShown = () => this.shown;

  /** What the view needs, all of it, each time that changes. */
  want(pictures: WantedPicture[], sea: SeaRequest | null): void {
    this.wanted = pictures;
    this.wantedSea = sea && { key: JSON.stringify(sea), request: sea };
    const known = this.wantedSea && this.seas.get(this.wantedSea.key);
    if (this.wantedSea && known !== undefined) this.seaIn(this.wantedSea, known);
    const now = Date.now();
    const slots = new Set(pictures.map((p) => p.slot));
    for (const [slot, s] of this.slots) if (!slots.has(slot)) this.drop(slot, s);
    for (const w of pictures) {
      const key = keyOf(w);
      const s = this.slots.get(w.slot) ?? {};
      this.slots.set(w.slot, s);
      if (s.want?.key !== key) s.want = { key, at: now };
      if (s.failed && s.failed.key !== key) s.failed = undefined;
      const have = this.whole.get(key);
      if (have && !(s.key === key && s.whole)) this.show(s, key, true, have);
    }
    // A whole picture nobody waits for any more, or that a moving slider would wait behind.
    const c = this.current;
    if (c && !c.quick && this.slots.get(c.slot)?.want?.key !== c.key) c.stop.abort();
    this.tell();
    void this.work();
  }

  /** After a failure. */
  retry(): void {
    for (const s of this.slots.values()) s.failed = undefined;
    this.seaFailed = null;
    // The one on screen stays until it is made anew.
    if (this.seaNow) this.seaNow.key = "";
    this.tell();
    void this.work();
  }

  /** The editor closes. */
  stop(): void {
    this.want([], null);
    this.current?.stop.abort();
    for (const url of this.whole.values()) URL.revokeObjectURL(url);
    this.whole.clear();
  }

  private show(s: Slot, key: string, whole: boolean, url: string) {
    this.release(s);
    s.key = key;
    s.whole = whole;
    s.url = url;
    if (whole) {
      // Used last: at the end.
      this.whole.delete(key);
      this.whole.set(key, url);
    }
  }

  /** Let go of a small picture, once the page has the next one. Whole ones are kept. */
  private release(s: Slot) {
    const { url } = s;
    if (url && !s.whole) setTimeout(() => URL.revokeObjectURL(url), 2000);
    s.url = undefined;
  }

  private drop(slot: string, s: Slot) {
    this.release(s);
    this.slots.delete(slot);
  }

  private tell() {
    const pictures = new Map<string, ShownPicture>();
    for (const [slot, s] of this.slots) {
      const done = s.failed !== undefined || (s.key === s.want?.key && !!s.whole);
      pictures.set(slot, { url: s.url, problem: s.failed?.why, busy: !done });
    }
    const { wantedSea } = this;
    const { seaNow } = this;
    const fits = wantedSea && seaNow && seaNow.view === wantedSea.request.view;
    const sea = fits ? seaNow.sea : null;
    const failed = this.seaFailed?.key === wantedSea?.key ? this.seaFailed?.why : undefined;
    const said = (s: Shown) => JSON.stringify([[...s.pictures], s.sea, s.seaProblem]);
    const next = { pictures, sea, seaProblem: failed };
    // Every edit asks: the canvas is only drawn again when something is new.
    if (said(next) === said(this.shown)) return;
    this.shown = next;
    for (const fn of this.listeners) fn();
  }

  private next(): { w: WantedPicture; s: Slot; key: string; quick: boolean } | "wait" | null {
    let wait = false;
    const open = this.wanted.flatMap((w) => {
      const s = this.slots.get(w.slot)!;
      const key = keyOf(w);
      return s.failed || (s.key === key && s.whole) ? [] : [{ w, s, key }];
    });
    const moving = open.find(({ w, s, key }) => w.moving && s.key !== key);
    if (moving) return { ...moving, quick: true };
    for (const o of open) {
      if (o.w.moving && Date.now() - o.s.want!.at < REST_MS) wait = true;
      else return { ...o, quick: false };
    }
    return wait ? "wait" : null;
  }

  private async work(): Promise<void> {
    if (this.running) return;
    this.running = true;
    clearTimeout(this.timer);
    try {
      for (;;) {
        const job = this.next();
        if (job === "wait") {
          this.timer = setTimeout(() => void this.work(), REST_MS / 2);
          return;
        }
        if (job) await this.makePicture(job);
        else if (!(await this.makeSea())) return;
        this.tell();
      }
    } finally {
      this.running = false;
    }
  }

  private async makePicture(job: { w: WantedPicture; s: Slot; key: string; quick: boolean }) {
    const { w, s, key, quick } = job;
    const stop = new AbortController();
    this.current = { slot: w.slot, key, quick, stop };
    let url: string | undefined;
    try {
      const blob = await this.api.picture(w.path, w.blend, quick, stop.signal, w.on);
      url = URL.createObjectURL(blob);
      await this.ready(url);
      const here = this.slots.get(w.slot) === s;
      if (!quick) this.keep(key, url);
      // While a slider moves, one it has just passed is still nearer than the last.
      if (here && (quick || s.want?.key === key)) this.show(s, key, !quick, url);
      else if (quick) URL.revokeObjectURL(url);
    } catch (e) {
      if (url) URL.revokeObjectURL(url);
      if (stop.signal.aborted || s.want?.key !== key) return;
      this.release(s);
      s.key = undefined;
      s.failed = { key, why: words(e) };
    } finally {
      this.current = null;
    }
  }

  private keep(key: string, url: string) {
    this.whole.set(key, url);
    const inUse = new Set([...this.slots.values()].map((s) => s.url));
    for (const [k, old] of this.whole) {
      if (this.whole.size <= KEPT) break;
      if (k === key || inUse.has(old)) continue;
      this.whole.delete(k);
      URL.revokeObjectURL(old);
    }
  }

  private seaIn({ key, request }: { key: string; request: SeaRequest }, sea: Sea | null) {
    this.seaNow = { key, view: request.view, sea };
  }

  /** False when there is nothing to do. */
  private async makeSea(): Promise<boolean> {
    const want = this.wantedSea;
    if (!want || want.key === this.seaNow?.key || this.seaFailed?.key === want.key) return false;
    try {
      const sea = this.seas.get(want.key) ?? (await this.api.sea(want.request));
      // Without a picture that failed it isn't the sea of these maps: ask again next time.
      if (![...this.slots.values()].some((s) => s.failed)) this.seas.set(want.key, sea);
      for (const k of this.seas.keys()) {
        if (this.seas.size <= KEPT_SEAS) break;
        if (k !== want.key) this.seas.delete(k);
      }
      this.seaIn(want, sea);
    } catch (e) {
      this.seaFailed = { key: want.key, why: words(e) };
    }
    return true;
  }
}
