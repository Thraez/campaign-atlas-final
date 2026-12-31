// @vitest-environment node
/**
 * R-123, part 5: the table's server on the invented world. One real build with every scan, for what
 * the window can get at; the rules round it with a build that only pretends.
 */
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TableState } from "@/atlas/table/messages";
import type { DmView } from "@/editor/table/types";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { JobFailure } from "../../../scripts/atlas/editor-publish/jobs";
import { writeScansStamp } from "../../../scripts/atlas/scansStamp";
import { TableServer, type TableOptions } from "../../../scripts/atlas/table";
import { getsNow } from "../../../scripts/atlas/table/generations";

vi.mock("../../../scripts/atlas/liveContent", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/liveContent")>();
  return { ...real, editorConfigFile: () => real.TEST_WORLD_CONFIG };
});

/** Runs once a site is served, before the table takes it: nothing else happens in between. */
const served = vi.hoisted(() => ({ then: null as (() => void) | null }));
vi.mock("../../../scripts/atlas/editor-publish/playerSite", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/editor-publish/playerSite")>();
  return {
    ...real,
    servePlayerSite: async (...args: Parameters<typeof real.servePlayerSite>) => {
      const up = await real.servePlayerSite(...args);
      served.then?.();
      served.then = null;
      return up;
    },
  };
});

const ROOT = process.cwd();
const HIDDEN = "isle-nobody-knows";
let tmp: string;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "table-")));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** A window: it reads the stream, and says it drew what it was told to. */
class Win {
  text = "";
  private id = crypto.randomUUID();
  private req: http.ClientRequest;
  constructor(
    private url: string,
    public draws = true,
    /** What it says is on its screen already, as a window whose stream broke off does. */
    has = "",
  ) {
    this.req = http.get(new URL(`/events?w=${this.id}${has && `&has=${has}`}`, url), (res) => {
      res.setEncoding("utf8");
      res.on("data", (d: string) => {
        this.text += d;
        const n = this.last?.site?.n;
        if (n && this.draws) void this.drew(n);
      });
      res.on("error", () => {});
    });
    this.req.on("error", () => {});
  }
  get states(): TableState[] {
    return this.text
      .split("\n\n")
      .filter((l) => l.startsWith("data: "))
      .map((l) => JSON.parse(l.slice(6)) as TableState);
  }
  get last(): TableState {
    return this.states.at(-1)!;
  }
  until = (ok: (s: TableState) => boolean) =>
    vi.waitFor(() => expect(this.states.length > 0 && ok(this.last)).toBe(true), 5000);
  /** Dark at some moment after the first time there was a map; it can be over soon. */
  wentDark = () =>
    vi.waitFor(() => {
      const first = this.states.findIndex((s) => !s.covered);
      expect(this.states.slice(first).some((s) => s.covered && !s.site)).toBe(true);
    }, 5000);
  drew = (n: number) =>
    status(new URL(`/said?w=${this.id}&n=${n}&drawn=1`, this.url).href).catch(() => {});
  close = () => this.req.destroy();
}
const seen = (map: string | null, place: string | null = null) => ({
  map,
  center: [100, 100] as [number, number],
  span: [200, 100] as [number, number],
  place,
});
/** The same as the editor sends it. */
const view = (...at: Parameters<typeof seen>): DmView => ({ ...seen(...at), by: null });
const status = (url: string, headers: Record<string, string> = {}) =>
  new Promise<number | undefined>((resolve, reject) => {
    http
      .get(url, { headers }, (r) => {
        r.resume();
        resolve(r.statusCode);
      })
      .on("error", reject);
  });

describe("on the real build", () => {
  let dir: string;
  let table: TableServer;
  let win: Win;
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "table-real-"));
    table = new TableServer({
      root: ROOT,
      places: { root: ROOT, appDir: dir, dir: path.join(dir, "table") },
      port: 0,
    });
    await table.open("sandbox");
    win = new Win(table.info().url);
    await table.idle();
  }, 180_000);
  afterAll(() => {
    win.close();
    table.shut();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("gives the window nothing of what is hidden, in no file, message or address", async () => {
    expect(table.info().failed).toBeNull();
    const content = readContent(ROOT);
    const gets = content.resolved.find((r) => r.campaign === "sandbox")!;
    // Every place the DM can be at, the hidden ones too.
    for (const m of gets.maps) table.look(view(m.id));
    for (const n of gets.notes) table.look(view(null, n.id));
    await win.until((s) => s.site !== null);
    await new Promise((r) => setTimeout(r, 100));

    const files = (d: string): string[] =>
      fs
        .readdirSync(d, { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : [path.join(d, e.name)]));
    const runs = path.join(dir, "table");
    const site = path.join(runs, fs.readdirSync(runs)[0], String(win.last.site!.n), "site");
    // The app's own code is the same for every campaign.
    const shipped = files(site).filter((f) => !f.startsWith(path.join(site, "assets") + path.sep));
    const all = [
      win.text,
      await (await fetch(table.info().url)).text(),
      ...shipped.flatMap((f) => [
        path.relative(site, f),
        fs.readFileSync(f).toString("latin1"),
        fs.readFileSync(f, "utf8"),
      ]),
    ]
      .join("\n")
      .toLowerCase();

    const has = content.known.filter((k) => k.shipsTo.has("sandbox")).flatMap((k) => k.names);
    const allowed = new Set(has.map((n) => n.toLowerCase()));
    const secret = content.known
      .filter((k) => !k.shipsTo.has("sandbox"))
      .flatMap((k) => k.names)
      .concat("Lantern Road")
      .map((n) => n.toLowerCase())
      .filter((n) => !allowed.has(n) && n.length > 3);
    expect(secret.length).toBeGreaterThan(5);
    expect(secret.filter((n) => all.includes(n))).toEqual([]);
    // The DM hears of them.
    expect(table.info().blocked?.kind).toBeDefined();
    // The pins and areas in the site are found by what the editor calls them.
    const set = content.loaded.model.worlds.flatMap((w) => w.maps);
    const by = (map: string, note: string, how: DmView["by"]) => {
      table.look({ ...seen(map, note), by: how });
      return table.info().blocked?.kind ?? null;
    };
    const wrong: unknown[] = [];
    let pins = 0;
    for (const p of gets.pins) {
      const { x, y } = set.find((m) => m.id === p.map)!.pins![p.index];
      const says = by(p.map, p.note, { kind: "pin", x, y });
      if (p.ships ? says !== null : says === null) wrong.push([p, says]);
      if (p.ships) pins++;
    }
    let areas = 0;
    for (const r of gets.regions) {
      const note = set.find((m) => m.id === r.map)!.regions!.find((x) => x.id === r.id)!.entityId;
      const says = note ? by(r.map, note, { kind: "area", id: r.id }) : null;
      if (note && (r.ships ? says !== null : says === null)) wrong.push([r, says]);
      if (note && r.ships) areas++;
    }
    expect(wrong).toEqual([]);
    expect(pins).toBeGreaterThan(0);
    expect(areas).toBeGreaterThan(0);
  });

  it("lets nobody else in", async () => {
    const { url } = table.info();
    expect(await status(`${url}events`, { Host: "evil.example" })).toBe(403);
    expect(await status(`${url}events`, { "Sec-Fetch-Site": "cross-site" })).toBe(403);
    expect(await status(url, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "iframe" })).toBe(
      403,
    );
    expect(await status(url)).toBe(200);
    expect(await status(`${url}atlas/atlas.json`)).toBe(404);
  });
});

const pinsOf = (root: string, map: string) =>
  readContent(root)
    .loaded.model.worlds.flatMap((w) => w.maps)
    .find((m) => m.id === map)!.pins!;

/** The invented world in a folder of its own, and a build that makes a site of what players get. */
function pretend(over: Partial<TableOptions> = {}) {
  const root = path.join(tmp, "repo");
  fs.cpSync(path.join(ROOT, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(ROOT, "atlas.next.config.json"),
    path.join(root, "atlas.next.config.json"),
  );
  const control = {
    /** Wait here, in the middle of the build. */
    gate: Promise.resolve(),
    fail: null as Error | null,
    builds: 0,
  };
  const build: NonNullable<TableOptions["build"]> = async (c, { campaign, own }) => {
    control.builds++;
    const site = path.join(own, "site");
    fs.mkdirSync(path.join(site, "atlas"), { recursive: true });
    const gets = readContent(root).resolved.find((r) => r.campaign === campaign)!;
    const ids = (l: readonly { id: string; ships: boolean }[]) =>
      l.filter((x) => x.ships).map(({ id }) => ({ id }));
    fs.writeFileSync(
      path.join(site, "atlas", "atlas.json"),
      JSON.stringify({
        // As the real one: new for each build.
        version: String(control.builds),
        publishedAt: new Date().toISOString(),
        ocean: {},
        maps: ids(gets.maps),
        entities: ids(gets.notes),
        placements: gets.pins
          .filter((p) => p.ships)
          .map((p) => {
            const { x, y } = pinsOf(root, p.map)[p.index];
            return { mapId: p.map, entityId: p.note, x, y };
          }),
        holds: [[...getsNow(root, campaign).says], [...getsNow(root, campaign).maps]],
      }),
    );
    fs.writeFileSync(path.join(site, "atlas", "a.webp"), "x");
    fs.writeFileSync(path.join(site, "atlas", "search-index.json"), "[]");
    fs.writeFileSync(path.join(site, "atlas", "revealed.json"), '{"ids":[]}');
    fs.writeFileSync(path.join(site, "index.html"), "<title>x</title>");
    await control.gate;
    if (c.signal.aborted) throw new Error("stopped");
    if (control.fail) throw control.fail;
    writeScansStamp({ campaign, siteDir: site, scans: ["all"] });
    return { site, store: own, name: campaign, scans: ["all"] };
  };
  const places = { root, appDir: tmp, dir: path.join(tmp, "table") };
  const make = () => new TableServer({ root, places, port: 0, build, ...over });
  return { root, control, make, places };
}
const DARK = { covered: true, making: false, site: null, view: null };
/** A watcher that hears nothing. */
class Deaf extends EventEmitter {
  close = () => {};
}
const gate = () => {
  let open = () => {};
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
};

describe("the rules", () => {
  let made: ReturnType<typeof pretend>;
  let table: TableServer;
  let win: Win;
  const maps = () => {
    const gets = readContent(made.root).resolved.find((r) => r.campaign === "sandbox")!;
    return gets.maps.filter((m) => m.ships).map((m) => m.id);
  };
  const start = async () => {
    made = pretend();
    table = made.make();
    await table.open("sandbox");
    win = new Win(table.info().url);
  };
  afterEach(() => {
    win.close();
    table.close();
  });

  it("serves nothing before every scan has passed", async () => {
    made = pretend();
    const g = gate();
    made.control.gate = g.wait;
    table = made.make();
    await table.open("sandbox");
    win = new Win(table.info().url);
    table.look(view(null));
    await win.until((s) => s.covered);
    // Nothing more than that: no name, no reason.
    expect(win.last).toEqual({ ...DARK, run: win.last.run, making: true });
    g.open();
    await win.until((s) => !s.covered);
    expect(win.last.making).toBe(false);
    expect(await status(win.last.site!.url)).toBe(200);
    expect(win.last.view).toEqual(seen(null));
  });

  it("puts up nothing when a scan fails, and tells only the DM why", async () => {
    made = pretend();
    made.control.fail = new JobFailure([{ message: `Players could read ${HIDDEN}` }]);
    table = made.make();
    await table.open("sandbox");
    win = new Win(table.info().url);
    await table.idle();
    await win.until((s) => s.covered);
    expect(win.last.site).toBeNull();
    expect(win.text).not.toContain(HIDDEN);
    expect(table.info().failed).toEqual([{ message: `Players could read ${HIDDEN}` }]);
    const left = fs
      .readdirSync(made.places.dir)
      .flatMap((d) => fs.readdirSync(path.join(made.places.dir, d)));
    expect(left).toEqual([]);
  });

  it("stays where it was for a hidden map", async () => {
    await start();
    table.look(view(maps()[0]));
    await win.until((s) => s.view?.map === maps()[0]);
    table.look(view(HIDDEN));
    table.look(view(null));
    await win.until((s) => s.view?.map === null);
    expect(win.text).not.toContain(HIDDEN);
    expect(win.states.filter((s) => s.view).map((s) => s.view!.map)).toContain(maps()[0]);
  });

  it("goes nowhere on Hold, and to the DM's place after it", async () => {
    await start();
    await win.until((s) => !s.covered);
    table.look(view(null));
    await table.mode("hold");
    table.look(view(maps()[0]));
    await new Promise((r) => setTimeout(r, 100));
    expect(win.last.view).toEqual(seen(null));
    await table.mode("follow");
    await win.until((s) => s.view?.map === maps()[0]);
  });

  it("is dark on Blank, and goes back to the mode before", async () => {
    await start();
    await win.until((s) => !s.covered);
    await table.mode("hold");
    await table.mode("blank");
    await win.until((s) => s.covered);
    expect(table.info()).toMatchObject({ mode: "blank", before: "hold" });
    await table.mode("hold");
    await win.until((s) => !s.covered);
  });

  it("gives a second window the whole state at once", async () => {
    await start();
    table.look(view(null));
    await win.until((s) => !s.covered && s.view !== null);
    const other = new Win(table.info().url);
    await other.until((s) => !s.covered);
    expect(other.states).toEqual([win.last]);
    expect(table.info().windows).toBe(2);
    other.close();
  });

  it("goes dark for another campaign, and takes the first one off its port", async () => {
    await start();
    await win.until((s) => !s.covered);
    const { url, n } = win.last.site!;
    const g = gate();
    made.control.gate = g.wait;
    await table.open("main");
    await win.until((s) => s.covered);
    expect(win.last.site).toBeNull();
    await expect(status(url)).rejects.toThrow();
    g.open();
    await win.until((s) => s.site !== null && s.site.n > n);
  });

  const FILE = "content-next/_atlas/campaigns/sandbox.yaml";
  const edit = (from: string | RegExp, to: string, file = FILE) => {
    const p = path.join(made.root, file);
    const text = fs.readFileSync(p, "utf8");
    const next = text.replace(from, to);
    expect(next).not.toBe(text);
    fs.writeFileSync(p, next);
  };
  const WORLD = "content-next/quessaly/_atlas/world.yaml";
  const MARRA = "note: marra-quillon, x: 60, y: 180, visibility: ";
  const byPin = (x = 60): DmView => ({
    ...seen("oskmark", "marra-quillon"),
    by: { kind: "pin", x, y: 180 },
  });
  const HIDE = ["state: fogged", "state: unknown"] as const;
  const REVEAL = ["[300, 0], [300, 400]", "[400, 0], [400, 400]"] as const;
  const shown = async () => {
    await start();
    table.look(view(null));
    await win.until((s) => !s.covered && s.view !== null);
    // The copy of the content was only just made: let the watcher get over it.
    await new Promise((r) => setTimeout(r, 400));
    await table.idle();
    return win.last.site!;
  };

  it("goes dark for a hide before anything is built, and comes back without it", async () => {
    const { url, n } = await shown();
    const g = gate();
    made.control.gate = g.wait;
    edit(...HIDE);
    await win.until((s) => s.covered);
    // Dark, and not a word that something is on its way.
    expect(win.last).toEqual({ ...DARK, run: win.last.run });
    await expect(status(url)).rejects.toThrow();
    expect(table.info()).toMatchObject({ hid: true, shows: null });
    g.open();
    await win.until((s) => !s.covered && s.site!.n > n);
    expect(win.last.view).toEqual(seen(null));
    expect(table.info().hid).toBe(false);
  });

  it.each(["follow", "hold"] as const)(
    "a hidden pin's card stays away after the dark, also when its note is the players' (%s)",
    async (mode) => {
      await shown();
      table.look(byPin());
      await win.until((s) => s.view?.place === "marra-quillon");
      // For the name on its card.
      expect(win.last.view).toEqual({ ...seen("oskmark", "marra-quillon"), pin: [60, 180] });
      await table.mode(mode);
      edit(`${MARRA}player`, `${MARRA}dm`, WORLD);
      await win.wentDark();
      await win.until((s) => !s.covered);
      expect(win.last.view).toEqual(seen("oskmark"));
      await table.mode("follow");
      expect(table.info().blocked).toEqual({ kind: "pin", id: "marra-quillon" });
      // Picked once more, from elsewhere.
      table.look(view(null));
      await win.until((s) => s.view?.map === null);
      table.look(byPin());
      await new Promise((r) => setTimeout(r, 100));
      expect(win.last.view).toEqual(seen(null));
      expect(win.text).not.toContain('"by"');
    },
  );

  it("a hidden pin that is let go while its text is open keeps the card away on every map", async () => {
    await shown();
    // All its pins are the players', then none is, and then there is none.
    table.look(view(null, "marra-quillon"));
    await win.until((s) => s.view?.place === "marra-quillon");
    edit(`${MARRA}player`, `${MARRA}dm`, WORLD);
    await win.wentDark();
    await win.until((s) => !s.covered);
    expect(win.last.view).toEqual(seen(null));
    table.look(byPin());
    const from = win.states.length;
    // Its own map, outer ones and the ocean, and an inner one.
    for (const map of ["oskmark", "quessaly-world", null, "brindlecross"]) {
      table.look(view(map, "marra-quillon"));
      expect(table.info().blocked).toMatchObject(
        maps().includes(map!) || map === null
          ? { kind: "card", id: "marra-quillon" }
          : { kind: "map" },
      );
    }
    await new Promise((r) => setTimeout(r, 100));
    expect(win.states.slice(from).every((s) => !s.view?.place)).toBe(true);
    edit(`      - { ${MARRA}dm }\n`, "", WORLD);
    table.look(view(null, "marra-quillon"));
    await win.until((s) => s.view?.place === "marra-quillon");
  });

  it.each(["follow", "hold"] as const)(
    "a hidden pin that is new, on any map, counts before its version is up (%s)",
    async (mode) => {
      await shown();
      table.look(view("oskmark", "marra-quillon"));
      await win.until((s) => s.view?.place === "marra-quillon");
      await table.mode(mode);
      const g = gate();
      made.control.gate = g.wait;
      const arch = "      - { note: the-lantern-arch";
      edit(arch, `      - { note: marra-quillon, x: 9, y: 9, visibility: dm }\n${arch}`, WORLD);
      edit(...REVEAL);
      if (mode === "follow") {
        await vi.waitFor(() => expect(table.info().blocked?.kind).toBe("card"), 5000);
        expect(table.info().building).toBe(true);
      }
      g.open();
      const { n } = win.last.site!;
      if (mode === "hold") {
        await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
        await table.show();
      }
      await win.until((s) => s.site!.n > n);
      expect(win.last.view).toEqual(seen("oskmark"));
      // The one they have, picked.
      await table.mode("follow");
      table.look(byPin());
      await win.until((s) => s.view?.place === "marra-quillon");
    },
  );

  const SECRET = "content-next/quessaly/npcs/";
  it("a version that is the one on the table is dropped", async () => {
    const { n, url } = await shown();
    await table.mode("hold");
    const gets = readContent(made.root).resolved.find((r) => r.campaign === "sandbox")!;
    const hidden = new Set(gets.notes.filter((x) => !x.ships).map((x) => `${x.id}.md`));
    const file = fs.readdirSync(path.join(made.root, SECRET)).find((f) => hidden.has(f))!;
    const builds = made.control.builds;
    fs.appendFileSync(path.join(made.root, SECRET, file), "\nThe king is a ghost.\n");
    await vi.waitFor(() => expect(made.control.builds).toBe(builds + 1), 5000);
    await table.idle();
    expect(table.info()).toMatchObject({ ready: false, building: false, dark: false });
    expect(win.last).toMatchObject({ covered: false, site: { n } });
    expect(await status(`${new URL(url).origin}/atlas/atlas.json`)).toBe(200);
    const left = fs
      .readdirSync(made.places.dir)
      .flatMap((d) => fs.readdirSync(path.join(made.places.dir, d)));
    expect(left).toEqual([String(n)]);
    // It counts as made from what the content is now: the next one is looked at as ever.
    append("\nThe king is well.\n");
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    await table.show();
    await win.until((s) => s.site!.n > n);
  });

  it("tells the DM of a window that is dark, also when a version is up", async () => {
    await shown();
    await table.mode("hold");
    expect(table.info().dark).toBe(false);
    append("\nThe king is a ghost.\n");
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    expect(table.info().dark).toBe(false);
    // The table is loaded anew.
    win.close();
    win = new Win(table.info().url);
    await win.until((s) => s.covered);
    await vi.waitFor(() => expect(table.info()).toMatchObject({ windows: 1, dark: true }), 5000);
    expect(table.info().shows).not.toBeNull();
    await table.show();
    expect(table.info().dark).toBe(false);
  });

  it("goes dark for a hide on Hold too, comes back by itself, and where it was", async () => {
    await shown();
    await table.mode("hold");
    edit(...HIDE);
    await win.wentDark();
    await win.until((s) => !s.covered);
    expect(win.last.view).toEqual(seen(null));
    expect(table.info()).toMatchObject({ mode: "hold", ready: false });
  });

  it("stays dark on Hold when the version without it shows something new as well", async () => {
    await shown();
    await table.mode("hold");
    edit(...HIDE);
    edit("  tallowford:", "  skerrow-isles:\n    state: open\n  tallowford:");
    await win.until((s) => s.covered);
    await table.idle();
    expect(table.info()).toMatchObject({ ready: true, hid: true });
    expect(win.last.covered).toBe(true);
    await table.show();
    await win.until((s) => !s.covered);
  });

  it("keeps the old version when a reveal fails, and the dark when a hide does", async () => {
    const { n } = await shown();
    made.control.fail = new JobFailure([{ message: "Two places share a name." }]);
    edit(...REVEAL);
    await vi.waitFor(() => expect(table.info().failed).not.toBeNull(), 5000);
    expect(win.last).toMatchObject({ covered: false, site: { n } });
    edit(...HIDE);
    await win.until((s) => s.covered);
    await table.idle();
    expect(win.last.covered).toBe(true);
    expect(table.info()).toMatchObject({
      hid: true,
      failed: [{ message: "Two places share a name." }],
    });
  });

  it("goes dark when the content can't be read", async () => {
    await shown();
    edit("id: sandbox", "id: [");
    await win.until((s) => s.covered);
  });

  it("never serves a version whose content changed while it was built", async () => {
    const { n } = await shown();
    const g = gate();
    made.control.gate = g.wait;
    const builds = made.control.builds;
    edit(...REVEAL);
    await vi.waitFor(() => expect(made.control.builds).toBe(builds + 1), 5000);
    edit("[400, 0], [400, 400]", "[500, 0], [500, 400]");
    g.open();
    await win.until((s) => s.site !== null && s.site.n > n);
    await table.idle();
    const now = fs.readFileSync(path.join(made.root, FILE), "utf8");
    expect(now).toContain("[500, 0]");
    expect(made.control.builds).toBeGreaterThan(builds + 1);
    // Only the last one was ever told of.
    expect(new Set(win.states.flatMap((s) => (s.site ? [s.site.n] : []))).size).toBe(2);
  });

  it("a reveal waits for Show now on Hold, and comes by itself without it", async () => {
    const { n } = await shown();
    await table.mode("hold");
    edit(...REVEAL);
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    expect(win.last.site!.n).toBe(n);
    await table.show();
    await win.until((s) => s.site!.n > n);
    expect(table.info()).toMatchObject({ mode: "hold", ready: false });
    await table.mode("follow");
    const second = win.last.site!.n;
    edit("[400, 0], [400, 400]", "[500, 0], [500, 400]");
    await win.until((s) => s.site!.n > second);
    expect(win.states.slice(1).every((s, i) => !s.covered || win.states[i].covered)).toBe(true);
  });

  it("Show now never puts up what was hidden a moment before", async () => {
    await shown();
    await table.mode("hold");
    edit(...REVEAL);
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    const waiting = made.control.builds;
    edit(...HIDE);
    await new Promise((r) => setTimeout(r, 60));
    await table.show();
    await win.wentDark();
    await table.idle();
    expect(win.states.some((s) => s.site && s.site.n === waiting)).toBe(false);
  });

  it.each(["show", "follow"] as const)(
    "a version that waits goes when its text is taken out again (%s)",
    async (how) => {
      await shown();
      await table.mode("hold");
      const note = "content-next/quessaly/places/the-lantern-arch.md";
      const file = path.join(made.root, note);
      const plain = fs.readFileSync(file, "utf8");
      fs.writeFileSync(file, `${plain}\nThe king is a ghost.\n`);
      await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
      const withText = made.control.builds;
      const g = gate();
      made.control.gate = g.wait;
      // Not quite as it was: a new build has to be made.
      fs.writeFileSync(file, `${plain}\nThe king is well.\n`);
      await vi.waitFor(() => expect(made.control.builds).toBe(withText + 1), 5000);
      expect(table.info().ready).toBe(false);
      await (how === "show" ? table.show() : table.mode("follow"));
      g.open();
      await table.idle();
      await table.show();
      await win.until((s) => s.site!.n > withText);
      expect(win.states.some((s) => s.site?.n === withText)).toBe(false);
    },
  );

  const NOTE = "content-next/quessaly/places/the-lantern-arch.md";
  const append = (text: string) => fs.appendFileSync(path.join(made.root, NOTE), text);
  const dataOf = (url: string) =>
    Promise.all(
      [
        "/atlas/atlas.json",
        "/atlas/search-index.json",
        "/atlas/revealed.json",
        "/ATLAS/atlas.JSON",
        "/%61tlas//atlas.json?x=1",
      ].map(async (p) => {
        const code = await status(new URL(url).origin + p);
        // Where capitals count (Linux), there is no such file.
        return p.startsWith("/ATLAS") && code === 404 ? 410 : code;
      }),
    );

  it.each(["waits on Hold", "can't be built"] as const)(
    "text that changed is handed to nobody any more while its next version %s",
    async (why) => {
      const { url, n } = await shown();
      const { origin } = new URL(url);
      expect(await status(`${origin}/atlas/atlas.json`)).toBe(200);
      if (why === "waits on Hold") await table.mode("hold");
      else made.control.fail = new JobFailure([{ message: "Two places share a name." }]);
      append("\nThe king is a ghost.\n");
      await vi.waitFor(() => {
        const { ready, failed } = table.info();
        expect(ready || failed).toBeTruthy();
      }, 5000);
      expect(await dataOf(url)).toEqual([410, 410, 410, 410, 410]);
      // What is up stays, with its pictures.
      expect(win.last).toMatchObject({ covered: false, site: { n } });
      expect(await status(`${origin}/atlas/a.webp`)).toBe(200);
      // A page that asks again is dark.
      const again = new Win(table.info().url);
      await again.until((s) => s.covered);
      expect(again.states).toEqual([expect.objectContaining({ site: null, view: null })]);
      table.look(view(maps()[0]));
      await new Promise((r) => setTimeout(r, 50));
      expect(again.states.every((s) => s.covered && !s.site)).toBe(true);
      expect(win.last.covered).toBe(false);
      made.control.fail = null;
      if (why === "waits on Hold") await table.show();
      else append("\nOr not.\n");
      await again.until((s) => !s.covered && s.site!.n > n);
      expect(await status(`${new URL(again.last.site!.url).origin}/atlas/atlas.json`)).toBe(200);
      again.close();
    },
  );

  it("a window that was told of a version and didn't draw it is dark once its text changed", async () => {
    const { n } = await shown();
    win.draws = false;
    edit(...REVEAL);
    await win.until((s) => s.site!.n > n);
    await table.mode("hold");
    const next = win.last.site!.n;
    const other = new Win(table.info().url);
    await other.until((s) => s.site?.n === next);
    await new Promise((r) => setTimeout(r, 50));
    const file = path.join(made.root, NOTE);
    const plain = fs.readFileSync(file, "utf8");
    append("\nThe king is a ghost.\n");
    await win.until((s) => s.covered && s.site === null && s.view === null);
    // Said too late: that frame is gone.
    await win.drew(next);
    table.look(view(maps()[0]));
    await new Promise((r) => setTimeout(r, 100));
    expect(win.last.site).toBeNull();
    // The one beside it did draw it.
    expect(other.last).toMatchObject({ covered: false, site: { n: next } });
    await table.idle();
    // Taken back: both have it again.
    fs.writeFileSync(file, plain);
    await win.until((s) => !s.covered && s.site!.n === next);
    expect(other.states.slice(1).every((s) => s.site?.n === next)).toBe(true);
    other.close();
  });

  it("a window whose stream breaks off keeps what it drew, and one of another run is dark", async () => {
    const { url, n } = await shown();
    table.look(view("oskmark", "the-lantern-arch"));
    await win.until((s) => s.view?.place === "the-lantern-arch");
    await table.mode("hold");
    append("\nThe king is a ghost.\n");
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    const { run } = win.last;
    win.close();
    win = new Win(table.info().url, true, `${run}:${n}`);
    await win.until((s) => s.site?.n === n);
    // The text of the open card changed: it closes. And nobody gets the old text.
    expect(win.states).toEqual([{ ...DARK, run, covered: false, site: { n, url }, view: seen("oskmark") }]); // prettier-ignore
    expect(await status(`${new URL(url).origin}/atlas/atlas.json`)).toBe(410);
    for (const has of [`other:${n}`, `${run}:${n + 1}`, `${run}:`, run, `${n}`]) {
      const other = new Win(table.info().url, true, has);
      await other.until((s) => s.covered);
      expect(other.states, has).toEqual([{ ...DARK, run }]);
      other.close();
    }
  });

  it.each(["follow", "hold"] as const)(
    "an open card goes when its note gets a hidden pin, before the next version (%s)",
    async (mode) => {
      const { n } = await shown();
      table.look(view("oskmark", "marra-quillon"));
      await win.until((s) => s.view?.place === "marra-quillon");
      await table.mode(mode);
      const g = gate();
      made.control.gate = g.wait;
      const arch = "      - { note: the-lantern-arch";
      edit(arch, `      - { note: marra-quillon, x: 9, y: 9, visibility: dm }\n${arch}`, WORLD);
      await win.until((s) => !s.view?.place);
      expect(win.last).toMatchObject({ covered: false, site: { n }, view: seen("oskmark") });
      g.open();
      await table.idle();
      expect(win.last.view).toEqual(seen("oskmark"));
    },
  );

  it.each([
    ["follow", "comes"],
    ["hold", "comes"],
    ["follow", "moves"],
    ["hold", "moves"],
  ] as const)("on %s an open card stays when a pin players get %s", async (mode, what) => {
    const { n } = await shown();
    table.look(view("oskmark", "marra-quillon"));
    await win.until((s) => s.view?.place === "marra-quillon");
    await table.mode(mode);
    const from = win.states.length;
    const g = gate();
    made.control.gate = g.wait;
    const builds = made.control.builds;
    const arch = "      - { note: the-lantern-arch";
    if (what === "comes") {
      edit(arch, `      - { note: marra-quillon, x: 9, y: 9, visibility: player }\n${arch}`, WORLD);
    } else edit(`${MARRA}player`, `${MARRA.replace(/x: \d+/, "x: 11")}player`, WORLD);
    await vi.waitFor(() => expect(made.control.builds).toBe(builds + 1), 5000);
    expect(win.last).toMatchObject({ covered: false, site: { n } });
    g.open();
    await table.idle();
    await table.show();
    await win.until((s) => s.site!.n > n);
    expect(win.states.slice(from).map((s) => s.view?.place)).not.toContain(null);
    expect(win.states.slice(from).every((s) => !s.covered)).toBe(true);
  });

  it("hands the text out again when it is as it was", async () => {
    const { url } = await shown();
    await table.mode("hold");
    const file = path.join(made.root, NOTE);
    const plain = fs.readFileSync(file, "utf8");
    append("\nThe king is a ghost.\n");
    await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
    const again = new Win(table.info().url);
    await again.until((s) => s.covered);
    fs.writeFileSync(file, plain);
    await again.until((s) => !s.covered);
    expect(await status(`${new URL(url).origin}/atlas/atlas.json`)).toBe(200);
    again.close();
  });

  it.each(["opened", "restarted"] as const)(
    "with nothing up yet on Hold, a change makes the version that waits anew (%s)",
    async (how) => {
      await shown();
      await table.mode("hold");
      if (how === "restarted") {
        win.close();
        table.shut();
        table = made.make();
        await table.resume();
        win = new Win(table.info().url);
      } else {
        // Hold is pressed before the first version is there.
        table.close();
        const g = gate();
        made.control.gate = g.wait;
        await table.open("sandbox");
        await table.mode("hold");
        win.close();
        win = new Win(table.info().url);
        g.open();
      }
      await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
      expect(table.info().shows).toBeNull();
      const builds = made.control.builds;
      append("\nOne more line.\n");
      await vi.waitFor(() => expect(made.control.builds).toBeGreaterThan(builds), 5000);
      await vi.waitFor(() => expect(table.info().ready).toBe(true), 5000);
      await table.show();
      await win.until((s) => !s.covered);
    },
  );

  it("looks at the content once more before a version goes up", async () => {
    await shown();
    // The change isn't told of: the watcher is late.
    const quiet = vi.spyOn(fs, "watch").mockImplementation(() => new Deaf() as never);
    table.close();
    let early = "";
    served.then = () => {
      early = fs
        .readdirSync(made.places.dir)
        .flatMap((d) => fs.readdirSync(path.join(made.places.dir, d)))[0];
      edit(...HIDE);
    };
    await table.open("sandbox");
    win.close();
    win = new Win(table.info().url);
    await win.until((s) => !s.covered);
    expect(Number(early)).toBeGreaterThan(0);
    expect(win.states.flatMap((s) => (s.site ? [s.site.n] : []))).not.toContain(Number(early));
    quiet.mockRestore();
  });

  it("goes dark when it can't hear of changes, and comes back when it can", async () => {
    const { n } = await shown();
    table.close();
    const ears: Deaf[] = [];
    let works = true;
    const watch = vi.spyOn(fs, "watch").mockImplementation(() => {
      if (!works) throw new Error("no more watchers");
      ears.push(new Deaf());
      return ears.at(-1) as never;
    });
    await table.open("sandbox");
    win.close();
    win = new Win(table.info().url);
    await win.until((s) => !s.covered);
    // Once broken, it listens again.
    ears[0].emit("error", new Error("broken"));
    await vi.waitFor(() => expect(ears.length).toBe(2));
    await table.idle();
    expect(win.last.covered).toBe(false);
    works = false;
    ears[1].emit("error", new Error("broken"));
    await win.until((s) => s.covered && s.site === null);
    expect(table.info().failed).toHaveLength(1);
    works = true;
    await win.until((s) => !s.covered && s.site!.n > n);
    expect(table.info().failed).toBeNull();
    watch.mockRestore();
  });

  it("leaves the files of another dev server alone, and takes those of one that is gone", async () => {
    await shown();
    const gone = path.join(made.places.dir, "999999999-x", "1");
    fs.mkdirSync(gone, { recursive: true });
    // As the first ones were called.
    const nameless = path.join(made.places.dir, "7");
    fs.mkdirSync(nameless);
    const { url } = win.last.site!;
    const memory = fs.readFileSync(`${made.places.dir}.json`, "utf8");
    const second = made.make();
    expect(fs.existsSync(gone)).toBe(false);
    expect(fs.existsSync(nameless)).toBe(false);
    expect(await status(url)).toBe(200);
    second.close();
    expect(fs.readFileSync(`${made.places.dir}.json`, "utf8")).toBe(memory);
    expect(await status(url)).toBe(200);
  });

  it("covers after a restart until a build passes", async () => {
    await shown();
    await table.mode("hold");
    win.close();
    table.shut();
    const g = gate();
    made.control.gate = g.wait;
    table = made.make();
    await table.resume();
    const builds = made.control.builds;
    expect(table.info()).toMatchObject({ campaign: "sandbox", mode: "hold", building: false });
    win = new Win(table.info().url);
    await win.until((s) => s.covered);
    await vi.waitFor(() => expect(made.control.builds).toBe(builds + 1), 5000);
    expect(win.last.site).toBeNull();
    g.open();
    await table.idle();
    await table.show();
    await win.until((s) => !s.covered);
  });
});
