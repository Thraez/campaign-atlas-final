/** What the DM may want to know before publishing, but that stops nothing (E12). */
import { findWikilinks } from "../../../src/atlas/content/parseWikilinks";
import { looseNameKey } from "../../../src/atlas/content/looseNameKey";
import { resolveCampaign } from "../../../src/atlas/content/resolveCampaign";
import { scanContentFolder } from "../../../src/atlas/content/scanContentFolder";
import type { Finding } from "../../../src/editor/publish/types";
import { dmMarksText, unknownDmMarks } from "../../../src/atlas/import/unknownDmMarks";
import { notesShippingNowhere } from "../build/notesShippingNowhere";
import { noteLinkContext } from "../noteLinks";
import { readContentFiles } from "../readContentFiles";
import { hiddenPartWarnings, playersText } from "./hiddenParts";
import { secretWarnings } from "./secretWarnings";
import { hiddenPinLabels, shippingNamesOf } from "../shippingNames";
import { unknownVaultNames, worldsWithoutVaultNames } from "../vaultNames";
import { leftOutWarnings } from "./leftOut";
import { knownByTarget, readText, type Content } from "./content";

/** `NO_SCALE` of the editor's `model/scale.ts`: a scale left for later. */
const NO_UNIT = "px";

export function publishWarnings(c: Content): Finding[] {
  const { model, notes } = c.loaded;
  const known = knownByTarget(c.known);
  const out: Finding[] = [];

  const { excluded } = scanContentFolder(
    readContentFiles(c.cfg.contentRoot, c.cfg.contentRoot),
    c.cfg,
  );
  const read = notes.map((n) => n.note);
  const dmNames = unknownVaultNames(
    c.root,
    c.cfg.contentRoot,
    [...read, ...excluded],
    () => shippingNamesOf(c.loaded).names,
  );
  const links = noteLinkContext(read, excluded, dmNames);
  for (const id of worldsWithoutVaultNames(c.root, notes)) {
    const name = model.worlds.find((w) => w.world.id === id)?.world.name ?? id;
    out.push({
      message: `This computer hasn't read your vault for ${name} yet, so it can't tell which names there are DM only. Open Sync and press Check first, or players may read such a name where a note links to it.`,
    });
  }
  /** Whether the build redacts a link to `target` for all of these players (`hiddenLinkWarnings` says so). */
  const hidden = new Map(
    model.campaigns.map(({ id }) => {
      const r = resolveCampaign(model, notes, id);
      return [
        id,
        new Set([...r.mustNotShip.names, ...hiddenPinLabels(model, r)].map(looseNameKey)),
      ];
    }),
  );
  const hiddenFrom = (campaigns: ReadonlySet<string>, target: string) =>
    [...campaigns].every((c) => hidden.get(c)?.has(looseNameKey(target)));
  for (const { world, note } of notes) {
    const k = known({ kind: "note", note: note.id });
    if (!k || k.shipsTo.size === 0) continue;
    const at = { file: k.file, target: k.target };
    if (note.type?.toLowerCase() === "monument" && !hasPicture(note.atlas)) {
      out.push({ message: `${note.title} is a monument without a picture.`, ...at });
    }
    // A link to a note that is there but hidden comes from the build itself (`hiddenLinkWarnings`).
    const text = playersText(c, { world, note });
    const marks = unknownDmMarks({ ...note, body: text });
    if (marks.length > 0) {
      const line = readText(c.root, k.file)
        .split("\n")
        .findIndex((l) => l.includes(marks[0]));
      out.push({
        message: dmMarksText(note.title, marks, note.atlas.source === "vault"),
        ...at,
        line: line < 0 ? undefined : line + 1,
      });
    }
    const missing = findWikilinks(text, links)
      // `![[…]]` is a picture; the build checks those.
      .filter((f) => f.link.broken && !f.inCode && text[f.span.start - 1] !== "!")
      .map((f) => f.link.target)
      .filter((target) => !hiddenFrom(k.shipsTo, target));
    const lines = missing.length > 0 ? readText(c.root, k.file).split("\n") : [];
    for (const target of new Set(missing)) {
      const line = lines.findIndex((l) => l.includes(`[[${target}`));
      out.push({
        message: `${note.title} links to "${target}", but there is no such note. Players will read the name "${target}".`,
        ...at,
        line: line < 0 ? undefined : line + 1,
      });
    }
  }
  out.push(...secretWarnings(c), ...hiddenPartWarnings(c), ...leftOutWarnings(c));
  for (const m of model.worlds.flatMap((w) => w.maps)) {
    const k = known({ kind: "map", mapId: m.id });
    if (k && k.shipsTo.size > 0 && m.scale?.unitLabel === NO_UNIT) {
      out.push({ message: `${m.name} has no scale.`, file: k.file, target: k.target });
    }
  }
  const byFile = new Map(notes.map((n) => [n.file, n.note]));
  for (const w of notesShippingNowhere(model, notes)) {
    const note = byFile.get(w.slice(0, w.indexOf(': note "')));
    const at = note && known({ kind: "note", note: note.id });
    out.push({
      message: `${note?.title ?? "A note"} is marked for players, but no campaign gets it.`,
      detail: w.slice(w.indexOf(" — ") + 3),
      ...(at && { file: at.file, target: at.target }),
    });
  }
  return out;
}

function hasPicture(atlas: Record<string, unknown>): boolean {
  return Array.isArray(atlas.images) && atlas.images.length > 0;
}
