/**
 * What a note's `[[links]]` lead to, and how the note reads (R-63), by the
 * build's own link rules and renderer.
 */
import { resolveWikilink } from "@/atlas/content/parseWikilinks";
import {
  createProjectionContext,
  projectEntityForPlayer,
  redactPartLinks,
  redactSecretLinks,
  type ProjectionContext,
} from "@/atlas/content/projectEntityForPlayer";
import { linkTargets } from "@/atlas/content/noteSource";
import { readNote } from "@/atlas/content/readNote";
import { DEFAULT_RESOLVE_ASSET, renderEntityMarkdown } from "@/atlas/content/renderEntityMarkdown";
import { withShownParts, type ShownParts } from "@/atlas/content/hiddenParts";
import {
  replaceSecretMarkers,
  stripDmBlocks,
  stripDmFromShippingString,
} from "@/atlas/content/dmMarkup";
import { noteSecrets, secretProblem, type NoteSecret } from "@/atlas/content/noteSecrets";
import { imageUrl, type EditorNote } from "../api";
import { secretBox } from "./secrets";
import { layerPath } from "./tree";

const contextOf = (
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
  /** Hidden names of what isn't in `notes`. */
  more: readonly string[] = [],
) =>
  createProjectionContext(
    notes.map((n) => ({ ...n, isSecret: hidden(n) })),
    more.map((title) => ({ id: `hidden: ${title}`, title })),
  );

export interface LinkIndex {
  /** The id of the note a link leads to. */
  idOf: (target: string) => string | undefined;
  /** The notes that link to a note, itself left out. */
  into: (id: string) => EditorNote[];
}

export function linkIndex(notes: readonly EditorNote[]): LinkIndex {
  const ctx = contextOf(notes, (n) => n.secret);
  const idOf = (target: string) => resolveWikilink(target, undefined, ctx).resolvedId;
  // Worked out once: the panel asks at every letter typed (R-84).
  let from: Map<string, EditorNote[]> | null = null;
  const allLinks = () => {
    const out = new Map<string, EditorNote[]>();
    for (const n of notes) {
      for (const to of new Set(n.links.map(idOf))) {
        if (to === undefined || to === n.id) continue;
        const list = out.get(to);
        if (list) list.push(n);
        else out.set(to, [n]);
      }
    }
    return out;
  };
  return {
    idOf,
    into: (id) => (from ??= allLinks()).get(id) ?? [],
  };
}

export interface LinkProblem {
  target: string;
  /** The note it leads to; none when there is no such note. */
  note?: EditorNote;
  /** The campaigns whose players get this note but not that one. */
  campaigns: string[];
}

/** Links that lead nowhere, and links players could follow to a note hidden from them. */
export function linkProblems(
  note: EditorNote,
  notes: readonly EditorNote[],
  index: LinkIndex,
  campaigns: readonly string[],
  seen: (campaign: string, id: string) => boolean,
  /** The hidden parts of the note that everyone gets. */
  shownParts: readonly string[] = [],
): LinkProblem[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const shownLinks = shownParts.flatMap((text) => linkTargets(text, true));
  const hidden = [...new Set([...note.playerLinks, ...shownLinks])].flatMap(
    (target): LinkProblem[] => {
      const to = byId.get(index.idOf(target) ?? "");
      if (!to || to.id === note.id) return [];
      const those = campaigns.filter((c) => seen(c, note.id) && !seen(c, to.id));
      return those.length > 0 ? [{ target, note: to, campaigns: those }] : [];
    },
  );
  const nowhere = note.links
    .filter((t) => index.idOf(t) === undefined)
    .map((target) => ({ target, campaigns: [] }));
  return [...hidden, ...nowhere];
}

const pictureUrl = (world: string) => (file: string) =>
  imageUrl(layerPath(world, `images/${file}`));

/** The note's text as the DM's own atlas shows it, with every secret open. */
export function dmHtml(note: EditorNote, raw: string): string {
  const secrets = noteSecrets(raw);
  const html = renderEntityMarkdown(readNote(raw, note.path).body, {
    showDmNotes: true,
    resolveAsset: pictureUrl(note.world),
  });
  return replaceSecretMarkers(html, (id) => {
    const s = secrets.find((x) => x.id === id.trim());
    return s ? secretBox(s, true) : "";
  });
}

/** The text of a `%%` part everyone gets, as players who don't get the `hidden` notes read it. */
export function partAsRead(
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
  more: readonly string[],
): (note: EditorNote, part: string) => string {
  const ctx = contextOf(notes, hidden, more);
  return (note, part) =>
    redactSecretLinks(redactPartLinks(part, ctx, { fromVault: note.synced, locked: false }), ctx)
      .text;
}

/** What the DM shows of the notes' hidden parts: the choices of the note's world. */
export interface PartsShown {
  choices: unknown;
  isPublic: boolean;
}

/** A summary, label or other short text of a note, as players who don't get the `hidden` notes read it. */
export function playerLine(
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
): (text: string) => string {
  const ctx = contextOf(notes, hidden);
  return (text) => redactSecretLinks(stripDmFromShippingString(text) ?? "", ctx).text;
}

/** The note's text as its players' build starts from it (`build-atlas.ts` does the same). */
function playersNote(
  note: EditorNote,
  raw: string,
  ctx: ProjectionContext,
  shown: PartsShown | undefined,
): ShownParts {
  const source = readNote(raw, note.path);
  if (!shown) return { body: source.body, locked: [] };
  return withShownParts(source, shown.choices, shown.isPublic, (text, to) =>
    redactPartLinks(text, ctx, { fromVault: note.synced, locked: to !== "everyone" }),
  );
}

/** The same without what is hidden: the words players get, marks and all. */
export const playersBody = (
  note: EditorNote,
  raw: string,
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
  shown: PartsShown,
): string => stripDmBlocks(playersNote(note, raw, contextOf(notes, hidden), shown).body).text;

/**
 * The note's text as a player reads it, who doesn't get the `hidden` notes.
 * `characters`: who has a player key; a secret for anyone else isn't there.
 * `shown`: without it, no `%%` part is there.
 */
export function playerHtml(
  note: EditorNote,
  raw: string,
  notes: readonly EditorNote[],
  hidden: (n: EditorNote) => boolean,
  characters: readonly string[] | null = null,
  shown?: PartsShown,
): string {
  const ctx = contextOf(notes, hidden);
  const { body, locked } = playersNote(note, raw, ctx, shown);
  const own = noteSecrets(raw);
  const all = [
    ...own,
    ...locked.map((p, i): NoteSecret => ({
      index: own.length + i,
      id: p.id,
      lock: "character",
      who: p.for,
      password: "",
      teaser: "",
      reveal: p.reveal,
    })),
  ];
  const secrets = all.filter((s) => secretProblem(s, all, characters) === null);
  const { bodyHtml } = projectEntityForPlayer(
    {
      id: note.id,
      title: note.title,
      type: note.type,
      world: note.world,
      visibility: note.visibility,
      aliases: note.aliases,
      tags: [],
      images: [],
      body,
      bodyHtml: "",
      frontmatter: {},
      sourcePath: note.path,
      links: [],
      backlinks: [],
      // Only which there are: the projection leaves their places in the text.
      secrets: secrets.map((s) => ({
        id: s.id,
        lockType: s.lock,
        salt: "",
        iv: "",
        ciphertext: "",
      })),
    },
    ctx,
  );
  // The build renames pictures when it copies them; here they come from the dev server.
  const from = `src="${DEFAULT_RESOLVE_ASSET("")}`;
  const html = bodyHtml.replace(/<span[^>]*data-secret-id="([^"]*)"[^>]*><\/span>/g, (_m, id) => {
    const s = secrets.find((x) => x.id === id);
    return s ? secretBox(s, false) : "";
  });
  return html
    .split(from)
    .map((part, i) => {
      if (i === 0) return part;
      const end = part.indexOf('"');
      return `src="${pictureUrl(note.world)(decodeURI(part.slice(0, end)))}${part.slice(end)}`;
    })
    .join("");
}
