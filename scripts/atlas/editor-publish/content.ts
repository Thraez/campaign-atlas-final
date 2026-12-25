/**
 * The atlas's content as the preview and the publish check need it: what
 * exists, what each campaign ships of it, and in which file and line it is
 * written, so a failed build or scan can be pinned to something the DM can
 * open.
 */
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import {
  resolveCampaign,
  type CampaignResolution,
} from "../../../src/atlas/content/resolveCampaign";
import { worldFile } from "../../../src/atlas/content/v2SourceSet";
import type { Finding, Target } from "../../../src/editor/publish/types";
import {
  AtlasModelError,
  loadAtlasModel,
  type LoadAtlasModelConfig,
  type LoadedContent,
} from "../loadAtlasModel";
import { readEditorConfig, type EditorConfig } from "../editor-routes/contentRoot";
import { editorConfigFile } from "../liveContent";
import { playersText } from "./hiddenParts";
import { JobFailure } from "./jobs";

/** A note, map, area or route, with where it is written. */
export interface Known {
  target: Target;
  /** What a message may call it, its id first. */
  names: string[];
  /** Relative to the repo root, posix, as the build's messages name it. */
  file: string;
  /** The campaigns whose players get it. */
  shipsTo: ReadonlySet<string>;
}

/** Look up what is known by what it is. A big atlas has thousands, and each check asks for each (R-84). */
export function knownByTarget(known: readonly Known[]): (t: Target) => Known | undefined {
  const by = new Map<string, Known>();
  for (const k of known) {
    const key = JSON.stringify(k.target);
    if (!by.has(key)) by.set(key, k);
  }
  return (t) => by.get(JSON.stringify(t));
}

export interface Content {
  root: string;
  configPath: string;
  cfg: EditorConfig;
  loaded: LoadedContent;
  known: Known[];
  /** What each campaign gets. */
  resolved: CampaignResolution[];
  /** In `atlas.yaml` order. */
  campaigns: { id: string; name: string }[];
}

const posix = (p: string) => p.split(path.sep).join("/");

export const configPathOf = (root: string) => path.join(root, editorConfigFile(root));

/** The content folder relative to the repo, posix. */
export const contentFolder = (root: string, cfg: EditorConfig) =>
  posix(path.relative(fs.realpathSync(root), cfg.contentRoot));

const readJson = (file: string) =>
  JSON.parse(fs.readFileSync(file, "utf8")) as LoadAtlasModelConfig;

/** For each thing, the campaigns it ships to. In each campaign the first with its key counts. */
function shipsBy<R extends { campaign: string }, V extends { ships: boolean }>(
  resolved: readonly R[],
  list: (r: R) => readonly V[],
  key: (v: V) => string,
): Map<string, Set<string>> {
  const by = new Map<string, Set<string>>();
  for (const r of resolved) {
    const seen = new Set<string>();
    for (const v of list(r)) {
      const k = key(v);
      if (seen.has(k)) continue;
      seen.add(k);
      if (v.ships) by.set(k, (by.get(k) ?? new Set()).add(r.campaign));
    }
  }
  return by;
}

/** Load it all. Fails the job, with file and line, when a file doesn't read. */
export function readContent(root: string, configPath = configPathOf(root)): Content {
  const cfg = readEditorConfig(root, path.relative(root, configPath));
  let loaded: LoadedContent;
  try {
    loaded = loadAtlasModel(cfg.contentRoot, readJson(configPath), {
      root: fs.realpathSync(root),
    });
  } catch (e) {
    if (!(e instanceof AtlasModelError)) throw e;
    throw new JobFailure(
      e.issues.map((i) => ({
        message: "A file of the atlas can't be read as it is.",
        detail: i.message,
        file: posix(i.file),
        line: lineOfPath(readText(root, i.file), i.path, i.message),
      })),
    );
  }
  const { model, notes } = loaded;
  const resolved = model.campaigns.map((c) => resolveCampaign(model, notes, c.id));
  // The campaigns each thing ships to, looked up and not searched (R-84).
  const noteReaders = shipsBy(
    resolved,
    (r) => r.notes,
    (v) => `${v.world}\0${v.id}`,
  );
  const mapReaders = shipsBy(
    resolved,
    (r) => r.maps,
    (v) => v.id,
  );
  const regionReaders = shipsBy(
    resolved,
    (r) => r.regions,
    (v) => `${v.map}\0${v.id}`,
  );
  const routeReaders = shipsBy(
    resolved,
    (r) => r.routes,
    (v) => `${v.map}\0${v.id}`,
  );
  const to = (by: Map<string, Set<string>>, key: string) => by.get(key) ?? new Set<string>();
  const known: Known[] = notes.map((n) => ({
    target: { kind: "note", note: n.note.id },
    names: [n.note.id, n.note.title, ...n.note.aliases].filter(Boolean),
    file: posix(n.file),
    shipsTo: to(noteReaders, `${n.world}\0${n.note.id}`),
  }));
  const folder = contentFolder(root, cfg);
  for (const w of model.worlds) {
    const file = `${folder}/${worldFile(w.world.id)}`;
    for (const m of w.maps) {
      known.push({
        target: { kind: "map", mapId: m.id },
        names: [m.id, m.name],
        file,
        shipsTo: to(mapReaders, m.id),
      });
      for (const a of m.regions ?? []) {
        known.push({
          target: { kind: "region", mapId: m.id, regionId: a.id },
          names: [a.id, a.name ?? ""].filter(Boolean),
          file,
          shipsTo: to(regionReaders, `${m.id}\0${a.id}`),
        });
      }
      for (const a of m.routes ?? []) {
        known.push({
          target: { kind: "route", mapId: m.id, routeId: a.id },
          names: [a.id, a.name ?? ""].filter(Boolean),
          file,
          shipsTo: to(routeReaders, `${m.id}\0${a.id}`),
        });
      }
    }
  }
  return {
    root,
    configPath,
    cfg,
    loaded,
    known,
    resolved,
    campaigns: model.campaigns.map((c) => ({ id: c.id, name: c.name })),
  };
}

export function readText(root: string, rel: string): string {
  try {
    return fs.readFileSync(path.resolve(root, rel), "utf8");
  } catch {
    return "";
  }
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const filesRead = new WeakMap<Content, Map<string, string[]>>();

/** The lines of a file, read once for all that is looked up in it. */
export function linesOf(c: Content, rel: string): string[] {
  const read = filesRead.get(c) ?? new Map<string, string[]>();
  filesRead.set(c, read);
  const lines = read.get(rel) ?? readText(c.root, rel).split("\n");
  read.set(rel, lines);
  return lines;
}

const idTables = new WeakMap<string[], Map<string, number[]>>();

/** Where each plain id stands in these lines, in order. Made once: a world's file names thousands (R-91). */
function idTable(lines: string[]): Map<string, number[]> {
  const known = idTables.get(lines);
  if (known) return known;
  const table = new Map<string, number[]>();
  lines.forEach((l, i) => {
    for (const [, id] of l.matchAll(PLAIN_ID)) {
      const at = table.get(id);
      if (at) at.push(i);
      else table.set(id, [i]);
    }
  });
  idTables.set(lines, table);
  return table;
}

/** What `lineOfId` looks for, for every id of these letters: none of them can end one early. */
const PLAIN_ID = /\b(?:id|note|map):\s*["']?([\w-]+)["']?\s*(?:[,}#]|$)/g;

/** The line (from 1) where a YAML list item says its id. */
export function lineOfId(lines: string[], id: string, from = 0): number | undefined {
  if (/^[\w-]+$/.test(id)) {
    const at = idTable(lines)
      .get(id)
      ?.find((i) => i >= from);
    return at === undefined ? undefined : at + 1;
  }
  const re = new RegExp(`\\b(?:id|note|map):\\s*["']?${escape(id)}["']?\\s*(?:[,}#]|$)`);
  const at = lines.findIndex((l, i) => i >= from && re.test(l));
  return at < 0 ? undefined : at + 1;
}

/**
 * The line a message's `maps[2].pins[0].note` is on, as near as the file's
 * ids and keys lead. A YAML error carries its own `(line:column)`.
 */
export function lineOfPath(text: string, at: string, message = ""): number | undefined {
  const own = /\((\d+):\d+\)/.exec(message);
  if (own) return Number(own[1]);
  let value: unknown;
  try {
    value = yaml.load(text);
  } catch {
    return undefined;
  }
  const lines = text.split("\n");
  let line: number | undefined;
  for (const key of at.match(/[^.[\]]+/g) ?? []) {
    value = (value as Record<string, unknown> | null | undefined)?.[key];
    const item = value as Record<string, unknown> | null | undefined;
    const id = item?.id ?? item?.note ?? item?.map;
    if (/^\d+$/.test(key)) {
      if (typeof id === "string") line = lineOfId(lines, id, (line ?? 1) - 1) ?? line;
      continue;
    }
    const re = new RegExp(`(?:^|[\\s{,-])["']?${escape(key)}["']?\\s*:`);
    const found = lines.findIndex((l, i) => i >= (line ?? 1) - 1 && re.test(l));
    if (found >= 0) line = found + 1;
  }
  return line;
}

/** Where `k` is written. */
function whereIs(c: Content, k: Known): Pick<Finding, "file" | "line" | "target"> {
  const line = k.target.kind === "note" ? undefined : lineOfId(linesOf(c, k.file), k.names[0]);
  return { file: k.file, line, target: k.target };
}

/** The line of a note its players read that says `name`. `plain`: outside a link, if there is one. */
function lineSaying(c: Content, k: Known, name: string, plain: boolean): number | undefined {
  const raw = readText(c.root, k.file);
  const said = (l: string) => l.toLowerCase().includes(name.toLowerCase());
  // Not a line inside a DM block that players don't get.
  const { target } = k;
  const note = c.loaded.notes.find((n) => target.kind === "note" && n.note.id === target.note);
  // Its properties too: a summary can give a name away.
  const texts = [stripDmBlocks(raw).text, note ? playersText(c, note) : ""];
  const open = new Set(texts.flatMap((t) => t.split("\n")));
  const lines = raw.split("\n");
  const isRead = (l: string) => said(l) && (open.has(l) || open.has(l.replaceAll("%%", "")));
  const outside = plain
    ? lines.findIndex((l) => isRead(l) && said(l.replace(/\[\[.*?\]\]/g, "")))
    : -1;
  const at = outside >= 0 ? outside : lines.findIndex(isRead);
  return at < 0 ? undefined : at + 1;
}

/**
 * What a line of a build or a scan is about: the place players would read the
 * hidden name it quotes, else the thing it names, else the file it names.
 * `sayers`: the only notes whose players read that name, when that is known.
 */
export function locate(
  c: Content,
  text: string,
  campaign?: string,
  sayers?: ReadonlySet<string>,
): Pick<Finding, "file" | "line" | "target"> {
  const marks = [...text.matchAll(/(?:\b(map|region|route|note|entity) )?"([^"]+)"/g)];
  const quoted = marks.map((m) => m[2]);
  const ships = (k: Known) => (campaign ? k.shipsTo.has(campaign) : k.shipsTo.size > 0);
  // `map "oskmark"` is the map, not the note of the same id.
  const named = marks.flatMap(([, kind, q]) => {
    const all = c.known.filter((k) => k.names.some((n) => same(n, q)));
    const meant = all.filter((k) => k.target.kind === (kind === "entity" ? "note" : kind));
    return meant.length > 0 ? meant : all;
  });
  const inFile = c.known.filter((k) => text.includes(k.file));
  // The one the message names first, then every other note players get.
  const maySay = ({ target }: Known) =>
    target.kind === "note" && (!sayers || sayers.has(target.note));
  const readers = [...named, ...c.known].filter((k) => maySay(k) && ships(k));
  const isShipped = (q: string) => named.some((k) => ships(k) && k.names.some((n) => same(n, q)));
  for (const q of quoted) {
    if (q.length < 3 || isShipped(q)) continue;
    for (const k of readers) {
      const line = lineSaying(c, k, q, sayers !== undefined);
      if (line !== undefined) return { file: k.file, line, target: k.target };
    }
    const label = c.known.find(
      (k) =>
        k.target.kind !== "note" &&
        ships(k) &&
        k.names.some((n) => n.toLowerCase().includes(q.toLowerCase())),
    );
    if (label) return whereIs(c, label);
  }
  const it =
    named.find((k) => inFile.includes(k)) ??
    named.find(ships) ??
    named[0] ??
    inFile.find((k) => k.target.kind === "note");
  if (it) return whereIs(c, it);
  const file = /([^\s:"(]+\.(?:ya?ml|md))/.exec(text)?.[1];
  if (!file || !fs.existsSync(path.resolve(c.root, file))) return {};
  const at = text.slice(text.indexOf(file) + file.length).match(/^: ([\w.[\]-]+): /)?.[1];
  return { file, line: (at && lineOfPath(readText(c.root, file), at, text)) || undefined };
}
