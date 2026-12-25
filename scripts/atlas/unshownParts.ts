/**
 * What `check-player-secrets` looks for of the `%%` parts (R-118): the text of every one that this
 * campaign's players weren't given, by what the content folder says and not by what the build did.
 */
import fs from "node:fs";
import path from "node:path";
import { stripDmBlocks, stripDmFromShippingString } from "../../src/atlas/content/dmMarkup";
import { hiddenParts, shownTo, type HiddenPart } from "../../src/atlas/content/hiddenParts";
import {
  createProjectionContext,
  redactSecretLinks,
} from "../../src/atlas/content/projectEntityForPlayer";
import { everyAlias, type Note } from "../../src/atlas/content/readNote";
import { resolveCampaign } from "../../src/atlas/content/resolveCampaign";
import { readHosting } from "./hosting";
import { loadAtlasModel, type LoadAtlasModelConfig, type LoadedContent } from "./loadAtlasModel";
import { openMapTexts, openProperties } from "./openTexts";
import { decodeForSearch, isReportableName, textSearch, type SecretEntry } from "./secretSearch";

/** A shorter line is searched for only in what players get of its own note. */
const MIN_LINE = 24;

export interface UnshownParts {
  /** Not to be in any file. */
  lines: SecretEntry[];
  /** What the text of the note with this id holds of its own unshown parts, by where they are written. */
  inNote: (id: string, text: string) => string[];
}

interface Judged {
  note: Note;
  unshown: HiddenPart[];
  /** What its players may read of its text; "" when they don't get the note. */
  open: string;
}

/** The content as this campaign gets it; null when that isn't sure, and then no part counts as shown. */
function campaignOf(configPath: string, contentDir: string, wanted: string | undefined) {
  if (!fs.existsSync(path.join(contentDir, "_atlas", "atlas.yaml"))) return null;
  let loaded: LoadedContent;
  try {
    const cfg = JSON.parse(fs.readFileSync(configPath, "utf8")) as LoadAtlasModelConfig;
    loaded = loadAtlasModel(contentDir, cfg, { root: path.dirname(configPath) });
  } catch {
    return null;
  }
  const { model, notes } = loaded;
  const [only, ...more] = model.campaigns.map((c) => c.id);
  const campaign = wanted ?? (more.length === 0 ? only : undefined);
  if (campaign === undefined || !model.campaigns.some((c) => c.id === campaign)) return null;
  const resolved = resolveCampaign(model, notes, campaign);
  const hidden = new Set(resolved.notes.flatMap((v) => (v.ships ? [] : [v.id])));
  const worlds = new Map(model.worlds.map((w) => [w.world.id, w]));
  return {
    notes: new Map(
      notes.flatMap((n) => {
        const world = worlds.get(n.world);
        const its = { choices: world?.hiddenParts, calendar: world?.calendar };
        return hidden.has(n.note.id) ? [] : [[n.note.relPath, its]];
      }),
    ),
    mapTexts: openMapTexts(model, resolved),
  };
}

/** A line as written, and as a page would have it: links and emphasis are words there. */
function readings(line: string): string[] {
  const asRead = line
    .replace(/!?\[\[([^\]|]*)(?:\|([^\]]*))?\]\]/g, (_m, to: string, shown?: string) => shown ?? to)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_~`]+/g, "");
  const ends = [line, asRead].map((l) => l.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""));
  return [...new Set(ends.flatMap((l) => [l, decodeForSearch(l, false), decodeForSearch(l)]))];
}

const linesOf = (part: HiddenPart) => part.text.split(/\r?\n/).flatMap(readings);

/** `notes`: every note of the content folder, read or not. */
export function unshownParts(
  notes: readonly Note[],
  configPath: string,
  contentDir: string,
  campaign?: string,
): UnshownParts {
  const gets = campaignOf(configPath, contentDir, campaign);
  const isPublic = readHosting(path.dirname(configPath), configPath) === "public";
  const shipsTo = (note: Note) => (gets ? gets.notes.has(note.relPath) : !note.isSecret);
  const [given, kept] = [notes.filter(shipsTo), notes.filter((n) => !shipsTo(n))];
  const links = createProjectionContext(
    given.map((n) => ({ ...n, isSecret: false })),
    kept.map((n) => ({ id: n.id, title: n.title, aliases: everyAlias(n) })),
  );
  // Players get "…" for a link to a hidden note, so what it says isn't open.
  const asGiven = (text: string) => redactSecretLinks(text, links).text;
  const judged = notes.map((note): Judged => {
    const mine = gets?.notes.get(note.relPath);
    const parts = hiddenParts(note);
    const isOpen = (p: HiddenPart) =>
      mine !== undefined && shownTo(p, note.id, mine.choices, isPublic) === "everyone";
    return {
      note,
      unshown: parts.filter((p) => !isOpen(p)),
      open: shipsTo(note)
        ? asGiven(
            [stripDmBlocks(note.body).text, ...parts.filter(isOpen).map((p) => p.text)].join("\n"),
          )
        : "",
    };
  });
  // A line that players may read elsewhere is no leak: in another note, a title, a name on a map.
  const ids = new Set(given.map((n) => n.id));
  const short = [
    ...given.flatMap((n) =>
      openProperties(n, (id) => ids.has(id), gets?.notes.get(n.relPath)?.calendar),
    ),
    ...(gets?.mapTexts ?? []),
  ].flatMap((t) => asGiven(stripDmFromShippingString(t) ?? "") || []);
  // The mark between them keeps a line from being read across two of them.
  const allOpen = [judged.map((j) => j.open).join("\n"), ...new Set(short)]
    .flatMap(readings)
    .join("\n\u0001\n");
  const long = judged.flatMap(({ note, unshown }) =>
    [...new Set(unshown.flatMap(linesOf))]
      .filter((name) => name.length >= MIN_LINE)
      .map((name): SecretEntry => ({
        name,
        source: `a hidden part of ${note.relPath}`,
        field: "title",
      })),
  );
  const readable = new Set(textSearch(long)(allOpen, "text"));
  const byId = new Map<string, Judged[]>();
  for (const j of judged) {
    if (j.unshown.length > 0) byId.set(j.note.id, [...(byId.get(j.note.id) ?? []), j]);
  }
  return {
    lines: long.filter((s) => !readable.has(s)),
    inNote: (id, text) =>
      (byId.get(id) ?? []).flatMap(({ note, unshown, open }) => {
        const own = [...new Set(unshown.flatMap(linesOf))]
          .filter((name) => isReportableName(name))
          .map((name): SecretEntry => ({ name, source: note.relPath, field: "title" }));
        const search = textSearch(own);
        const may = new Set(search(readings(open).join("\n"), "text"));
        return search(text, "text").some((s) => !may.has(s)) ? [note.relPath] : [];
      }),
  };
}
