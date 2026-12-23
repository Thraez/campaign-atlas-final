/** What the DM may want to know before publishing, but that stops nothing (E12). */
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import { findWikilinks } from "../../../src/atlas/content/parseWikilinks";
import { createProjectionContext } from "../../../src/atlas/content/projectEntityForPlayer";
import { scanContentFolder } from "../../../src/atlas/content/scanContentFolder";
import type { Finding } from "../../../src/editor/publish/types";
import { notesShippingNowhere } from "../build/notesShippingNowhere";
import { readContentFiles } from "../readContentFiles";
import { locate, readText, type Content, type Known } from "./content";

/** `NO_SCALE` of the editor's `model/scale.ts`: a scale left for later. */
const NO_UNIT = "px";

export function publishWarnings(c: Content): Finding[] {
  const { model, notes } = c.loaded;
  const known = (want: Known["target"]) =>
    c.known.find((k) => JSON.stringify(k.target) === JSON.stringify(want));
  const out: Finding[] = [];

  const { excluded } = scanContentFolder(
    readContentFiles(c.cfg.contentRoot, c.cfg.contentRoot),
    c.cfg,
  );
  const links = createProjectionContext(
    notes.map((n) => n.note),
    excluded,
  );
  for (const { note } of notes) {
    const k = known({ kind: "note", note: note.id });
    if (!k || k.shipsTo.size === 0) continue;
    const at = { file: k.file, target: k.target };
    if (note.type?.toLowerCase() === "monument" && !hasPicture(note.atlas)) {
      out.push({ message: `${note.title} is a monument without a picture.`, ...at });
    }
    const kept = secretsFor(note.atlas);
    if (kept.length > 0) {
      out.push({
        message: `${note.title} has a secret for ${kept.join(", ")}. Player keys stay on this computer, so a site that is built on GitHub leaves it out.`,
        ...at,
      });
    }
    // A link to a note that is there but hidden fails the build, so it isn't one of these.
    const text = stripDmBlocks(note.body).text;
    const missing = findWikilinks(text, links)
      // `![[…]]` is a picture; the build checks those.
      .filter((f) => f.link.broken && !f.inCode && text[f.span.start - 1] !== "!")
      .map((f) => f.link.target);
    const lines = missing.length > 0 ? readText(c.root, k.file).split("\n") : [];
    for (const target of new Set(missing)) {
      const line = lines.findIndex((l) => l.includes(`[[${target}`));
      out.push({
        message: `${note.title} links to "${target}", but there is no such note. Players see plain text.`,
        ...at,
        line: line < 0 ? undefined : line + 1,
      });
    }
  }
  for (const m of model.worlds.flatMap((w) => w.maps)) {
    const k = known({ kind: "map", mapId: m.id });
    if (k && k.shipsTo.size > 0 && m.scale?.unitLabel === NO_UNIT) {
      out.push({ message: `${m.name} has no scale.`, file: k.file, target: k.target });
    }
  }
  for (const w of notesShippingNowhere(model, notes)) {
    const at = locate(c, w);
    const title = notes.find((n) => at.target?.kind === "note" && n.note.id === at.target.note);
    out.push({
      message: `${title?.note.title ?? "A note"} is marked for players, but no campaign gets it.`,
      detail: w.slice(w.indexOf(" — ") + 3),
      ...at,
    });
  }
  return out;
}

/** The characters a note keeps a secret for. */
function secretsFor(atlas: Record<string, unknown>): string[] {
  const all = Array.isArray(atlas.secrets) ? (atlas.secrets as ({ for?: unknown } | null)[]) : [];
  return [...new Set(all.map((s) => s?.for).filter((n) => typeof n === "string" && n.trim()))].map(
    String,
  );
}

function hasPicture(atlas: Record<string, unknown>): boolean {
  return Array.isArray(atlas.images) && atlas.images.length > 0;
}
