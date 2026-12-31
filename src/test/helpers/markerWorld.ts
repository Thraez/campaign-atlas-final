/**
 * An invented v2 atlas with a marker word in every hidden field, for two
 * campaigns, and the search for those words in what a build makes. `M(label)`
 * makes a marker; its second argument says which campaigns may not see it.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import sharp from "sharp";
import { pngWithText } from "./pngWithText";
import { tinyOgg } from "./tinyOgg";

export type Who = "alpha" | "bravo";
export const CAMPAIGNS: readonly Who[] = ["alpha", "bravo"];

/** Marker -> the campaigns that must not see it. */
export const marks = new Map<string, Who[]>();
const both: Who[] = ["alpha", "bravo"];
const A: Who[] = ["alpha"];
const B: Who[] = ["bravo"];

export function M(label: string, from: Who[] = both): string {
  const m = `zq${label.toLowerCase().replace(/[^a-z0-9]/g, "")}kx`;
  if (marks.has(m) && String(marks.get(m)) !== String(from)) throw new Error(`two uses of ${m}`);
  marks.set(m, from);
  return m;
}

async function png(width: number, height: number, seed: number, text?: string): Promise<Buffer> {
  const px = Buffer.alloc(width * height * 3);
  for (let i = 0; i < px.length; i++) px[i] = (i * 7 + seed * 31 + ((i / 97) | 0)) & 255;
  const plain = await sharp(px, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer();
  return text ? pngWithText(plain, text) : plain;
}

export async function markerWorld(root: string): Promise<void> {
  marks.set("#a7b3c9", both); // a pin's colour has to be a colour
  const w = (rel: string, t: string | Buffer) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, t);
  };
  w(
    "atlas.config.json",
    JSON.stringify({
      contentRoot: "content",
      outputDir: ".atlas-campaigns",
      defaultWorld: "vale",
      hosting: "private",
      pagesCampaign: "alpha",
      include: ["**/*.md"],
      exclude: ["README.md", "**/_drafts/**", "**/_dm/**", "**/archive/**", "**/deprecated/**"],
    }),
  );
  w("content/README.md", M("readme"));
  w(
    "content/_atlas/atlas.yaml",
    `# ${M("yamlcommentatlas")}
schemaVersion: 2
ocean: { width: 3000, height: 2000, sea: default, color: auto, reach: 0.51234, texture: 0.41234, sound: { world: vale, visibility: { alpha: player, bravo: dm }, bed: { src: audio/${M("oceansoundfile")}.ogg, srcFallback: audio/${M("oceansoundfallback")}.ogg, gain: 0.61237 } } }
worlds: [vale, farisle, ${M("hiddenworldid")}]
campaigns: [alpha, bravo]
onOcean:
  - { map: vale-top, x: 100, y: 100, scale: 1, rotation: 0 }
  - { map: ${M("farmapid", B)}, x: 1717, y: 700, scale: 1, rotation: 0 }
  - { map: ${M("hworldmapid")}, x: 2525, y: 900, scale: 1, rotation: 0 }
`,
  );
  w(
    "content/_atlas/campaigns/alpha.yaml",
    `# ${M("yamlcommentalpha")}
id: alpha
name: ${M("alphaname", B)} Table
notes: vault
maps:
  vale-top: { state: open }
  fogtown: { state: open }
  ${M("alphaonlymapid", B)}: { state: open }
  ${M("unknownbravoid", B)}: { state: open }
  ${M("hiddenmapid")}: { state: open }
  ${M("childofhiddenid")}: { state: open }
  ${M("regionframedid")}: { state: open }
  ${M("fogframedid", B)}: { state: open }
  ${M("farmapid", B)}: { state: open }
  ${M("hworldmapid")}: { state: open }
`,
  );
  w(
    "content/_atlas/campaigns/bravo.yaml",
    `# ${M("yamlcommentbravo")}
id: bravo
name: ${M("bravoname", A)} Table
notes: hidden
maps:
  vale-top: { state: open }
  fogtown:
    state: fogged
    reveals:
      - [[0, 0], [200, 0], [200, 300], [0, 300]]
    conceals:
      - [[391.5, 291.5], [395, 291.5], [395, 295]]
    featherPx: 4
  ${M("alphaonlymapid", B)}: { state: open }
  ${M("hiddenmapid")}: { state: open }
  ${M("childofhiddenid")}: { state: open }
  ${M("regionframedid")}: { state: open }
  ${M("fogframedid", B)}: { state: open }
  ${M("hworldmapid")}: { state: open }
`,
  );
  const base = (
    img: string,
    name = "",
  ) => `layers: [{ id: base, src: images/${img}.png, x: 0, y: 0, width: 400, height: 300${name ? `, name: ${name}, blend: { into: sea, engine: 1, trim: 0.05234, leaveOut: [[[0.1,0.1],[0.21234,0.1],[0.2,0.2]]], fade: 0.07234, coast: 0.51235, glow: 0.61234, land: auto, sea: [[0.31236,0.71236]] }` : ""} }]
    scale: { unitsPerPixel: 1, unitLabel: mi }
    zoom: { min: -1, max: 4 }`;
  const stuff = (p: string, from: Who[]) => `regions:
      - { id: ${M(p + "regid", from)}, name: ${M(p + "regname", from)}, color: "#111111", points: [[10,10],[60,10],[60,60]], visibility: player }
    routes:
      - { id: ${M(p + "routeid", from)}, name: ${M(p + "routename", from)}, description: ${M(p + "routedesc", from)}, waypoints: [[10,20],[90,90]], visibility: player }
    pins:
      - { note: open-inn, x: 33.77, y: 44.55, label: ${M(p + "pinlabel", from)}, visibility: player }
    sound:
      - { id: ${M(p + "soundid", from)}, name: ${M(p + "soundname", from)}, points: [[5,5],[50,5],[50,50]], visibility: player, bed: { src: audio/${M(p + "soundfile", from)}.ogg } }`;
  w(
    "content/vale/_atlas/world.yaml",
    `# ${M("yamlcommentworld")}
schemaVersion: 2
world: { id: vale, name: The Vale }
credits: { badges: true, page: true }
import: { folders: { ${M("importkey")}: ${M("importfolder")} }, defaultFolder: ${M("importdefault")} }
vaultFolders: { ${M("vaultfolder")}: players, ${M("vaultfolderhidden")}: dm, Lore: ${M("vaultfoldervalue")} }
hiddenParts: { ${M("partnote")}: { ${M("partprint")}: everyone }, inn: { ${M("partprintinn")}: { for: ${M("partwho")} } } }
assetCredits:
  images/inn.png: { credit: Painter Open, enabled: true }
  images/${M("creditfilehidden")}.png: { credit: ${M("credittexthidden")}, enabled: true }
  images/vale-top.png: { credit: ${M("creditdisabled")}, enabled: false }
  images/alphapic.png: { credit: ${M("creditalphanote", B)}, enabled: true }
  https://example.test/${M("crediturl")}.png: { credit: ${M("crediturltext")}, enabled: true }
maps:
  - id: vale-top
    formerIds: [${M("formermapid")}]
    name: "Vale %% ${M("mapnamepct")} %%"
    width: 400
    height: 300
    visibility: player
    soundscape: { enabled: true, masterGain: 0.5 }
    ${base("vale-top", M("layername"))}
    regions:
      - { id: green, name: "Green :::dm ${M("regnamedm")} :::", points: [[300,10],[340,10],[340,40]], visibility: player }
      - { id: ${M("dmregid")}, name: ${M("dmregname")}, entityId: ${M("dmnoteid")}, color: ${M("dmregcolor")}, fillOpacity: 0.41, strokeOpacity: 0.43, points: [[10,10],[100,10],[100,100],[10,100]], visibility: dm }
      - { id: ${M("novisregid")}, name: ${M("novisregname")}, points: [[110,10],[120,10],[120,20]] }
      - { id: ${M("typovisregid")}, name: ${M("typovisregname")}, points: [[122,10],[130,10],[130,20]], visibility: Player }
      - { id: ${M("inregregid")}, name: ${M("inregregname")}, points: [[20,20],[30,20],[30,30]], visibility: player }
      - { id: ${M("alphareg", B)}, name: ${M("alpharegname", B)}, points: [[200,200],[240,200],[240,240]], visibility: { alpha: player, bravo: hidden } }
      - { id: ${M("bravoreg", A)}, name: ${M("bravoregname", A)}, points: [[250,200],[280,200],[280,240]], visibility: { bravo: rumor } }
    routes:
      - { id: road, name: "Road <!-- ${M("routenamehtml")} -->", description: ${M("shiproutedesc")}, waypoints: [[300,100],[350,150]], visibility: player }
      - { id: ${M("dmrouteid")}, name: ${M("dmroutename")}, description: ${M("dmroutedesc")}, mode: custom, speed: 17, color: ${M("dmroutecolor")}, weight: 3, dashed: true, waypoints: [{ entityId: ${M("dmnoteid")} }, [350,160]], visibility: dm }
      - { id: ${M("crossrouteid")}, name: ${M("crossroutename")}, waypoints: [[5,50],[200,50]], visibility: player }
      - { id: ${M("alpharoute", B)}, name: ${M("alpharoutename", B)}, waypoints: [[300,120],[350,170]], visibility: { alpha: player } }
    pins:
      - { note: open-inn, x: 310, y: 210, visibility: player, label: "Inn %%${M("pinlabelpct")}%%", opensMap: ${M("hiddenmapid")} }
      - { note: open-inn, x: 312, y: 214, visibility: player, opensMap: ${M("alphaonlymapid", B)} }
      - { note: open-inn, x: 311.313, y: 212.717, visibility: dm, label: ${M("dmpinlabel")}, pin: { preset: monument, color: "#a7b3c9", icon: ${M("dmpinicon")}, shape: shield, labelMode: always, labelMinZoom: 2, priority: 3 } }
      - { note: open-inn, x: 44.125, y: 45.375, visibility: player, label: ${M("inregpinlabel")} }
      - { note: ${M("alphanoteid", B)}, x: 320.625, y: 222.875, visibility: player, label: ${M("alphapinlabel", B)} }
      - { note: ${M("dmnoteid")}, x: 330.1875, y: 233.4375, visibility: player, label: ${M("dmnotepinlabel")} }
    sound:
      - { id: ${M("shipsoundid")}, name: ${M("shipsoundname")}, points: [[300,10],[340,10],[340,40]], visibility: player, bed: { src: audio/${M("shipsoundfile")}.ogg } }
      - { id: ${M("dmsoundid")}, name: ${M("dmsoundname")}, points: [[300,10],[340,10],[340,40]], visibility: dm, bed: { src: audio/${M("dmsoundfile")}.ogg, srcFallback: audio/${M("dmsoundfallback")}.mp3, gain: 0.5 } }
      - { id: ${M("ridesoundid")}, regionId: ${M("dmregid")}, bed: { src: audio/${M("ridesoundfile")}.ogg } }
      - { id: ${M("alphasoundid", B)}, points: [[300,10],[340,10],[340,40]], visibility: { alpha: player }, bed: { src: audio/${M("alphasoundfile", both)}.ogg } }
  - id: fogtown
    name: Fogtown
    width: 400
    height: 300
    visibility: player
    parent: vale-top
    frame: { x: 300, y: 250, width: 40, height: 30, rotation: 0 }
    enterZoom: 1
    ${base("fogtown")}
    regions:
      - { id: ${M("fogregid", B)}, name: ${M("fogregname", B)}, points: [[300,10],[340,10],[340,40]], visibility: player }
    routes:
      - { id: ${M("fogrouteid", B)}, name: ${M("fogroutename", B)}, waypoints: [[20,20],[380,20]], visibility: player }
    pins:
      - { note: open-inn, x: 350.0625, y: 111.9375, visibility: player, label: ${M("fogpinlabel", B)} }
    sound:
      - { id: ${M("fogsoundid")}, points: [[300,10],[340,10],[340,40]], visibility: player, bed: { src: audio/${M("fogsoundfile")}.ogg } }
  - id: ${M("fogframedid", B)}
    name: ${M("fogframedname", B)}
    width: 400
    height: 300
    visibility: player
    parent: fogtown
    frame: { x: 300, y: 200, width: 40, height: 30, rotation: 0 }
    enterZoom: 1
    ${base("fogframed")}
    ${stuff("ff", B)}
  - id: ${M("regionframedid")}
    name: ${M("regionframedname")}
    width: 400
    height: 300
    visibility: player
    parent: vale-top
    frame: { x: 50, y: 50, width: 20, height: 20, rotation: 0 }
    enterZoom: 1
    ${base("regionframed")}
    ${stuff("rf", both)}
  - id: ${M("hiddenmapid")}
    formerIds: [${M("hiddenformermapid")}]
    name: ${M("hiddenmapname")}
    width: 400
    height: 300
    visibility: dm
    oceanColor: ${M("hiddenmapcolor")}
    wrapX: false
    grid: { kind: hex, size: 20, color: ${M("hiddengridcolor")}, enabled: true }
    parent: vale-top
    frame: { x: 200, y: 250, width: 40, height: 30, rotation: 0 }
    enterZoom: 1
    nameSide: left
    layers:
      - { id: ${M("hiddenlayerid")}, src: images/hiddenmap.png, x: 0, y: 0, width: 400, height: 300, opacity: 1, zIndex: 1, rotation: 0, name: ${M("hiddenlayername")} }
      - { id: ${M("hiddentiledid")}, tileSrc: "images/${M("hiddentiles")}/{z}/{x}/{y}.png", src: images/hiddenmap.png, x: 0, y: 0, width: 400, height: 300 }
    scale: { unitsPerPixel: 1, unitLabel: ${M("hiddenunit")} }
    zoom: { min: -1, max: 4 }
    ${stuff("hm", both)}
  - id: ${M("childofhiddenid")}
    name: ${M("childofhiddenname")}
    width: 400
    height: 300
    visibility: player
    parent: ${M("hiddenmapid")}
    frame: { x: 200, y: 200, width: 40, height: 30, rotation: 0 }
    enterZoom: 1
    ${base("childofhidden")}
    ${stuff("ch", both)}
  - id: ${M("alphaonlymapid", B)}
    name: ${M("alphaonlymapname", B)}
    width: 400
    height: 300
    visibility: { alpha: player, bravo: dm }
    parent: vale-top
    frame: { x: 250, y: 250, width: 20, height: 20, rotation: 0 }
    enterZoom: 1
    ${base("alphaonly")}
    ${stuff("ao", B)}
  - id: ${M("unknownbravoid", B)}
    name: ${M("unknownbravoname", B)}
    width: 400
    height: 300
    visibility: player
    parent: vale-top
    frame: { x: 350, y: 250, width: 20, height: 20, rotation: 0 }
    enterZoom: 1
    ${base("unknownbravo")}
    ${stuff("ub", B)}
notes:
  open-inn: { visibility: { alpha: player, bravo: player }, basedOn: player, belongsTo: [vale-top, fogtown, ${M("hiddenmapid")}, ${M("alphaonlymapid", B)}] }
  linker: { visibility: { alpha: player, bravo: player }, basedOn: player }
  sealed: { visibility: { alpha: player, bravo: player }, basedOn: player }
  ${M("alphanoteid", B)}: { visibility: { alpha: player }, basedOn: player, picture: images/alphapic.png }
  ${M("bravonoteid", A)}: { visibility: { bravo: rumor }, basedOn: player }
  ${M("dmnoteid")}: { visibility: { alpha: player, bravo: player }, basedOn: dm, picture: images/${M("dmpicture")}.png }
`,
  );
  const imgs = [
    "vale-top",
    "fogtown",
    "fogframed",
    "regionframed",
    "hiddenmap",
    "childofhidden",
    "alphaonly",
    "unknownbravo",
    "inn",
    "alphapic",
    M("dmpicture"),
    M("creditfilehidden"),
  ];
  let s = 1;
  for (const i of imgs)
    w(`content/vale/_atlas/images/${i}.png`, await png(400, 300, s++, M("pngmeta" + s)));
  for (const f of [
    "shipsoundfile",
    "dmsoundfile",
    "ridesoundfile",
    "alphasoundfile",
    "fogsoundfile",
    "ffsoundfile",
    "rfsoundfile",
    "hmsoundfile",
    "chsoundfile",
    "aosoundfile",
    "ubsoundfile",
    "oceansoundfile",
    "oceansoundfallback",
  ]) {
    const n = `zq${f}kx`;
    w(`content/vale/_atlas/audio/${n}.ogg`, tinyOgg(f, M("oggtitle" + f)));
  }
  // world shown to alpha only
  w(
    "content/farisle/_atlas/world.yaml",
    `schemaVersion: 2
world: { id: farisle, name: ${M("farworldname", B)} }
calendar: { name: ${M("farcalname", B)}, epochName: ${M("farepoch", B)}, months: [{ name: ${M("farmonth", B)}, days: 30 }] }
water: { crestColor: ${M("farcrest", B)} }
maps:
  - id: ${M("farmapid", B)}
    name: ${M("farmapname", B)}
    width: 400
    height: 300
    visibility: player
    ${base("far")}
notes: {}
`,
  );
  marks.set("farisle", B);
  w("content/farisle/_atlas/images/far.png", await png(400, 300, 77));
  w(
    "content/farisle/far.md",
    `---\ntitle: ${M("farnotetitle", B)}\natlas: { visibility: player }\n---\n${M("farnotebody", B)}\n`,
  );
  // world hidden from all
  const hw = M("hiddenworldid");
  w(
    `content/${hw}/_atlas/world.yaml`,
    `schemaVersion: 2
world: { id: ${hw}, name: ${M("hworldname")} }
calendar: { name: ${M("hcalname")}, epochName: ${M("hepoch")}, daysPerWeek: 7, months: [{ name: ${M("hmonth")}, days: 30 }] }
water: { enabled: true, intensity: 1, speed: 1, crestColor: ${M("hcrest")} }
assetCredits: { images/h.png: { credit: ${M("hworldcredit")}, enabled: true } }
maps:
  - id: ${M("hworldmapid")}
    name: ${M("hworldmapname")}
    width: 400
    height: 300
    visibility: dm
    ${base("h")}
`,
  );
  w(`content/${hw}/_atlas/images/h.png`, await png(400, 300, 78));
  w(
    `content/${hw}/n.md`,
    `---\ntitle: ${M("hworldnote")}\natlas: { visibility: player }\n---\n${M("hworldnotebody")}\n`,
  );

  // notes
  const noteFields = (p: string, from: Who[], vis: string, id?: string) => `---
# ${M(p + "yamlcomment", both)}
title: ${M(p + "title", from)}
${M(p + "topkey", both)}: ${M(p + "topval", both)}
atlas:
  ${id ? `id: ${id}\n  ` : ""}${vis}
  type: ${M(p + "type", from)}
  formerIds: [${M(p + "former", both)}]
  aliases: [${M(p + "alias", from)}]
  tags: [${M(p + "tag", from)}]
  summary: ${M(p + "summary", from)}
  race: ${M(p + "race", from)}
  credit: ${M(p + "credit", from)}
  date: ${M(p + "date", from)}
  world: ${M(p + "atlasworld", both)}
  ${M(p + "atlaskey", both)}: ${M(p + "atlasval", both)}
  profile:
    player: { known_for: ${M(p + "known", from)}, visible_traits: [${M(p + "trait", from)}], rumors: [${M(p + "rumor", from)}], ${M(p + "playerkey", both)}: ${M(p + "playerval", both)} }
    dm: { ${M(p + "dmkey", both)}: ${M(p + "dmval", both)} }
  relationships:
    - { entity: open-inn, type: ${M(p + "reltype", from)}, label: ${M(p + "rellabel", from)}, description: ${M(p + "reldesc", from)}, visibility: player, ${M(p + "relkey", from)}: x }
    - { entity: open-inn, type: ${M(p + "dmreltype", both)}, label: ${M(p + "dmrellabel", both)}, description: ${M(p + "dmreldesc", both)}, visibility: dm }
    - { entity: open-inn, type: ${M(p + "novisreltype", both)} }
---
${M(p + "body", from)} [[Open Inn]]

%% ${M(p + "pct", both)} %%

<!-- ${M(p + "htmlcomment", both)} -->

:::dm
${M(p + "callout", both)}
:::
`;
  w("content/vale/a.md", noteFields("al", B, "visibility: player", M("alphanoteid", B)));
  w("content/vale/b.md", noteFields("br", A, "visibility: player", M("bravonoteid", A)));
  w("content/vale/d.md", noteFields("dm", both, "visibility: dm", M("dmnoteid")));
  w("content/vale/h.md", noteFields("hi", both, "visibility: hidden"));
  w("content/vale/nv.md", noteFields("nv", both, "canon: canon"));
  w("content/vale/pf.md", noteFields("pf", both, "visibility: player\n  publish: false"));
  for (const d of ["archive", "_dm", "_drafts", "deprecated"])
    w(`content/vale/${d}/${M("file" + d)}.md`, noteFields("x" + d, both, "visibility: player"));
  w("content/vale/_dm/character-keys.yaml", `${M("charname")}: ${M("charkey")}\n`);
  w(
    "content/vale/open-inn.md",
    `---
# ${M("innyaml")}
title: Open Inn
${M("inntopkey")}: ${M("inntopval")}
atlas:
  visibility: player
  ${M("innkey")}: ${M("innval")}
  images: [images/inn.png]
  formerIds: [${M("innformer")}]
  aliases: ["The Inn %%${M("innalias")}%%"]
  tags: ["cosy %%${M("inntag")}%%"]
  summary: "Ale. <!-- ${M("innsummary")} -->"
  profile: { player: { known_for: "Ale %%${M("innknown")}%%" }, dm: { plot: ${M("innplot")} } }
---
# Welcome

Text.

%% ${M("innpct")} ![[${M("innpctpic")}.png]] %%

<!-- ${M("innhtml")} -->
`,
  );
  // every spelling of a link to hidden things
  const L = [
    ["dmnoteid"],
    ["dmtitle"],
    ["dmalias"],
    ["dmregid"],
    ["dmregname"],
    ["hiddenmapid"],
    ["hiddenmapname"],
    ["childofhiddenname"],
    ["dmrouteid"],
    ["dmroutename"],
    ["dmsoundid"],
    ["dmsoundname"],
    ["hworldname"],
    ["hiddenworldid"],
    ["hworldnote"],
    ["xdmtitle"],
    ["xarchivetitle"],
    ["filearchive"],
    ["file_drafts"],
    ["dmpinlabel"],
  ].map(([x]) => `zq${x.replace(/[^a-z0-9]/g, "")}kx`);
  const forms = L.flatMap((n, i) => [
    `[[${n}]]`,
    `[[${n.toUpperCase()}]]`,
    `[[ ${n} |${M("linkdisp" + i)}]]`,
    `[[vale/x/${n}.md]]`,
    `[[${n}#${M("linkhead" + i)}]]`,
    `[[${n}#^${M("linkblock" + i)}|x]]`,
    `![[${n}]]`,
    `\`[[${n}]]\``,
    `[[${n}\\|${M("linkpipe" + i)}]]`,
  ]);
  w(
    "content/vale/linker.md",
    `---\ntitle: Linker\natlas: { visibility: player }\n---\n${forms.map((f, i) => `- l${i} ${f}`).join("\n")}\n\n| a |\n| - |\n| [[${L[0]}\\|${M("linktable")}]] |\n\n\`\`\`\n[[${L[1]}|${M("linkfence")}]]\n\`\`\`\n`,
  );
  w(
    "content/vale/sealed.md",
    `---
title: Sealed
atlas:
  visibility: player
  secrets:
    - { id: s-pass, password: ${M("secpass")}, teaser: A lock, reveal: ${M("secreveal")} is a long enough hidden sentence here }
    - { id: s-char, for: ${M("charname")}, teaser: ${M("charteaser")}, reveal: ${M("secchar")} is a long enough hidden sentence too }
    - { id: ${M("nokeysecid")}, for: ${M("nokeychar")}, reveal: ${M("nokeyreveal")} }
---
{{secret:s-pass}} {{secret:s-char}} {{secret:${M("nokeysecid")}}} {{secret:${M("orphanmarker")}}}
`,
  );
}

const walk = (d: string): string[] =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

/** A file's bytes as text, in each way a word could be written in it. */
function views(b: Buffer, depth = 0): string[] {
  const text = b.toString("utf8");
  const code = (n: number) => (n <= 0x10ffff ? String.fromCodePoint(n) : "");
  const out = [
    b.toString("latin1"),
    b.toString("utf16le"),
    text.replace(/%([0-9a-f]{2})/gi, (_, h: string) => code(parseInt(h, 16))),
    text
      .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => code(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, n: string) => code(Number(n)))
      .replace(/\\u([0-9a-f]{4})/gi, (_, h: string) => code(parseInt(h, 16))),
    text.replace(/<[^>]*>/g, "").replace(/\u00ad|[\u200b-\u200d]|\ufeff|[*_~-]/g, ""),
    ...[...text.matchAll(/[A-Za-z0-9+/_-]{24,}={0,2}/g)].map((m) =>
      Buffer.from(m[0], "base64").toString("latin1"),
    ),
  ];
  if (depth > 1) return out;
  for (const open of [zlib.gunzipSync, zlib.inflateSync, zlib.brotliDecompressSync]) {
    try {
      out.push(...views(open(b), depth + 1));
    } catch {
      // Not packed this way.
    }
  }
  return out;
}

/** Every marker `who` may not see that is in a file of `dir`, or in a file's name. */
export function markersIn(dir: string, who: Who): string[] {
  const secret = [...marks].filter(([, from]) => from.includes(who)).map(([m]) => m);
  return walk(dir).flatMap((f) => {
    const rel = path.relative(dir, f).replace(/\\/g, "/");
    const seen = [rel, ...views(fs.readFileSync(f))].map((t) => t.toLowerCase());
    return secret.filter((m) => seen.some((t) => t.includes(m))).map((m) => `${m} in ${rel}`);
  });
}

export const storeOf = (root: string, c: Who) => path.join(root, ".atlas-campaigns", c, "atlas");
