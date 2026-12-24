/**
 * Campaign names that would stop a publish. A site never says another
 * campaign's name, nor the name of something its players don't know yet, and
 * the build refuses one that does, whatever the name was meant for.
 */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import type { Verdicts } from "./verdicts";

/** Capitals, accents written another way and signs don't tell two names apart. */
const words = (s: string) =>
  ` ${(
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).join(" ")} `;

/** Whether `text` says `name`, as whole words. The build looks for names of 4 letters and more. */
export const says = (text: string, name: string) =>
  name.trim().length >= 4 && /\S/.test(words(name)) && words(text).includes(words(name));

/** Why a campaign can't have this name beside the others, or null. `id`: the campaign itself. */
export function nameRefusal(set: SourceSet, name: string, id: string): string | null {
  for (const c of set.campaigns.values()) {
    if (c.id === id) continue;
    if (words(c.name) === words(name) || c.name.trim() === name.trim()) {
      return `There is already a campaign called "${c.name}".`;
    }
    if (says(c.name, name) || says(name, c.name)) {
      return `"${name.trim()}" and "${c.name}" are too much alike: players of one would read the name of the other. Choose another name.`;
    }
  }
  return null;
}

interface Thing {
  what: string;
  names: string[];
  /** Whether a campaign's players get it. */
  seen: (v: Verdicts) => boolean;
}

function things(set: SourceSet, notes: readonly EditorNote[]): Thing[] {
  const out: Thing[] = [];
  for (const { world, maps } of set.worlds.values()) {
    out.push({
      what: "the world",
      names: [world.name],
      seen: (v) => maps.some((m) => v.map(m.id) === null),
    });
    for (const m of maps) {
      out.push({ what: "the map", names: [m.name], seen: (v) => v.map(m.id) === null });
      for (const r of m.regions ?? []) {
        out.push({ what: "the area", names: [r.name], seen: (v) => v.region(m.id, r.id) === null });
      }
      for (const r of m.routes ?? []) {
        out.push({ what: "the route", names: [r.name], seen: (v) => v.route(m.id, r.id) === null });
      }
      m.pins?.forEach((p, i) => {
        if (p.label) out.push({ what: "the pin", names: [p.label], seen: (v) => v.pin(m.id, i) === null }); // prettier-ignore
      });
    }
  }
  for (const n of notes) {
    out.push({
      what: "the note",
      names: [n.title, ...n.aliases],
      seen: (v) => v.note(n.id) === null,
    });
  }
  return out;
}

/**
 * What in the atlas a campaign's name clashes with, for the DM to read, or
 * null. `own`: what its players get, null when that is nothing yet. `alone`:
 * there is no other campaign whose site could say its name.
 */
export function nameWarning(
  set: SourceSet,
  notes: readonly EditorNote[],
  name: string,
  own: Verdicts | null,
  alone: boolean,
): string | null {
  if (!name.trim()) return null;
  const all = things(set, notes);
  if (!alone) {
    for (const t of all) {
      const said = t.names.find((x) => says(x, name));
      if (said === undefined) continue;
      return `${t.what[0].toUpperCase()}${t.what.slice(1)} "${said}" has this name${words(said) === words(name) ? " too" : " in it"}. No other campaign may read the name of this one, so that can stop you from publishing. Name the campaign after the group, like "Friday Table".`;
    }
  }
  for (const t of all) {
    const said = t.names.find((x) => says(name, x));
    if (said === undefined || (own && t.seen(own))) continue;
    return `This says the name of ${t.what} "${said}", which these players don't know yet. That stops you from publishing. Choose another name, or show it to them.`;
  }
  return null;
}
