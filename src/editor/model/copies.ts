/** Bringing back an older copy of a file (R-73): the command, and what it would change. */
import { noteEntry } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { readSourceFile, readSourcePath, type SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { allMaps, CommandError, type Command } from "./commands";
import { soundName } from "./sound";
import { layerPath } from "./tree";
import { campaignVerdicts } from "./verdicts";

const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Put a world, campaign or atlas file back as `text` has it. */
export const replaceFile =
  (path: string, text: string): Command =>
  (set) => {
    const read = readSourceFile(path, text);
    if (read.ok === false) {
      throw new CommandError(`This copy can't be used any more: ${read.issue.message}.`);
    }
    const at = readSourcePath(path)!;
    const { value } = read;
    if (value.kind === "atlas") {
      const { worlds, campaigns } = value.file;
      if (!sameIds(worlds, set.atlas.worlds) || !sameIds(campaigns, set.atlas.campaigns)) {
        throw new CommandError(
          "Worlds or campaigns were added or deleted since, so this copy doesn't fit any more.",
        );
      }
      return { ...set, atlas: value.file };
    }
    if (at.kind === "atlas") return set;
    return value.kind === "world"
      ? { ...set, worlds: new Map([...set.worlds, [at.id, value.file]]) }
      : { ...set, campaigns: new Map([...set.campaigns, [at.id, value.file]]) };
  };

/** The notes, with the one at `path` as `text` has it. */
export const withNoteText = (
  notes: readonly EditorNote[],
  path: string,
  text: string,
): EditorNote[] =>
  notes.map((n) =>
    n.path === path ? { ...noteEntry(readNote(text, path), path, n.synced), hash: "" } : n,
  );

/** Everything a campaign's players get, by what it is, with its name. */
function seenBy(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
): Map<string, string> {
  const v = campaignVerdicts(set, notes, campaign);
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  const out = new Map<string, string>();
  const add = (key: string, name: string, why: string | null) => {
    if (why === null) out.set(key, name);
  };
  for (const n of notes) add(`note ${n.id}`, n.title, v.note(n.id));
  for (const { map: m } of allMaps(set)) {
    add(`map ${m.id}`, m.name, v.map(m.id));
    for (const [i, p] of (m.pins ?? []).entries()) {
      const name = p.label ?? titles.get(p.note) ?? p.note;
      add(`pin ${m.id} ${p.note} ${p.x} ${p.y}`, `${name} (pin)`, v.pin(m.id, i));
    }
    for (const r of m.regions ?? []) {
      add(`area ${m.id} ${r.id}`, `${r.name} (area)`, v.region(m.id, r.id));
    }
    for (const r of m.routes ?? []) {
      add(`route ${m.id} ${r.id}`, `${r.name} (route)`, v.route(m.id, r.id));
    }
    for (const s of m.sound ?? []) {
      add(`sound ${m.id} ${s.id}`, `${soundName(s)} (sound)`, v.sound(m.id, s.id));
    }
  }
  return out;
}

/** What each campaign's players would get that they don't get now: "campaign: names". */
export function shownAgain(
  now: { set: SourceSet; notes: readonly EditorNote[] },
  next: { set: SourceSet; notes: readonly EditorNote[] },
): { campaign: string; names: string[] }[] {
  return next.set.atlas.campaigns.flatMap((c) => {
    const had = now.set.campaigns.has(c) ? seenBy(now.set, now.notes, c) : new Map();
    const names = [...seenBy(next.set, next.notes, c)]
      .filter(([key]) => !had.has(key))
      .map(([, name]) => name);
    return names.length > 0
      ? [{ campaign: next.set.campaigns.get(c)?.name ?? c, names: [...new Set(names)] }]
      : [];
  });
}

/** The pictures a world's maps would use that aren't in `have`, as its file writes them. */
export function missingPictures(set: SourceSet, world: string, have: readonly string[]): string[] {
  const there = new Set(have.map((src) => layerPath(world, src)));
  const used = allMaps(set)
    .filter((m) => m.world === world)
    .flatMap(({ map }) => map.layers.map((l) => l.src));
  return [...new Set(used)].filter((src) => !there.has(layerPath(world, src)));
}

/** The lines only one of two texts has, in order. */
export function lineChanges(copy: string, now: string): { copy: string[]; now: string[] } {
  const lines = (t: string) => t.replace(/\r\n/g, "\n").split("\n");
  const only = (a: string[], b: string[]) => {
    const left = new Map<string, number>();
    for (const l of b) left.set(l, (left.get(l) ?? 0) + 1);
    return a.filter((l) => {
      const n = left.get(l) ?? 0;
      if (n > 0) left.set(l, n - 1);
      return n === 0 && l.trim() !== "";
    });
  };
  return { copy: only(lines(copy), lines(now)), now: only(lines(now), lines(copy)) };
}
