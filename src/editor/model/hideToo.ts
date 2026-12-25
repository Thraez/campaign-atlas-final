/**
 * "Hide the note too" (R-119): whether setting one note to DM only takes a
 * clashing name out of everything the campaign's players get. When that isn't
 * certain, there is no button.
 */
import { normalizeName } from "@/atlas/content/resolveCampaign";
import { readNote } from "@/atlas/content/readNote";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { playerHtml } from "./noteLinks";
import { setNoteSeen } from "./noteCommands";
import { campaignVerdicts, type Verdicts } from "./verdicts";

export type HideChoice = { name: string } & (
  | { note: EditorNote; after: SourceSet; words: string[] }
  | { note?: EditorNote; after?: undefined; words?: undefined }
);

/** One per clashing name. With `after`, hiding `note` ends the clash and starts no other. */
export function hideChoices(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
): HideChoice[] {
  const before = campaignVerdicts(set, notes, campaign);
  const known = new Set(before.collisions.map((c) => normalizeName(c.name)));
  const names = new Map(before.collisions.map((c) => [normalizeName(c.name), c.name]));
  return [...names].map(([key, name]): HideChoice => {
    const hit = before.collisions.find(
      (c) => normalizeName(c.name) === key && c.shipped.kind === "note",
    );
    const found = notes.filter((n) => n.id === hit?.shipped.id);
    if (found.length !== 1) return { name };
    const note = found[0];
    const after = setNoteSeen(note, campaign, false)(set);
    const then = campaignVerdicts(after, notes, campaign);
    const ends =
      then.note(note.id) !== null &&
      then.collisions.every((c) => {
        const k = normalizeName(c.name);
        return k !== key && known.has(k);
      });
    if (!ends) return { name, note };
    // Routes that stop at its pin go with it, so their names must be gone too.
    const gone = [...set.worlds.values()].flatMap((w) =>
      (w.maps ?? []).flatMap((m) =>
        (m.routes ?? [])
          .filter((r) => !before.why("route", m.id, r.id) && then.why("route", m.id, r.id))
          .map((r) => r.name),
      ),
    );
    return { name, note, after, words: [name, note.title, ...note.aliases, ...gone] };
  });
}

/** Letters and digits only, so markup, quotes and dashes can't hide a name. */
const bare = (s: string) =>
  ` ${s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

const saysOne = (text: string, words: readonly string[]) => {
  const all = bare(text);
  return words.some((w) => bare(w).trim() !== "" && all.includes(bare(w)));
};

/** Every string in a value, but for the keys that players don't get as written. */
function strings(value: unknown, skip: ReadonlySet<string>): string[] {
  if (typeof value === "string") return [value];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) => (skip.has(k) ? [] : strings(v, skip)));
}

const UNREAD = new Set([
  "id",
  "note",
  "entityId",
  "parent",
  "frame",
  "layers",
  "layer",
  "pins",
  "regions",
  "routes",
  "waypoints",
  "sound",
  "src",
  "visibility",
  "opensMap",
  "target",
]);

function mapTexts(set: SourceSet, v: Verdicts): [string, string[]][] {
  return [...set.worlds.values()].flatMap((w) =>
    (w.maps ?? [])
      .filter((m) => v.why("map", m.id) === null)
      .map((m): [string, string[]] => [
        `the map "${m.name}"`,
        strings(
          [
            { ...m },
            ...(m.pins ?? []).filter((_, i) => v.why("pin", m.id, i) === null),
            ...(m.regions ?? []).filter((r) => v.why("region", m.id, r.id) === null),
            ...(m.routes ?? []).filter((r) => v.why("route", m.id, r.id) === null),
          ],
          UNREAD,
        ),
      ]),
  );
}

/** What players get of a note: its names, its text, and what of its properties is shipped. */
function noteTexts(
  note: EditorNote,
  raw: string,
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
): string[] {
  const { atlas, data } = readNote(raw, note.path);
  const profile = atlas.profile as { player?: unknown } | undefined;
  const props = strings(
    [
      atlas.summary,
      atlas.race,
      atlas.canon,
      atlas.credit,
      atlas.dateLabel,
      atlas.aliases ?? data.aliases,
      atlas.tags ?? data.tags,
      atlas.relationships,
      profile?.player,
    ],
    UNREAD,
  ).map((s) => s.replace(/\[\[[^\]]*\]\]/g, " "));
  const html = playerHtml(note, raw, notes, hidden);
  const shown = [...html.matchAll(/(?:alt|title)="([^"]*)"/g)].map((m) => m[1]);
  return [
    note.title,
    ...note.aliases,
    ...props,
    ...shown,
    html.replace(/<[^>]*>/g, " "),
    html.replace(/<[^>]*>/g, ""),
  ];
}

/**
 * Where the players of `campaign` would still read one of these words after
 * the change, or null. `read` gives a note's text and may throw.
 */
export async function stillWritten(
  after: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
  words: readonly string[],
  read: (note: EditorNote) => Promise<string>,
): Promise<string | null> {
  const v = campaignVerdicts(after, notes, campaign);
  for (const [where, texts] of mapTexts(after, v)) {
    if (texts.some((t) => saysOne(t, words))) return where;
  }
  const hidden = (n: EditorNote) => v.note(n.id) !== null;
  for (const note of notes.filter((n) => !hidden(n))) {
    const raw = await read(note);
    // Most notes don't say it at all: only those that do are worked out in full.
    const roughly = `${note.title}\n${note.aliases.join("\n")}\n${raw}`;
    if (!saysOne(roughly, words) && !saysOne(roughly.replace(/[*_~]|<[^>]*>/g, ""), words))
      continue;
    if (noteTexts(note, raw, notes, hidden).some((t) => saysOne(t, words))) {
      return `the note "${note.title}"`;
    }
  }
  return null;
}
