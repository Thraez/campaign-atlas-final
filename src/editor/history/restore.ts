/**
 * What bringing files of an earlier version back does to the atlas. Pure: the
 * panel shows the outcome, and `bringBack.ts` hands the same one to the store.
 *
 * The chosen files get their old values, and what names them elsewhere follows,
 * so a file rarely needs another one: `atlas.yaml` lists the worlds and
 * campaigns there are and places each top map, and a campaign says nothing of
 * maps that are gone.
 *
 * Fail closed: "player" written once means every campaign. In an old file it
 * was written without the campaigns made since, and in today's files without a
 * campaign that comes back, so it is written out for the campaigns there were.
 * A version of some files only doesn't say what the others were, so a campaign
 * that comes back from one gets nothing of those.
 */
import type {
  AtlasFileV2,
  CampaignFileV2,
  VisibilityValue,
  WorldFileV2,
} from "@/atlas/content/schemaV2";
import type { EntityVisibility } from "@/atlas/content/schema";
import { noteEntry } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import {
  ATLAS_FILE,
  campaignFile,
  checkSourceSet,
  checkSourceValue,
  parseSourceText,
  readSourcePath,
  worldFile,
  type SourceSet,
} from "@/atlas/content/v2SourceSet";
import { isPlayerVisible, isValidVisibility } from "@/atlas/content/visibility";
import type { EditorNote } from "../api";
import {
  allMaps,
  closeDeadWays,
  defaultPlacement,
  mapNoteVisibility,
  mapVisibility,
  type FoundMap,
} from "../model/commands";
import { forgetNote, noteChoice, setNoteSeen } from "../model/noteCommands";
import { layerPath } from "../model/tree";
import type { VersionDetail } from "./api";
import { listWords } from "./words";

export interface Now {
  set: SourceSet;
  notes: readonly EditorNote[];
}

export interface Line {
  path: string;
  kind: "atlas" | "world" | "campaign" | "note";
  label: string;
  how: "changed" | "deleted" | "added";
  /** Why it can't be brought back. */
  blocked: string | null;
  /** Maps whose picture is gone for good, by name: they come back without one. */
  bare: string[];
}

/** An earlier version beside the atlas as it is now. */
export interface Version {
  detail: VersionDetail;
  lines: Line[];
  /** The whole atlas as it was. */
  set: SourceSet;
  notes: EditorNote[];
}

type Picture = { path: string; hash: string };

export interface Outcome {
  set: SourceSet;
  notes: EditorNote[];
  /** The notes to write: their text, or null for one to delete. */
  texts: Map<string, string | null>;
  /** The texts of the atlas's own files that come back, for the comments in them. */
  sources: Map<string, string>;
  /** Map pictures to take out of the trash first. */
  pictures: Picture[];
  /** Paths that have to be ticked too. */
  needs: string[];
  /** Paths that may stay as they are, but then players don't get back all they had. */
  also: string[];
  /** Why it can't be done with these files. */
  problem: string | null;
  /** What else happens. */
  tell: string[];
  /** What is not as it is now any more, in a few words each. Empty: nothing at all would change. */
  brings: string[];
  /** Those of them that are only there now, so they go away. */
  removes: string[];
}

export const SYNCED = "From your vault: bring it back in Obsidian";

function picturesOf(world: string, w: WorldFileV2): string[] {
  return w.maps.flatMap((m) =>
    m.layers.flatMap((l) => [l.src, l.tileSrc].flatMap((s) => (s ? [layerPath(world, s)] : []))),
  );
}

export function readVersion(detail: VersionDetail, now: Now): Version {
  let atlas = now.set.atlas;
  const worlds = new Map(now.set.worlds);
  const campaigns = new Map(now.set.campaigns);
  const nowNotes = new Map(now.notes.map((n) => [n.path, n]));
  const notes = new Map(nowNotes);
  const here = new Set(detail.here);
  const inTrash = new Set(detail.inTrash.map((p) => p.path));
  const gone = (p: string) => !here.has(p) && !inTrash.has(p);
  // One saved file of that moment. Who was there then still counts: what it
  // shows "players" isn't for a campaign made since.
  const { campaigns: known } = detail;
  if (known) {
    atlas = { ...atlas, campaigns: known };
    for (const id of [...campaigns.keys()]) if (!known.includes(id)) campaigns.delete(id);
  }

  const lines = detail.files.map((f): Line => {
    const at = readSourcePath(f.path);
    const how = f.text === null ? "added" : f.there ? "changed" : "deleted";
    const line = (
      kind: Line["kind"],
      label: string,
      blocked: string | null,
      bare: string[] = [],
    ): Line => ({ path: f.path, kind, label, how, blocked, bare });
    if (!at) {
      const old = f.text === null ? null : readOldNote(f.path, f.text, f.synced);
      const current = nowNotes.get(f.path);
      if (old) notes.set(f.path, old);
      else notes.delete(f.path);
      const had = new Set(current?.pictures);
      const lost =
        old &&
        !old.secret &&
        old.pictures.find((p) => !had.has(p) && gone(layerPath(old.world, p)));
      const blocked = f.synced
        ? SYNCED
        : lost
          ? `Its picture ${lost.split("/").at(-1)} is gone for good, so it can't come back`
          : null;
      return line("note", old?.title || current?.title || f.path, blocked);
    }
    const value = f.text === null ? null : parseSourceText(f.path, f.text);
    const unreadable =
      f.text !== null && !value ? "This version of it has a mistake in it and can't be read" : null;
    if (at.kind === "atlas") {
      if (value) atlas = value as AtlasFileV2;
      const blocked = unreadable ?? (value ? null : "The atlas had no such file then");
      return line("atlas", "The ocean, and where maps lie on it", blocked);
    }
    if (at.kind === "campaign") {
      const old = value as CampaignFileV2 | null;
      const name = (old ?? campaigns.get(at.id))?.name ?? at.id;
      if (old) campaigns.set(at.id, old);
      else campaigns.delete(at.id);
      return line("campaign", `What ${name} sees, and its fog`, unreadable);
    }
    const old = value as WorldFileV2 | null;
    const current = now.set.worlds.get(at.id);
    const name = (old ?? current)?.world.name ?? at.id;
    if (old) worlds.set(at.id, old);
    else worlds.delete(at.id);
    const used = new Set(current && picturesOf(at.id, current));
    const bare = (old?.maps ?? []).filter((m) =>
      picturesOf(at.id, { ...old!, maps: [m] }).some((p) => gone(p) && !used.has(p)),
    );
    return line(
      "world",
      `${name}: maps, pins, areas and routes`,
      unreadable,
      bare.map((m) => m.name),
    );
  });
  const twice = new Set(lines.map((l) => l.label).filter((l, i, all) => all.indexOf(l) !== i));
  return {
    detail,
    set: { atlas, worlds, campaigns },
    notes: [...notes.values()],
    // Two notes with one title: say which is which.
    lines: lines.map((l) =>
      l.kind === "note" && twice.has(l.label) ? { ...l, label: `${l.label} (${l.path})` } : l,
    ),
  };
}

const readOldNote = (path: string, text: string, synced: boolean): EditorNote => ({
  ...noteEntry(readNote(text, path), path, synced),
  hash: "",
});

/** The ids that are there, in the order of the first list that has them. */
const inOrder = (there: ReadonlyMap<string, unknown>, ...lists: (readonly string[])[]) => [
  ...new Set([...lists.flat().filter((id) => there.has(id)), ...there.keys()]),
];

/**
 * How a visibility written for the campaigns `known` reads now, without the campaigns `known` doesn't have: they
 * weren't there when it was written. Campaigns that are gone are left out.
 */
function closerFor(set: SourceSet, known: readonly string[], names: { items: boolean }) {
  const there = known.filter((c) => set.campaigns.has(c));
  const spellOut = names.items && [...set.campaigns.keys()].some((c) => !known.includes(c));
  const orDm = (v: Record<string, string>): VisibilityValue =>
    Object.keys(v).length > 0 ? v : "dm";
  return (choice: (v: EntityVisibility, campaign: string) => EntityVisibility) =>
    <V extends VisibilityValue | undefined>(v: V): V => {
      if (typeof v === "string") {
        if (!spellOut || !isValidVisibility(v) || !isPlayerVisible(v)) return v;
        return orDm(Object.fromEntries(there.map((c) => [c, choice(v, c)]))) as V;
      }
      if (typeof v !== "object" || Object.keys(v).every((c) => set.campaigns.has(c))) return v;
      return orDm(Object.fromEntries(Object.entries(v).filter(([c]) => set.campaigns.has(c)))) as V;
    };
}

/** Who sees what in one world. */
function closeWorld(
  set: SourceSet,
  id: string,
  known: readonly string[],
  names: { items: boolean },
): SourceSet {
  const change = closerFor(set, known, names);
  const one: SourceSet = { ...set, worlds: new Map([[id, set.worlds.get(id)!]]) };
  const closed = mapNoteVisibility(
    mapVisibility(
      one,
      change((v) => v),
    ),
    // A campaign that hides every note takes a note as shown once it is named.
    change((v, c) => (set.campaigns.get(c)!.notes === "vault" ? v : "dm")),
  );
  return { ...set, worlds: new Map(set.worlds).set(id, closed.worlds.get(id)!) };
}

/** Bring the ticked files back, and what goes with them. */
function assemble(now: Now, version: Version, ticked: ReadonlySet<string>): Outcome {
  const { detail, lines, set: then } = version;
  const chosen = detail.files.filter((f) => ticked.has(f.path));
  const differs = new Set(lines.map((l) => l.path));
  /** Whether a world that stays as it is now may have been another one then. */
  const mayDiffer = (id: string) => !!detail.campaigns || differs.has(worldFile(id));
  /** Whether the version says what campaigns got of a note then. */
  const saysOf = (n: EditorNote) =>
    detail.campaigns
      ? differs.has(n.path) && differs.has(worldFile(n.world))
      : !detail.unreadable?.includes(n.path);
  const needs = new Set<string>();
  const also = new Set<string>();
  const offer = (path: string) => {
    if (lines.some((l) => l.path === path && !l.blocked) && !ticked.has(path)) also.add(path);
  };
  const tell: string[] = [];
  let problem: string | null = null;
  const need = (path: string, otherwise: string) => {
    const line = lines.find((l) => l.path === path);
    if (line && !line.blocked && !ticked.has(path)) needs.add(path);
    else problem ??= otherwise;
  };

  const bare = lines.filter((l) => ticked.has(l.path)).flatMap((l) => l.bare);
  if (bare.length > 0) {
    tell.push(
      `The picture of ${listWords(bare)} is gone for good. Give the map a new one under Pictures before you publish.`,
    );
  }

  // The files themselves.
  const worlds = new Map(now.set.worlds);
  const campaigns = new Map(now.set.campaigns);
  const replace = <T>(map: Map<string, T>, id: string, old: T | undefined) =>
    old === undefined ? map.delete(id) : map.set(id, old);
  for (const f of chosen) {
    const at = readSourcePath(f.path);
    if (at?.kind === "world") replace(worlds, at.id, then.worlds.get(at.id));
    if (at?.kind === "campaign") replace(campaigns, at.id, then.campaigns.get(at.id));
  }
  if (campaigns.size === 0) problem = "Keep at least one campaign.";
  // With the worlds there will be: `allMaps` goes by this list, also for a world that comes back.
  const listed = inOrder(worlds, now.set.atlas.worlds, then.atlas.worlds);
  let set: SourceSet = { atlas: { ...now.set.atlas, worlds: listed }, worlds, campaigns };

  // Who sees it.
  for (const id of worlds.keys()) {
    const isThen = ticked.has(worldFile(id));
    const known = isThen ? then.atlas.campaigns : now.set.atlas.campaigns;
    // A world that is as it was then was written for both.
    set = closeWorld(set, id, known, { items: isThen || mayDiffer(id) });
  }

  // What a campaign says of maps that aren't there.
  const mapOf = new Map(allMaps(set).map((m) => [m.map.id, m]));
  const mapIds = new Set(mapOf.keys());
  const cut: string[] = [];
  for (const [id, c] of campaigns) {
    const maps = Object.entries(c.maps).filter(([m]) => mapIds.has(m));
    if (maps.length === Object.keys(c.maps).length) continue;
    campaigns.set(id, { ...c, maps: Object.fromEntries(maps) });
    if (!ticked.has(campaignFile(id))) continue;
    cut.push(c.name);
    for (const [w, { maps: had }] of then.worlds) {
      if (had.some((m) => Object.hasOwn(c.maps, m.id) && !mapIds.has(m.id))) offer(worldFile(w));
    }
  }
  if (cut.length > 0) {
    tell.push(
      `Some maps ${listWords(cut)} had found then aren't in the atlas now. Tick their world too to bring those back.`,
    );
  }

  // Pins that open a map that isn't there.
  const linked = closeDeadWays(set);
  if (linked !== set) {
    set = linked;
    tell.push("Some pins open a map that won't be there. They become plain pins.");
  }

  // The lists in atlas.yaml, and a place on the ocean for each top map.
  const [first, second] = ticked.has(ATLAS_FILE)
    ? [then.atlas, now.set.atlas]
    : [now.set.atlas, then.atlas];
  const tops = new Map<string, FoundMap>(
    allMaps(set).flatMap((m) => (m.map.parent === undefined ? [[m.map.id, m] as const] : [])),
  );
  const places = new Map(
    [...second.onOcean, ...first.onOcean].filter((p) => tops.has(p.map)).map((p) => [p.map, p]),
  );
  set = {
    ...set,
    atlas: {
      ...first,
      worlds: inOrder(worlds, first.worlds, second.worlds),
      campaigns: inOrder(campaigns, first.campaigns, second.campaigns),
      onOcean: inOrder(
        tops,
        first.onOcean.map((p) => p.map),
      ).map((id) => places.get(id) ?? defaultPlacement(now.set, tops.get(id)!.map)),
    },
  };
  // The sound of the sea, the one thing in there with players of its own.
  const hears = closerFor(set, first.campaigns, { items: true })((v) => v);
  set = { ...set, atlas: mapVisibility({ ...set, worlds: new Map() }, hears).atlas };
  const soundOf = set.atlas.ocean.sound?.world;
  if (soundOf !== undefined && !worlds.has(soundOf)) {
    offer(worldFile(soundOf));
    tell.push("The sound of the sea is from a world that won't be there, so it won't play.");
  }
  if (ticked.has(ATLAS_FILE)) {
    // A place is brought back only for a map that lies on the ocean now.
    const lost = then.atlas.onOcean.filter((p) => !tops.has(p.map)).map((p) => p.map);
    const thenMaps = new Map(allMaps(then).map((m) => [m.map.id, m]));
    const nameOf = (id: string) => (mapOf.get(id) ?? thenMaps.get(id))?.map.name ?? id;
    const places = (ids: string[]) => (ids.length === 1 ? "its place" : "their places");
    const gone = lost.filter((id) => !mapOf.has(id));
    if (gone.length > 0) {
      const worldsOf = new Set(gone.flatMap((id) => thenMaps.get(id)?.world ?? []));
      const before = also.size;
      for (const w of worldsOf) offer(worldFile(w));
      tell.push(
        `${listWords(gone.map(nameOf))} ${gone.length === 1 ? "isn't" : "aren't"} in the atlas now, so ${places(gone)} on the ocean won't come back.${also.size > before ? ` Tick the world too to bring back the ${gone.length === 1 ? "map" : "maps"}.` : ""}`,
      );
    }
    const inside = lost.filter((id) => mapOf.has(id));
    if (inside.length > 0) {
      tell.push(
        `${listWords(inside.map(nameOf))} ${inside.length === 1 ? "sits" : "sit"} inside another map now, so ${places(inside)} on the ocean won't come back.`,
      );
    }
  }
  if (JSON.stringify(set.atlas) === JSON.stringify(now.set.atlas)) {
    set = { ...set, atlas: now.set.atlas };
  }

  // The notes.
  const texts = new Map<string, string | null>();
  const byPath = new Map(now.notes.map((n) => [n.path, n]));
  const oldNotes = new Map(version.notes.map((n) => [n.path, n]));
  for (const f of chosen) {
    if (readSourcePath(f.path)) continue;
    texts.set(f.path, f.text);
    if (f.text === null) byPath.delete(f.path);
    else byPath.set(f.path, oldNotes.get(f.path)!);
  }
  const notes = [...byPath.values()].sort((a, b) => a.title.localeCompare(b.title));
  const byId = new Map<string, EditorNote>();
  for (const n of notes) {
    const twin = byId.get(n.id);
    byId.set(n.id, n);
    if (twin && [twin, n].some((x) => texts.has(x.path))) {
      const other = texts.has(n.path) ? twin : n;
      need(
        other.path,
        `This note is in another place now, as "${other.title}": it can't be in both.`,
      );
    }
    const lostWorld = !set.worlds.has(n.world);
    if (lostWorld && (texts.has(n.path) || now.set.worlds.has(n.world))) {
      const world = texts.has(n.path) ? worldFile(n.world) : n.path;
      need(world, `"${n.title}" would be in a world that isn't there.`);
    }
  }
  for (const n of now.notes) {
    if (byId.has(n.id)) continue;
    if (allMaps(set).some(({ map }) => map.pins?.some((p) => p.note === n.id))) {
      tell.push(`The pins of "${n.title}" go too.`);
    }
    set = forgetNote(n)(set);
  }

  // Pins that would lose their note, or come back without it.
  const pinned = (s: SourceSet) =>
    new Set(allMaps(s).flatMap(({ map }) => (map.pins ?? []).map((p) => p.note)));
  const nowIds = new Set(now.notes.map((n) => n.id));
  const pinnedNow = pinned(now.set);
  for (const id of pinned(set)) {
    if (byId.has(id) || (pinnedNow.has(id) && !nowIds.has(id))) continue;
    const old = version.notes.find((n) => n.id === id);
    const line = old && lines.find((l) => l.path === old.path);
    if (line && !line.blocked) needs.add(line.path);
    else tell.push(`A pin comes back without its note "${old?.title ?? id}".`);
  }

  // Notes: a campaign made since keeps what it gets now, one that comes back what it got then.
  const unsure = new Set<string>();
  const before = { now, then: { set: then, notes: version.notes } };
  for (const c of set.campaigns.keys()) {
    const inNow = now.set.campaigns.has(c);
    if (inNow && then.campaigns.has(c)) continue;
    const ref = inNow ? before.now : before.then;
    const known = new Map(ref.notes.map((n) => [n.path, n]));
    for (const n of notes) {
      if (!set.worlds.has(n.world) || !isPlayerVisible(noteChoice(set, n, c))) continue;
      const was = known.get(n.path);
      if (was && isPlayerVisible(noteChoice(ref.set, was, c))) {
        if (inNow || saysOf(was)) continue;
        unsure.add(n.id);
      }
      set = setNoteSeen(n, c, false)(set);
    }
  }

  const closedTo = (ids: readonly string[], known: readonly string[]) =>
    ids.filter((c) => !known.includes(c)).map((c) => set.campaigns.get(c)!.name);
  const worldNames = (ids: string[]) => listWords(ids.map((id) => set.worlds.get(id)!.world.name));
  const back = [...set.worlds.keys()].filter((id) => ticked.has(worldFile(id)));
  const newer = closedTo([...set.campaigns.keys()], then.atlas.campaigns);
  if (back.length > 0 && newer.length > 0) {
    tell.push(
      `${listWords(newer)} didn't exist then. Their players see nothing on the maps of ${worldNames(back)} until you show it to them again.`,
    );
  }
  const returned = closedTo([...set.campaigns.keys()], now.set.atlas.campaigns);
  const stay = [...set.worlds.keys()].filter((id) => differs.has(worldFile(id)) && !ticked.has(worldFile(id))); // prettier-ignore
  const unknown = [...set.worlds.keys()].filter((id) => mayDiffer(id) && !differs.has(worldFile(id))); // prettier-ignore
  if (returned.length > 0 && stay.length > 0) {
    for (const id of stay) offer(worldFile(id));
    tell.push(
      `The players of ${listWords(returned)} see nothing on the maps of ${worldNames(stay)} as those are now. Tick the maps too to bring back what they saw there.`,
    );
  }
  if (returned.length > 0 && unknown.length > 0) {
    tell.push(
      `The players of ${listWords(returned)} see nothing on the maps of ${worldNames(unknown)}: this version doesn't say what they saw there. Show them what they may see again.`,
    );
  }
  if (unsure.size > 0) {
    tell.push(
      `${unsure.size === 1 ? "1 note is" : `${unsure.size} notes are`} hidden from the players of ${listWords(returned)}: this version doesn't say whether they saw ${unsure.size === 1 ? "it" : "them"}. Show them what they may see again.`,
    );
  }

  // A deleted map comes back unfound: what a campaign had found of it is in the campaign's file.
  const nowMaps = new Set(allMaps(now.set).map((m) => m.map.id));
  const comesBack = [...mapIds].filter((id) => !nowMaps.has(id));
  const forgot = [...set.campaigns.values()].filter((c) => {
    const had = then.campaigns.get(c.id)?.maps ?? {};
    const has = (maps: object) => comesBack.some((id) => Object.hasOwn(maps, id));
    return !ticked.has(campaignFile(c.id)) && has(had) && !has(c.maps);
  });
  if (forgot.length > 0) {
    for (const c of forgot) offer(campaignFile(c.id));
    tell.push(
      `${listWords(forgot.map((c) => c.name))} had found maps that come back now. Tick what they see too, or their players don't get those maps.`,
    );
  }

  const wanted = new Set([
    ...[...set.worlds].flatMap(([id, w]) => (ticked.has(worldFile(id)) ? picturesOf(id, w) : [])),
    ...notes.flatMap((n) =>
      texts.has(n.path) ? n.pictures.map((p) => layerPath(n.world, p)) : [],
    ),
  ]);
  const isChosen = new Set(chosen.map((f) => f.path));
  return {
    set,
    notes,
    texts,
    sources: new Map(
      chosen.flatMap((f) => (readSourcePath(f.path) && f.text !== null ? [[f.path, f.text]] : [])),
    ),
    removes: lines.flatMap((l) => (l.how === "added" && isChosen.has(l.path) ? [l.label] : [])),
    pictures: detail.inTrash.filter((p) => wanted.has(p.path)),
    needs: [...needs],
    also: [...also],
    problem,
    tell,
    brings: chosen.flatMap((f) =>
      f.path === ATLAS_FILE
        ? oceanBrings(set, now.set)
        : lines.flatMap((l) => (l.path === f.path ? [l.label] : [])),
    ),
  };
}

/** What of the ocean's file is another than now. */
function oceanBrings(set: SourceSet, now: SourceSet): string[] {
  if (set.atlas === now.atlas) return [];
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const placed = set.atlas.onOcean.filter((p) =>
    differs(
      p,
      now.atlas.onOcean.find((x) => x.map === p.map),
    ),
  );
  const names = new Map(allMaps(set).map(({ map }) => [map.id, map.name]));
  const [{ sound, ...looks }, { sound: soundNow, ...looksNow }] = [
    set.atlas.ocean,
    now.atlas.ocean,
  ];
  const out = [
    ...(differs(looks, looksNow) ? ["the size and look of the ocean"] : []),
    ...(differs(sound, soundNow) ? ["the sound of the sea"] : []),
    ...(placed.length > 0
      ? [
          `where ${listWords(placed.map((p) => names.get(p.map) ?? p.map))} ${placed.length === 1 ? "lies" : "lie"} on the ocean`,
        ]
      : []),
  ];
  return out.length > 0 ? out : ["the order of worlds, campaigns or maps"];
}

/** What the store would say about a set, or null. */
function mistakeIn(set: SourceSet, old: SourceSet): string | null {
  const values: [string, AtlasFileV2 | WorldFileV2 | CampaignFileV2, unknown][] = [
    [ATLAS_FILE, set.atlas, old.atlas],
    ...[...set.worlds].map(([id, w]) => [worldFile(id), w, old.worlds.get(id)] as [string, WorldFileV2, unknown]), // prettier-ignore
    ...[...set.campaigns].map(([id, c]) => [campaignFile(id), c, old.campaigns.get(id)] as [string, CampaignFileV2, unknown]), // prettier-ignore
  ];
  for (const [path, value, was] of values) {
    const issue = value === was ? null : checkSourceValue(path, value);
    if (issue) return issue.message;
  }
  const check = checkSourceSet(set);
  return check.ok === false ? check.issues[0].message : null;
}

/** The outcome, with the files that have to come too when these don't fit the rest. */
export function outcomeOf(now: Now, version: Version, ticked: ReadonlySet<string>): Outcome {
  const out = assemble(now, version, ticked);
  if (out.problem || out.needs.length > 0) return out;
  const mistake = mistakeIn(out.set, now.set);
  if (!mistake) return out;
  const others = version.lines
    .filter((l) => l.kind !== "note" && !l.blocked && !ticked.has(l.path))
    .map((l) => l.path);
  const fits = (more: string[]) =>
    mistakeIn(assemble(now, version, new Set([...ticked, ...more])).set, now.set) === null;
  const more = [...others.map((p) => [p]), others].find((m) => m.length > 0 && fits(m));
  if (more) return { ...out, needs: more };
  return { ...out, problem: `This doesn't fit with the rest of the atlas: ${mistake}.` };
}
