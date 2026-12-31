/**
 * The table window (R-123, part 5): one per dev server, one campaign at a time. It ties together the
 * state, the builds and the window's page. It takes neither the job slot nor the build lock, so a
 * save, a preview or a publish never waits for it.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TableView } from "../../../src/atlas/table/messages";
import type { Finding } from "../../../src/editor/publish/types";
import type { TableInfo, TableMode } from "../../../src/editor/table/types";
import { EditorRouteError } from "../editor-routes/contentRoot";
import { BIND_HOST } from "../serveCampaigns";
import {
  buildGeneration,
  discard,
  explain,
  placesOf,
  type Generation,
  type Places,
} from "./generations";
import { openHost, TABLE_PORT, type TableHost } from "./host";
import { look, newTable, passed, setMode, showNow, stateOf, takeDown } from "./state";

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

const isMode = (v: unknown): v is TableMode => v === "follow" || v === "hold" || v === "blank";

export class TableServer {
  private readonly places: Places;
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
  private late = false;
  /** Left the table, and may still be on screen. */
  private old: Generation[] = [];

  constructor({ root, places = placesOf(root), port = TABLE_PORT, build }: TableOptions) {
    this.places = places;
    this.port = port;
    this.build = build;
    fs.rmSync(places.dir, { recursive: true, force: true });
  }

  private get memory(): string {
    return `${this.places.dir}.json`;
  }

  private remember(): void {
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
    await this.openPort().catch((e: unknown) => {
      this.failed = explain(e);
    });
  }

  /** Another start of the dev server may hold the port for a moment longer. */
  private openPort(): Promise<void> {
    this.opening ??= (async () => {
      for (let i = 0; !this.host; i++) {
        try {
          this.host = await openHost(
            {
              state: () => stateOf(this.t),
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
      building: this.building,
      shows: t.up?.builtAt ?? null,
      ready: t.ready !== null,
      hid: false,
      blocked: t.blocked,
      late: this.late,
      failed: this.failed,
    };
  }

  /** Open the table for a campaign, or give it another one. */
  async open(campaign: string): Promise<void> {
    await this.openPort();
    if (this.campaign === campaign && (this.t.up || this.building)) return;
    if (this.campaign !== campaign) {
      const { dm } = this.t;
      this.clear();
      // The view of the DM is the same whoever may see it.
      this.t = { ...newTable<Generation>(this.run), dm };
      this.campaign = campaign;
      this.remember();
    }
    this.rebuild();
  }

  look(view: TableView): void {
    look(this.t, view);
    this.tell();
  }

  mode(mode: unknown): void {
    if (!isMode(mode)) throw new EditorRouteError(400, "InvalidBody", "Which mode?");
    this.change(() => setMode(this.t, mode));
    this.remember();
  }

  show(): void {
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
    for (const g of [this.t.up, this.t.ready, ...this.old]) discard(g);
    this.old = [];
    this.t.up = this.t.ready = null;
    this.host?.close();
    this.host = null;
  }

  /** For tests: until nothing is being built. */
  async idle(): Promise<void> {
    while (this.building) await this.over;
  }

  private tell(): void {
    this.host?.send(stateOf(this.t));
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
    this.change(() => {
      takeDown(this.t);
      this.t.ready = null;
    });
  }

  /** One build at a time: a newer one stops the one that runs. */
  private rebuild(): void {
    const { campaign } = this;
    if (campaign === null) return;
    this.stop?.abort();
    const stop = (this.stop = new AbortController());
    const before = this.over;
    this.building = true;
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
        this.failed = null;
        this.change(() => passed(this.t, made));
      } catch (e) {
        if (stop.signal.aborted) return;
        this.failed = explain(e);
      } finally {
        if (this.stop === stop) this.building = false;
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
