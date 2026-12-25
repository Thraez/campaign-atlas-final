/**
 * "Hide the note too" (R-119): whether setting one note to DM only takes a
 * clashing name out of everything the campaign's players get. When that isn't
 * certain, there is no button.
 */
import { normalizeName, type NameCollision } from "@/atlas/content/resolveCampaign";
import { readNote } from "@/atlas/content/readNote";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { choicesOf } from "./hiddenParts";
import { playerHtml, playerLine, playersBody, type PartsShown } from "./noteLinks";
import { setNoteSeen } from "./noteCommands";
import { campaignVerdicts, type Verdicts } from "./verdicts";

export type HideChoice = { name: string } & (
  | {
      note: EditorNote;
      after: SourceSet;
      /** What players may no longer read once the note is hidden. */
      words: string[];
      /** What else they lose with the note, for the DM to read. */
      also: string[];
    }
  | { note?: EditorNote; after?: undefined; words?: undefined; also?: undefined }
);

/**
 * What the change takes from the players besides the note and its own pins: an
 * area linked to the note goes too, and hides what is inside it (rule 9).
 */
function lostToo(
  set: SourceSet,
  notes: readonly EditorNote[],
  hidden: EditorNote,
  before: Verdicts,
  then: Verdicts,
): { also: string[]; labels: string[] } {
  const titles = new Map(notes.map((n) => [n.id, n.title]));
  const also: string[] = [];
  const labels: string[] = [];
  const kept = new Set<string>();
  for (const m of [...set.worlds.values()].flatMap((w) => w.maps ?? [])) {
    const gone = (...item: Parameters<Verdicts["why"]>) =>
      before.why(...item) === null && then.why(...item) !== null;
    const mapGone = gone("map", m.id);
    if (mapGone) also.push(`the map "${m.name}"`);
    // What is on a map that goes needs no line of its own.
    const tell = (what: string) => mapGone || also.push(what);
    for (const r of m.regions ?? []) {
      if (gone("region", m.id, r.id)) tell(`the area "${r.name}"`);
    }
    for (const r of m.routes ?? []) {
      if (gone("route", m.id, r.id)) tell(`the route "${r.name}"`);
    }
    for (const s of m.sound ?? []) {
      if (gone("sound", m.id, s.id)) tell(`the sound "${s.name ?? s.id}"`);
    }
    for (const [i, p] of (m.pins ?? []).entries()) {
      if (p.label && then.why("pin", m.id, i) === null) kept.add(p.label);
      if (!gone("pin", m.id, i)) continue;
      if (p.label) labels.push(p.label);
      if (p.note !== hidden.id) tell(`the pin of "${titles.get(p.note) ?? p.note}"`);
    }
  }
  for (const n of notes) {
    if (n.id !== hidden.id && before.note(n.id) === null && then.note(n.id) !== null) {
      also.push(`the note "${n.title}"`);
    }
  }
  return { also: [...new Set(also)], labels: labels.filter((l) => !kept.has(l)) };
}

/** The clashing names, without the id of a note whose title clashes as well: to the DM that is one name. */
export function clashNames(
  collisions: readonly NameCollision[],
  notes: readonly EditorNote[],
): string[] {
  const isId = ({ name, shipped }: NameCollision) =>
    shipped.kind === "note" &&
    name === shipped.id &&
    collisions.some(
      (c) => c.shipped.kind === "note" && c.shipped.id === shipped.id && c.name !== name,
    );
  const shown = ({ name, shipped }: NameCollision) => {
    const title = notes.find((n) => shipped.kind === "note" && n.id === shipped.id)?.title;
    return title && normalizeName(title) === normalizeName(name) ? title : name;
  };
  return [...new Set(collisions.filter((c) => !isId(c)).map(shown))];
}

/** One per clashing note, or per name where a note can't end it. With `after`, hiding `note` ends the clash and starts no other. */
export function hideChoices(
  set: SourceSet,
  notes: readonly EditorNote[],
  campaign: string,
): HideChoice[] {
  const before = campaignVerdicts(set, notes, campaign);
  const known = new Set(before.collisions.map((c) => normalizeName(c.name)));
  const names = new Map(before.collisions.map((c) => [normalizeName(c.name), c.name]));
  const all = [...names].map(([key, name]): HideChoice => {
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
    const { also, labels } = lostToo(set, notes, note, before, then);
    const already = new Set(before.mustNotShip);
    const gone = then.mustNotShip.filter((n) => !already.has(n));
    const words = [...new Set([name, note.title, ...note.aliases, ...gone, ...labels])];
    return { name, note, after, words, also };
  });
  // Its id and its title are two names, and one button hides both.
  return all.reduce<HideChoice[]>((out, c) => {
    const i = out.findIndex((o) => o.after && c.after && o.note === c.note);
    const twin = out[i];
    if (!twin?.after || !c.after) return [...out, c];
    const words = [...new Set([...twin.words, ...c.words])];
    return out.with(i, { ...twin, name: twin.note.title, words });
  }, []);
}

/** Letters and digits only, so markup, quotes and dashes can't hide a name. */
const bare = (s: string) =>
  ` ${s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** The first of these words that the text says. */
const saysOne = (text: string, words: readonly string[]) => {
  const all = bare(text);
  return words.find((w) => bare(w).trim() !== "" && all.includes(bare(w)));
};

const firstSaid = (texts: readonly string[], words: readonly string[]) => {
  for (const t of texts) {
    const word = saysOne(t, words);
    if (word !== undefined) return word;
  }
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
  parts: PartsShown,
): string[] {
  const { atlas, data } = readNote(raw, note.path);
  const line = playerLine(notes, hidden);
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
  ).map(line);
  // A link's target goes to the players too, not only the words shown for it.
  const links =
    line(playersBody(note, raw, notes, hidden, parts)).match(/(?<!!)\[\[[^\]]*\]\]/g) ?? [];
  const html = playerHtml(note, raw, notes, hidden, null, parts);
  const shown = [...html.matchAll(/(?:alt|title)="([^"]*)"/g)].map((m) => m[1]);
  return [
    note.title,
    ...note.aliases,
    ...props,
    ...links,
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
): Promise<{ word: string; where: string } | null> {
  const v = campaignVerdicts(after, notes, campaign);
  for (const [where, texts] of mapTexts(after, v)) {
    const word = firstSaid(texts, words);
    if (word !== undefined) return { word, where };
  }
  const hidden = (n: EditorNote) => v.note(n.id) !== null;
  for (const note of notes.filter((n) => !hidden(n))) {
    const raw = await read(note);
    // Most notes don't say it at all: only those that do are worked out in full.
    const roughly = `${note.title}\n${note.aliases.join("\n")}\n${raw}`;
    if (firstSaid([roughly, roughly.replace(/[*_~]|<[^>]*>/g, "")], words) === undefined) continue;
    // `isPublic`: only what everyone reads counts, as with a secret.
    const parts = { choices: choicesOf(after, note.world), isPublic: true };
    const word = firstSaid(noteTexts(note, raw, notes, hidden, parts), words);
    if (word !== undefined) return { word, where: `the note "${note.title}"` };
  }
  return null;
}
