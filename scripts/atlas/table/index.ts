/**
 * The table window (R-123, part 5): one per dev server, one campaign at a time. It ties together the
 * state, the builds and the window's page. It takes neither the job slot nor the build lock, so a
 * save, a preview or a publish never waits for it.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Finding } from "../../../src/editor/publish/types";
import type { DmView, TableInfo, TableMode } from "../../../src/editor/table/types";
import { EditorRouteError, readEditorConfig } from "../editor-routes/contentRoot";
import { BIND_HOST } from "../serveCampaigns";
import { hearChanges, type Ears } from "./changes";
import {
  buildGeneration,
  contentNow,
  discard,
  explain,
  getsNow,
  placesOf,
  type Generation,
  type Places,
} from "./generations";
import { addsNothing, changedNotes, hidSomething, withdrew, type Gets } from "./hidSomething";
import { openHost, TABLE_PORT, type TableHost } from "./host";
import {
  checked,
  look,
  newTable,
  passed,
  setMode,
  showNow,
  stateFor,
  stateOf,
  takeDown,
} from "./state";

/** How long an old version stays served after the new one is drawn: pictures may still be coming in. */
const LEAVE_MS = 10_000;

export interface TableOptions {
  root: string;
  places?: Places;
  /** 0: any free one, for tests. */
  port?: number;
  /** For tests. */
  build?: Parameters<typeof buildGeneration>[4];
}

const DEAF: Finding = {
  message: "The folder with your content can't be watched, so a change could go by unseen.",
};

/** The folders of runs whose process is gone. Another dev server may be at work in one. */
function sweep(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const run of fs.readdirSync(dir)) {
    const pid = Number(/^(\d+)-/.exec(run)?.[1]);
    try {
      if (pid) process.kill(pid, 0);
      // Only a number: from before the folders had a process.
      if (!/^\d+$/.test(run)) continue;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") continue;
    }
    fs.rmSync(path.join(dir, run), { recursive: true, force: true });
  }
}

const isMode = (v: unknown): v is TableMode => v === "follow" || v === "hold" || v === "blank";

export class TableServer {
  private readonly places: Places;
  private readonly memory: string;
  private readonly port: number;
  private readonly build: TableOptions["build"];
  private readonly run = randomUUID();
  private t = newTable<Generation>(this.run);
  private campaign: string | null = null;
  private host: TableHost | null = null;
  private opening: Promise<void> | null = null;
  private n = 0;
  private stop: AbortController | null = null;
  private over: Promise<void> = Promise.resolve();
  private building = false;
  private failed: Finding[] | null = null;
  /** This campaign had a version before. */
  private had = false;
  private late = false;
  /** Something on the table was hidden, and no version without it is up. */
  private hid = false;
  /** What was on the table then. */
  private took: Gets | null = null;
  /** The content as it was last looked at. */
  private seen: string | null = null;
  /** The content is other than when it was last looked at, and nobody told of it. */
  private stale = false;
  private ears: Ears | null = null;
  /** While a change is being looked at: until it is. */
  private checking: Promise<void> | null = null;
  private wasChecked = () => {};
  /** Left the table, and may still be on screen. */
  private old: Generation[] = [];

  constructor({ root, places = placesOf(root), port = TABLE_PORT, build }: TableOptions) {
    this.places = { ...places, dir: path.join(places.dir, `${process.pid}-${this.run}`) };
    this.memory = `${places.dir}.json`;
    this.port = port;
    this.build = build;
    sweep(places.dir);
  }

  /** Only with the port: without it another dev server has the table, and this file is its own. */
  private remember(): void {
    if (!this.host) return;
    if (this.campaign === null) return fs.rmSync(this.memory, { force: true });
    fs.mkdirSync(path.dirname(this.memory), { recursive: true });
    const { mode, before } = this.t;
    fs.writeFileSync(this.memory, JSON.stringify({ campaign: this.campaign, mode, before }) + "\n");
  }

  /** After a restart: the window may still be there. Nothing is built until it asks. */
  async resume(): Promise<void> {
    let was: { campaign?: unknown; mode?: unknown; before?: unknown };
    try {
      was = JSON.parse(fs.readFileSync(this.memory, "utf8")) as typeof was;
    } catch {
      return;
    }
    if (typeof was?.campaign !== "string" || !isMode(was.mode)) return;
    this.campaign = was.campaign;
    this.t = newTable(this.run, was.mode, was.before === "hold" ? "hold" : "follow");
    try {
      this.listen();
      await this.openPort();
    } catch (e) {
      this.failed = explain(e);
    }
  }

  /** Another start of the dev server may hold the port for a moment longer. */
  private openPort(): Promise<void> {
    this.opening ??= (async () => {
      for (let i = 0; !this.host; i++) {
        try {
          this.host = await openHost(
            {
              state: (drew) => stateFor(this.t, drew),
              onWindows: () => this.windows(),
              onSaid: (n, drawn) => this.said(n, drawn),
            },
            this.port,
          );
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "EADDRINUSE") throw e;
          if (i === 4) {
            throw new EditorRouteError(
              409,
              "PortTaken",
              `Port ${this.port} is in use by another program.`,
            );
          }
          await new Promise((r) => setTimeout(r, 300));
        }
      }
    })().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  info(): TableInfo {
    const { t } = this;
    return {
      run: this.run,
      campaign: this.campaign,
      name: (t.up ?? t.ready)?.name ?? null,
      mode: t.mode,
      before: t.before,
      url: `http://${BIND_HOST}:${this.host?.port ?? this.port}/`,
      windows: this.host?.windows() ?? 0,
      // A change that is being looked at is on its way too.
      building: this.building || this.checking !== null,
      shows: t.up?.builtAt ?? null,
      ready: t.ready !== null,
      hid: this.hid,
      dark: this.host?.windows() ? this.host.dark() : stateOf(t).covered,
      blocked: t.blocked,
      late: this.late,
      failed: this.failed,
    };
  }

  /** Open the table for a campaign, or give it another one. */
  async open(campaign: string): Promise<void> {
    await this.openPort();
    this.listen();
    if (this.campaign === campaign && (this.t.up || this.building)) return;
    if (this.campaign !== campaign) {
      const { dm } = this.t;
      this.clear();
      // The view of the DM is the same whoever may see it.
      this.t = { ...newTable<Generation>(this.run), dm };
      this.campaign = campaign;
      this.had = false;
      this.remember();
    }
    this.rebuild();
  }

  look(view: DmView): void {
    look(this.t, view);
    this.tell();
  }

  /** Dark at once. The others can put up a version that waits, so a look at a change comes first. */
  async mode(mode: unknown): Promise<void> {
    if (!isMode(mode)) throw new EditorRouteError(400, "InvalidBody", "Which mode?");
    while (this.checking && mode !== "blank") await this.checking;
    this.change(() => setMode(this.t, mode));
    this.remember();
  }

  async show(): Promise<void> {
    while (this.checking) await this.checking;
    this.change(() => showNow(this.t));
  }

  /** Dark, then gone. */
  close(): void {
    this.clear();
    this.campaign = null;
    this.t = newTable(this.run);
    this.remember();
    this.shut();
  }

  /** The dev server ends. What the window shows stays: it was allowed. */
  shut(): void {
    this.stop?.abort();
    this.ears?.stop();
    this.ears = null;
    this.endCheck();
    for (const g of [this.t.up, this.t.ready, ...this.old]) discard(g);
    this.old = [];
    this.t.up = this.t.ready = null;
    this.host?.close();
    this.host = null;
    void this.over.finally(() => fs.rmSync(this.places.dir, { recursive: true, force: true }));
  }

  /** For tests: until nothing is being looked at or built. */
  async idle(): Promise<void> {
    while (this.checking || this.building) await (this.checking ?? this.over);
  }

  /** Hear of changes, as long as there is a table. */
  private listen(): void {
    const { root } = this.places;
    this.ears ??= hearChanges(root, readEditorConfig(root).contentRoot, {
      begins: () => {
        this.t.checking = true;
        this.checking ??= new Promise((r) => (this.wasChecked = r));
      },
      rests: () => this.check(),
    });
  }

  private endCheck(): void {
    this.t.checking = false;
    this.checking = null;
    this.wasChecked();
  }

  /**
   * The content may have changed. What was hidden goes dark first, then comes the build. Nothing in
   * here waits, so no version, view or press comes in between.
   */
  private check(): void {
    const { t, campaign } = this;
    try {
      if (campaign === null) return;
      if (!this.ears?.hears()) return this.goDeaf();
      const content = contentNow(this.places.root);
      // It waits for Show now, and may hold what the DM just took out again.
      if (t.ready && t.ready.content !== content) {
        // Another one has to come, also when nothing is up yet.
        this.stale = true;
        this.change(() => (t.ready = null));
      }
      if (content !== null && content === this.seen && !this.stale) {
        return this.change(() => checked(t, t.shut, t.withheld));
      }
      let now: Gets | null = null;
      try {
        now = getsNow(this.places.root, campaign);
      } catch {
        // Then nothing is known: dark.
      }
      const lost = (g: Generation | null) => g !== null && (!now || hidSomething(g.gets, now));
      const hides = lost(t.up);
      if (hides) {
        this.hid = true;
        this.took = t.up!.gets;
      }
      this.change(() => {
        if (hides) takeDown(t);
        // Before any window hears of it. One that left the table has nothing more to hand out.
        for (const g of this.old) g.withheld.now = true;
        const less = t.up !== null && now !== null && withdrew(t.up.gets, now);
        if (t.up) t.up.withheld.now = less;
        checked(t, t.up && now ? changedNotes(t.up.gets, now) : new Set(), less, now?.marks);
      });
      // Changed back before the build was done.
      if (content !== null && [t.up, t.ready].some((g) => g?.content === content)) {
        this.stop?.abort();
        this.failed = null;
        this.seen = content;
        this.stale = false;
      } else if (t.up || this.building || this.hid || this.failed || this.stale) {
        this.rebuild(content);
      }
    } finally {
      this.endCheck();
    }
  }

  /** Dark, and nothing is built, until the content is watched again. */
  private goDeaf(): void {
    const { t } = this;
    this.stop?.abort();
    this.building = false;
    this.failed = [DEAF];
    this.stale = true;
    this.took ??= t.up && t.up.gets;
    this.change(() => {
      t.ready = null;
      takeDown(t);
      checked(t, new Set(), false);
    });
  }

  private tell(): void {
    this.host?.send();
  }

  /** Whatever a change takes off the table leaves its port: at once in the dark, else once the next is drawn. */
  private change(act: () => void): void {
    const { up, ready } = this.t;
    act();
    this.tell();
    for (const g of new Set([up, ready])) {
      if (!g || g === this.t.up || g === this.t.ready) continue;
      if (g === up) this.old.push(g);
      else discard(g);
    }
    if (this.t.up !== up) this.late = false;
    if (this.t.up && this.t.up !== up) {
      this.hid = false;
      this.took = null;
    }
    if (stateOf(this.t).covered || !this.host?.windows()) this.leave();
  }

  private leave(which = this.old): void {
    which.forEach(discard);
    this.old = this.old.filter((g) => !which.includes(g));
  }

  private said(n: number, drawn: boolean): void {
    if (n !== this.t.up?.n) return;
    this.late = !drawn;
    if (!drawn) return;
    const gone = [...this.old];
    setTimeout(() => this.leave(gone), LEAVE_MS).unref();
  }

  private windows(): void {
    if (!this.host) return;
    if (this.host.windows() === 0) this.leave();
    else if (this.campaign !== null && !this.t.up && !this.t.ready && !this.failed) {
      if (!this.building) this.rebuild();
    }
  }

  /** Dark at once, and no version left. */
  private clear(): void {
    this.stop?.abort();
    this.failed = null;
    this.hid = false;
    this.took = null;
    this.change(() => {
      takeDown(this.t);
      this.t.ready = null;
    });
  }

  /** One build at a time: a newer one stops the one that runs. */
  private rebuild(content = contentNow(this.places.root)): void {
    const { campaign } = this;
    if (campaign === null) return;
    this.seen = content;
    this.stale = false;
    this.stop?.abort();
    const stop = (this.stop = new AbortController());
    const before = this.over;
    this.building = true;
    // A version was up or waited before: the window isn't told that the next is on its way.
    if (!this.had) this.change(() => (this.t.making = true));
    this.over = (async () => {
      await before;
      try {
        const made = await buildGeneration(
          stop.signal,
          this.places,
          campaign,
          ++this.n,
          this.build,
        );
        // A change that isn't looked at yet may hide something of it.
        while (this.checking) await this.checking;
        if (stop.signal.aborted) return discard(made);
        // Nobody may have told of the last change yet. From here to the window nothing waits.
        if (!this.ears?.hears() || contentNow(this.places.root) !== made.content) {
          discard(made);
          this.stale = true;
          this.ears?.heard();
          return;
        }
        this.failed = null;
        this.had = true;
        const { up } = this.t;
        if (up?.site === made.site) {
          // Players can't see the change: what is up is the new version, and nobody is asked.
          this.change(() => {
            Object.assign(up, { content: made.content, gets: made.gets });
            up.withheld.now = false;
            this.t.ready = null;
            checked(this.t, new Set(), false, made.gets.marks);
          });
          return discard(made);
        }
        // It lifts the dark by itself also on Hold, unless it would show something more.
        const lifts = this.took !== null && addsNothing(this.took, made.gets);
        this.change(() => passed(this.t, made, lifts));
      } catch (e) {
        if (stop.signal.aborted) return;
        this.failed = explain(e);
      } finally {
        if (this.stop === stop) {
          this.building = false;
          if (this.t.making) this.change(() => (this.t.making = false));
        }
      }
    })();
  }
}

let table: { root: string; server: TableServer } | null = null;

/** The one table of this dev server. */
export function tableOf(root: string): TableServer {
  if (table?.root !== root) {
    table?.server.shut();
    table = { root, server: new TableServer({ root }) };
  }
  return table.server;
}

export function shutTable(): void {
  table?.server.shut();
  table = null;
}
