// @vitest-environment node
/**
 * R-123, part 5: the table's server on the invented world. One real build with every scan, for what
 * the window can get at; the rules round it with a build that only pretends.
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { TableState, TableView } from "@/atlas/table/messages";
import { readContent } from "../../../scripts/atlas/editor-publish/content";
import { JobFailure } from "../../../scripts/atlas/editor-publish/jobs";
import { writeScansStamp } from "../../../scripts/atlas/scansStamp";
import { TableServer, type TableOptions } from "../../../scripts/atlas/table";

vi.mock("../../../scripts/atlas/liveContent", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/liveContent")>();
  return { ...real, editorConfigFile: () => real.TEST_WORLD_CONFIG };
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
  private req: http.ClientRequest;
  constructor(private url: string) {
    this.req = http.get(new URL("/events", url), (res) => {
      res.setEncoding("utf8");
      res.on("data", (d: string) => (this.text += d));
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
  close = () => this.req.destroy();
}
const view = (map: string | null, place: string | null = null): TableView => ({
  map,
  center: [100, 100],
  span: [200, 100],
  place,
});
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
    const site = path.join(dir, "table", String(win.last.site!.n), "site");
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
      JSON.stringify({ ocean: {}, maps: ids(gets.maps), entities: ids(gets.notes) }),
    );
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
    expect(win.last).toMatchObject({ covered: true, site: null, view: null });
    g.open();
    await win.until((s) => !s.covered);
    expect(await status(win.last.site!.url)).toBe(200);
    expect(win.last.view).toEqual(view(null));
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
    expect(fs.readdirSync(made.places.dir)).toEqual([]);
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
    table.mode("hold");
    table.look(view(maps()[0]));
    await new Promise((r) => setTimeout(r, 100));
    expect(win.last.view).toEqual(view(null));
    table.mode("follow");
    await win.until((s) => s.view?.map === maps()[0]);
  });

  it("is dark on Blank, and goes back to the mode before", async () => {
    await start();
    await win.until((s) => !s.covered);
    table.mode("hold");
    table.mode("blank");
    await win.until((s) => s.covered);
    expect(table.info()).toMatchObject({ mode: "blank", before: "hold" });
    table.mode("hold");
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
});
