// @vitest-environment node
/**
 * R-85: a marker word in every hidden field of an invented atlas, and none of
 * them in what players get, in any file, however it is written. Then one
 * hidden thing at a time on a small atlas: each is left out or stops the build.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load } from "js-yaml";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { KEYS } from "@/atlas/content/schemaV2";
import { CAMPAIGNS, M, markerWorld, markersIn, marks, storeOf } from "@/test/helpers/markerWorld";
import { pngWithText } from "@/test/helpers/pngWithText";
import { tinyOgg } from "@/test/helpers/tinyOgg";
import { buildAtlas, runBuild } from "../../../scripts/build-atlas";
import { scanTasks } from "../../../scripts/atlas/scanRegistry";

const tmps: string[] = [];
const tmp = () => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "atlas-r85-")));
  tmps.push(d);
  return d;
};
afterAll(() => tmps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

let said = "";
beforeEach(() => {
  said = "";
  for (const k of ["log", "warn", "error"] as const)
    vi.spyOn(console, k).mockImplementation((...a) => void (said += `${a.join(" ")}\n`));
});
afterEach(() => vi.restoreAllMocks());

const build = (root: string) => runBuild({ player: true, strict: true }, root);
const atlasOf = (root: string, c: (typeof CAMPAIGNS)[number]) =>
  JSON.parse(fs.readFileSync(path.join(storeOf(root, c), "atlas.json"), "utf8"));

describe("a marker in every hidden field", () => {
  const root = tmp();
  beforeAll(async () => {
    marks.clear();
    await markerWorld(root);
    for (const k of ["log", "warn", "error"] as const) vi.spyOn(console, k).mockReturnValue();
    expect(await build(root)).toMatchObject({ ok: true });
  }, 60_000);

  it("the atlas uses every field the schema knows, so a new one needs a marker too", () => {
    const used = new Map(Object.keys(KEYS).map((k) => [k, new Set<string>()]));
    type Obj = Record<string, any>;
    const see = (kind: keyof typeof KEYS, v: Obj | undefined) => {
      for (const k of Object.keys(v ?? {})) used.get(kind)!.add(k);
      return v ?? {};
    };
    const each = (kind: keyof typeof KEYS, list: unknown) =>
      Object.values((list ?? {}) as Obj).map((v) => see(kind, v as Obj));
    const read = (rel: string) =>
      load(fs.readFileSync(path.join(root, "content", rel), "utf8")) as Obj;

    const atlas = see("atlas", read("_atlas/atlas.yaml"));
    see("bed", see("oceanSound", see("ocean", atlas.ocean).sound).bed);
    each("onOcean", atlas.onOcean);
    for (const c of CAMPAIGNS)
      each("campaignMap", see("campaign", read(`_atlas/campaigns/${c}.yaml`)).maps);
    for (const id of atlas.worlds) {
      const w = see("world", read(`${id}/_atlas/world.yaml`));
      see("worldBlock", w.world);
      each("month", see("calendar", w.calendar).months);
      see("credits", w.credits);
      each("assetCredit", w.assetCredits);
      see("import", w.import);
      see("water", w.water);
      each("noteOverride", w.notes);
      for (const m of each("map", w.maps)) {
        for (const l of each("layer", m.layers)) see("blend", l.blend);
        for (const k of ["scale", "zoom", "grid", "soundscape", "frame"] as const) see(k, m[k]);
        each("region", m.regions);
        for (const r of each("route", m.routes)) {
          each(
            "waypoint",
            r.waypoints.filter((p: unknown) => !Array.isArray(p)),
          );
        }
        for (const p of each("pin", m.pins)) see("pinStyle", p.pin);
        for (const s of each("soundArea", m.sound)) see("bed", s.bed);
      }
    }
    const missing = Object.entries(KEYS).flatMap(([kind, keys]) =>
      keys.filter((k) => !used.get(kind)!.has(k)).map((k) => `${kind}.${k}`),
    );
    expect(missing).toEqual([]);
  });

  it.each(CAMPAIGNS)("%s gets the blended picture and not its recipe", (c) => {
    const text = fs.readFileSync(path.join(storeOf(root, c), "atlas.json"), "utf8");
    expect(text).toContain('"blended":true');
    for (const n of [
      "0.05234",
      "0.21234",
      "0.07234",
      "0.51235",
      "0.61234",
      "0.51234",
      "0.41234",
      "0.31236",
      "0.71236",
    ])
      expect(text).not.toContain(n);
    expect(text).not.toMatch(/"(blend|into|leaveOut|reach|texture|trim)"/);
  });

  it.each(CAMPAIGNS)("%s gets none of the words it may not see", (c) => {
    expect(marks.size).toBeGreaterThan(500);
    expect(markersIn(storeOf(root, c), c)).toEqual([]);
  });

  it("the ocean's sound reaches alpha as a hashed bed, and nothing says to bravo that there is one", () => {
    const { sound } = atlasOf(root, "alpha").ocean;
    const hashed = expect.stringMatching(/^atlas\/assets\/audio\/[0-9a-f]{8}\.ogg$/);
    expect(sound).toEqual({ bed: { src: hashed, srcFallback: hashed, gain: 0.61237 } });
    const file = (c: (typeof CAMPAIGNS)[number], src: string) =>
      path.join(storeOf(root, c), src.replace(/^atlas\//, ""));
    for (const src of [sound.bed.src, sound.bed.srcFallback]) {
      expect(fs.existsSync(file("alpha", src))).toBe(true);
      expect(fs.existsSync(file("bravo", src))).toBe(false);
      for (const name of ["atlas.json", "search-index.json"])
        expect(fs.readFileSync(file("bravo", name), "utf8")).not.toContain(path.basename(src));
    }
    expect(atlasOf(root, "bravo").ocean).not.toHaveProperty("sound");
  });

  it("alpha does get what only bravo may not see, so the search has something to find", () => {
    expect(markersIn(storeOf(root, "alpha"), "bravo").length).toBeGreaterThan(40);
  });

  it.each(CAMPAIGNS)("%s: nothing says how much is hidden", (c) => {
    const atlas = atlasOf(root, c);
    expect(atlas).not.toHaveProperty("buildReport");
    for (const m of atlas.maps) expect(m.soundscape?.areas, m.id).not.toEqual([]);
  });

  it("every scan of the stores passes", async () => {
    for (const t of scanTasks({
      root,
      configPath: path.join(root, "atlas.config.json"),
      contentDir: path.join(root, "content"),
    })) {
      if (t.dir?.includes("dist-campaigns")) continue;
      expect(await t.run(), `${t.label}\n${said}`).toBe(0);
    }
  }, 60_000);
});

describe("one hidden thing at a time", () => {
  const YAML = "_atlas/world.yaml";
  const INN = "title: Inn\natlas: { visibility: player }";
  let root = "";
  const put = (rel: string, body: string | Buffer) => {
    const f = path.join(root, "content", rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, body);
  };
  const note = (rel: string, head: string, body = "x") =>
    put(`vale/${rel}`, `---\n${head}\n---\n${body}\n`);
  const inn = (body: string) => note("inn.md", INN, `Ale.\n\n${body}\n\nEnd.`);
  const edit = (from: string, to: string) => {
    const f = path.join(root, "content/vale", YAML);
    const text = fs.readFileSync(f, "utf8");
    expect(text).toContain(from);
    fs.writeFileSync(f, text.replace(from, to));
  };
  const picture = (n: number) => {
    // Noise, which a PNG can't make smaller; the same each time.
    let x = 1;
    const raw = Buffer.from(
      Array.from({ length: n * n * 3 }, () => (x = (x * 48271) % 2147483647) & 255),
    );
    return sharp(raw, { raw: { width: n, height: n, channels: 3 } })
      .png()
      .toBuffer();
  };

  beforeEach(async () => {
    marks.clear();
    root = tmp();
    fs.writeFileSync(
      path.join(root, "atlas.config.json"),
      JSON.stringify({ contentRoot: "content", outputDir: ".atlas-campaigns", defaultWorld: "vale", hosting: "private", pagesCampaign: "alpha", include: ["**/*.md"], exclude: ["**/_dm/**"] }), // prettier-ignore
    );
    put(
      "_atlas/atlas.yaml",
      "schemaVersion: 2\nocean: { width: 3000, height: 2000, sea: default }\nworlds: [vale]\ncampaigns: [alpha, bravo]\nonOcean: [{ map: top, x: 0, y: 0, scale: 1, rotation: 0 }]\n",
    );
    for (const c of CAMPAIGNS) {
      put(
        `_atlas/campaigns/${c}.yaml`,
        `id: ${c}\nname: The ${c} table\nnotes: vault\nmaps: { top: { state: open } }\n`,
      );
    }
    put(
      `vale/${YAML}`,
      `schemaVersion: 2
world: { id: vale, name: The Vale }
maps:
  - id: top
    name: Top
    width: 400
    height: 300
    visibility: player
    layers: [{ id: base, src: images/top.png, x: 0, y: 0, width: 400, height: 300 }]
    scale: { unitsPerPixel: 1, unitLabel: mi }
    zoom: { min: -1, max: 4 }
    pins: [{ note: inn, x: 10, y: 10, visibility: player }]
    regions: []
`,
    );
    put("vale/_atlas/images/top.png", await picture(40));
    note("inn.md", INN, "Ale.");
  });

  const vex = (file: string) => note(`${M(file)}.md`, "title: Vex\natlas: { visibility: dm }");
  const link = (file: string) => `Pays [[${M(file)}|${M(`${file}words`)}]] and [[Vex]]`;

  const LEFT_OUT: Record<string, () => void | Promise<void>> = {
    // What a build says about hidden notes.
    "a warning's folder and file name": () =>
      note(
        `${M("folder")}/${M("file")}.md`,
        'title: Quiet One\natlas: { visibility: dm, tags: "a, b" }',
      ),
    "a warning's quoted value": () =>
      note(
        "q.md",
        `title: Quiet One\natlas: { visibility: dm, relationships: [{ entity: inn, type: x, visibility: ${M("value")} }] }`,
      ),
    "a warning's secret id": () =>
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, secrets: [{ id: ${M("secretid")}, password: p }] }`,
      ),
    "a big map picture's file name": async () => {
      put(`vale/_atlas/images/${M("bigfile")}.png`, await picture(1400));
      edit("top.png", `${M("bigfile")}.png`);
    },
    // Links to a hidden note, outside a note's text.
    ...Object.fromEntries(
      ["summary", "race", "credit", "type", "date"].map((k) => [
        `a link in ${k}`,
        () => {
          vex("file");
          note("inn.md", `title: Inn\natlas: { visibility: player, ${k}: "${link("file")}" }`);
        },
      ]),
    ),
    "a link in aliases and tags": () => {
      vex("file");
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, aliases: ["${link("file")}"], tags: ["${link("file")}"] }`,
      );
    },
    "a link in the player profile": () => {
      vex("file");
      const s = `"${link("file")}"`;
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, profile: { player: { known_for: ${s}, visible_traits: [${s}], rumors: [${s}] } } }`,
      );
    },
    "a link in a relationship": () => {
      vex("file");
      note("barn.md", "title: Barn\natlas: { visibility: player }");
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, relationships: [{ entity: barn, type: near, label: "${link("file")}", description: "${link("file")}", visibility: player }] }`,
      );
    },
    "a link in a secret's teaser": () => {
      vex("file");
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, secrets: [{ id: s, password: p, teaser: "${link("file")}", reveal: Long enough hidden words }] }`,
      );
    },
    "a link in a pin label, an area, a route and the map's name": () => {
      vex("file");
      edit("visibility: player }]", `visibility: player, label: "${link("file")}" }]`);
      edit("name: Top", `name: "${link("file")}"`);
      edit(
        "regions: []",
        `regions: [{ id: r, name: "${link("file")}", points: [[1,1],[9,1],[9,9]], visibility: player }]
    routes: [{ id: w, name: "${link("file")}", waypoints: [[1,1],[9,9]], visibility: player }]`,
      );
    },
    // Comments no reader shows.
    "Markdown comments": () =>
      inn(`[//]: # (${M("round")})\n[comment]: <> (${M("angle")})\n[//]: # "${M("quote")}"\n[x]: # '${M("single")}\n${M("nextline")}'\n[//]: #(${M("tight")})\n\n- [//]: # (${M("listed")})\n> [//]: # (${M("quoted")})`), // prettier-ignore
    "Markdown comments over two lines": () =>
      inn(
        ["[//]: # (", "[comment]: <> ("]
          .map((c, i) => `${c}${M(`first${i}`)}\n${M(`second${i}`)})`)
          .join("\n\n"),
      ),
    "HTML nobody sees": () =>
      inn(`<?note ${M("pi")} ?>\n\n<!NOTE ${M("decl")}>\n\n<![CDATA[ ${M("cdata")} ]]>`),
    "Markdown comments with marks inside": () =>
      inn(
        [
          `[comment]: # 'The king's brother\n${M("apostrophe")}'`,
          `[//]: # (one\n%%x%%\n${M("pctline")})`,
          `[//]:\n/x (${M("nextaddress")})`,
          `[x]: <#> (${M("angledhash")})`,
        ].join("\n\n"),
      ),
    "a :::dm block with a non-breaking space": () => inn(`:::\u00a0dm\n${M("nbsp")}\n:::`),
    "a :::dm block with a non-breaking space in a summary": () =>
      note(
        "inn.md",
        `title: Inn\natlas: { visibility: player, summary: "Ale. :::\u00a0dm ${M("nbspsummary")} :::" }`,
      ),
    "a :::dm block with a title": () => inn(`:::dm The plot\n${M("titled")}\n:::`),
    "a :::dm block with a space": () => inn(`::: dm\n${M("spaced")}\n:::`),
    "a quoted :::dm block": () => inn(`> :::dm\n> ${M("quotedblock")}\n> :::`),
    "a :::dm block with more colons": () => inn(`::::dm\n${M("four")}\n::::`),
    "a callout inside a :::dm block": () => inn(`:::dm\na\n:::note\nb\n:::\n${M("nested")}\n:::`),
    "a lone ::: in a ::::dm block": () => inn(`::::dm\na\n:::\n${M("lone")}\n::::`),
    "a :::dm block with Windows line endings": () => inn(`:::dm\r\n${M("windows")}\r\n:::\r`),
    "a callout inside a :::dm block in a summary": () =>
      note(
        "inn.md",
        `title: Inn\natlas:\n  visibility: player\n  summary: |\n    Ale.\n    :::dm\n    :::note\n    x\n    :::\n    ${M("summarynested")}\n    :::`,
      ),
    // Names made from hidden text.
    "a DM block in a title": () =>
      note("t.md", `title: "Old Mill %%${M("title")}%%"\natlas: { visibility: player }`),
    "publish: no": () =>
      note("z.md", `title: ${M("no")}\natlas: { visibility: player, publish: no }`),
    'publish: "false"': () =>
      note("z.md", `title: ${M("text")}\natlas: { visibility: player, publish: "false" }`),
    "publish with nothing after it": () =>
      note("z.md", `title: ${M("empty")}\natlas:\n  visibility: player\n  publish:`),
    // Files.
    "a sound's title": () => {
      put(`vale/_atlas/audio/${M("soundfile")}.ogg`, tinyOgg("x", M("soundtitle")));
      edit(
        "regions: []",
        `sound: [{ id: s, points: [[1,1],[9,1],[9,9]], visibility: player, bed: { src: audio/${M("soundfile")}.ogg } }]`,
      );
    },
    "a picture's comment": async () =>
      put("vale/_atlas/images/top.png", pngWithText(await picture(40), M("comment"))),
  };

  it.each(Object.keys(LEFT_OUT))("left out: %s", async (name) => {
    await LEFT_OUT[name]();
    const r = await build(root);
    expect(r, `${r.error}\n${said}`).toMatchObject({ ok: true });
    expect(marks.size).toBeGreaterThan(0);
    for (const c of CAMPAIGNS) expect(markersIn(storeOf(root, c), c)).toEqual([]);
  });

  describe("the ocean's sound (R-123)", () => {
    const ocean = (sound: string) =>
      put(
        "_atlas/atlas.yaml",
        `schemaVersion: 2\nocean: { width: 3000, height: 2000, sea: default${sound && `, sound: ${sound}`} }\nworlds: [vale]\ncampaigns: [alpha, bravo]\nonOcean: [{ map: top, x: 0, y: 0, scale: 1, rotation: 0 }]\n`,
      );
    /** Everything in both stores, without the time of the build. */
    const shipped = () =>
      CAMPAIGNS.map((c) =>
        (fs.readdirSync(storeOf(root, c), { recursive: true }) as string[])
          .sort()
          .map((f) => path.join(storeOf(root, c), f))
          .filter((f) => fs.statSync(f).isFile())
          .map((f) => {
            const text = fs.readFileSync(f, "latin1");
            return [f, text.replace(/"(version|publishedAt)":\s*"[^"]*"/g, "")];
          }),
      );

    it.each([
      ["with no visibility", ""],
      ["for the DM", "visibility: dm, "],
      ["with a word that isn't one", "visibility: everyone, "],
      ["in no campaign", "visibility: {}, "],
    ])("%s, players get the very bytes they'd get without one", async (_, visibility) => {
      expect(await build(root), said).toMatchObject({ ok: true });
      const without = shipped();
      expect(without[0].length).toBeGreaterThan(2);
      put(`vale/_atlas/audio/${M("humfile")}.ogg`, tinyOgg("hum", M("humtitle")));
      ocean(`{ world: vale, ${visibility}bed: { src: audio/${M("humfile")}.ogg } }`);
      expect(await build(root), said).toMatchObject({ ok: true });
      expect(shipped()).toEqual(without);
    });

    it.each([
      ["a world that isn't there", "nowhere", "hum", 'ocean.sound.world: "nowhere"'],
      ["a file that isn't there", "vale", "gone", "the ocean: its sound"],
      ["a file outside the folder", "vale", "../../inn", "the ocean: its sound"],
    ])("%s: no sound, and the DM is told", async (_, world, file, told) => {
      put("vale/_atlas/audio/hum.ogg", tinyOgg("hum"));
      ocean(`{ world: ${world}, visibility: player, bed: { src: audio/${file}.ogg } }`);
      expect(await build(root), said).toMatchObject({ ok: true });
      expect(said).toContain(told);
      for (const c of CAMPAIGNS) expect(atlasOf(root, c).ocean).not.toHaveProperty("sound");
      expect(JSON.stringify(shipped())).not.toMatch(/\.ogg|nowhere/);
    });

    it("the DM build keeps its world and its file's own name", async () => {
      put("vale/_atlas/audio/hum.ogg", tinyOgg("hum"));
      ocean("{ world: vale, visibility: dm, bed: { src: audio/hum.ogg, gain: 0.4 } }");
      const { project } = await buildAtlas(root, { player: false, strict: false });
      expect(project.ocean?.sound).toEqual({
        world: "vale",
        bed: { src: "audio/hum.ogg", gain: 0.4 },
      });
    });
  });

  const STOPS: Record<string, () => void> = {
    "%% in two code blocks around a hidden part": () =>
      inn(`\`\`\`\n%%\n\`\`\`\n\n%% ${M("fences")} %%\n\n\`\`\`\n%%\n\`\`\``),
    "%% in code beside a hidden part": () => inn(`\`%%\` x %% ${M("inline")} %% y \`%%\``),
    "a :::dm block that only an inner callout closes": () =>
      inn(`:::dm\n:::note\nb\n:::\n${M("open")}`),
    "a :::dm block that may have ended too soon": () => inn(`:::dm\na\n::::\n${M("toosoon")}\n:::`),
    "a comment that ends after its :::dm block": () =>
      inn(`:::dm\n<!-- old plan\n:::\n${M("overlap")} -->`),
    "%% in indented code beside a hidden part": () =>
      inn(`    %%\n\n%% ${M("indented")} %%\n\nand so:\n\n    %%`),
    "an example in code that the publish scan would stop on": () =>
      inn("```php\n<?php echo 1;\n```"),
    "HTML that isn't closed": () => inn(`<?note ${M("unclosed")}`),
    "an SVG map": () => {
      put("vale/_atlas/images/top.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><!-- ${M("svg")} --></svg>`); // prettier-ignore
      edit("top.png", "top.svg");
    },
    "a sound file nobody can read": () => {
      put("vale/_atlas/audio/x.ogg", M("nosound"));
      edit(
        "regions: []",
        "sound: [{ id: s, points: [[1,1],[9,1],[9,9]], visibility: player, bed: { src: audio/x.ogg } }]",
      );
    },
    "a title that is all DM block": () =>
      note("t.md", `title: "%%${M("all")}%%"\natlas: { visibility: player }`),
  };

  it.each(Object.keys(STOPS))("stops the build: %s", async (name) => {
    STOPS[name]();
    expect(await build(root), said).toMatchObject({ ok: false, exitCode: 1 });
  });

  it("a map picture between 5 and 25 MB draws no complaint", async () => {
    await LEFT_OUT["a big map picture's file name"]();
    expect(await build(root)).toMatchObject({ ok: true });
    const file = path.join(root, `content/vale/_atlas/images/${M("bigfile")}.png`);
    expect(fs.statSync(file).size).toBeGreaterThan(5 * 1024 * 1024);
    expect(said).not.toMatch(/exceeding/);
  });

  it("tells the DM which links it took out", async () => {
    LEFT_OUT["a link in summary"]();
    await build(root);
    expect(said).toMatch(/entity "inn": wikilink "Vex" resolves to dm entity "vex" .* redacted/);
  });
});
