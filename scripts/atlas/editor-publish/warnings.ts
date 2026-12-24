/** What the DM may want to know before publishing, but that stops nothing (E12). */
import { stripDmBlocks } from "../../../src/atlas/content/dmMarkup";
import { findWikilinks } from "../../../src/atlas/content/parseWikilinks";
import { createProjectionContext } from "../../../src/atlas/content/projectEntityForPlayer";
import { looseNameKey } from "../../../src/atlas/content/looseNameKey";
import { resolveCampaign } from "../../../src/atlas/content/resolveCampaign";
import { scanContentFolder } from "../../../src/atlas/content/scanContentFolder";
import { vaultNameOf, vaultNameTargets } from "../../../src/atlas/content/vaultFileName";
import type { Finding } from "../../../src/editor/publish/types";
import { notesShippingNowhere } from "../build/notesShippingNowhere";
import { readContentFiles } from "../readContentFiles";
import { secretWarnings } from "./secretWarnings";
import { hiddenPinLabels, shippingNamesOf } from "../shippingNames";
import { unknownVaultNames } from "../vaultNames";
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
  // As the build resolves them (R-79): by Obsidian file name too, and a name only
  // the vault's DM notes have is hidden, not missing.
  const read = notes.map((n) => ({ ...n.note, vaultName: vaultNameOf(n.note.atlas) }));
  const fileNames = vaultNameTargets(read);
  const dmNames = unknownVaultNames(
    c.root,
    [...read, ...excluded],
    () => shippingNamesOf(c.loaded).names,
  );
  const links = createProjectionContext(
    read.map((n) => ({ ...n, aliases: [...n.aliases, fileNames.get(n.id) ?? n.title] })),
    [
      ...excluded,
      ...excluded.flatMap((n) => {
        const title = vaultNameOf(n.atlas);
        return title ? [{ id: `vault file: ${title}`, title }] : [];
      }),
      ...dmNames.map((title) => ({ id: `vault: ${title}`, title })),
    ],
  );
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
  for (const { note } of notes) {
    const k = known({ kind: "note", note: note.id });
    if (!k || k.shipsTo.size === 0) continue;
    const at = { file: k.file, target: k.target };
    if (note.type?.toLowerCase() === "monument" && !hasPicture(note.atlas)) {
      out.push({ message: `${note.title} is a monument without a picture.`, ...at });
    }
    // A link to a note that is there but hidden comes from the build itself (`hiddenLinkWarnings`).
    const text = stripDmBlocks(note.body).text;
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
  out.push(...secretWarnings(c));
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

function hasPicture(atlas: Record<string, unknown>): boolean {
  return Array.isArray(atlas.images) && atlas.images.length > 0;
}
