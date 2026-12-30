/**
 * The files players would get that no publish can send (R-82): a map's picture
 * or a sound over what the private host takes, or a note's picture over the
 * limit of the size check. That check only knows the published file, whose
 * name is a hash, and only at the end; this names the thing before the build.
 *
 * A picture is measured as it ships, without its metadata. One under fog is
 * baked anew by the build, so its size isn't known yet: `explainScan` says it.
 */
import fs from "node:fs";
import path from "node:path";
import { formatMb, HOST_FILE_LIMIT_BYTES, SIZE_ERROR_BYTES } from "../../../src/atlas/assets/assetSize"; // prettier-ignore
import { noteEntry } from "../../../src/atlas/content/noteSource";
import { oceanSoundShips } from "../../../src/atlas/content/resolveCampaign";
import type { Finding } from "../../../src/editor/publish/types";
import { fileInside } from "../build/campaignStore";
import { stripImageMetadata } from "../pngMetadata";
import { playersText } from "./hiddenParts";
import { locate, type Content, type Known } from "./content";

/** The size of a local file as it ships, when that is over `limit`. */
function over(dir: string, src: string | undefined, limit: number): number | null {
  const abs = src && fileInside(dir, src);
  if (!abs || !fs.existsSync(abs) || fs.statSync(abs).size <= limit) return null;
  const bytes = fs.readFileSync(abs);
  const stripped = stripImageMetadata(bytes);
  const size = stripped?.ok ? stripped.bytes.length : bytes.length;
  return size > limit ? size : null;
}

/** `campaign`: only what its players get. */
export function tooBigFindings(c: Content, campaign?: string): Finding[] {
  const { model, notes } = c.loaded;
  const mine = c.resolved.filter((r) => campaign === undefined || r.campaign === campaign);
  const folder = (world: string) => path.join(c.cfg.contentRoot, world, "_atlas");
  const out: Finding[] = [];
  const add = (what: string, src: string, size: number, limit: number, todo: string, at: object) =>
    out.push({
      message: `${what} is too big to publish: ${formatMb(size)}, and it may be ${formatMb(limit)}. ${todo}`,
      detail: src,
      ...at,
    });
  const addSound = (what: string, dir: string, src: string, at: () => object) => {
    const size = over(dir, src, HOST_FILE_LIMIT_BYTES);
    if (size === null) return;
    add(what, src, size, HOST_FILE_LIMIT_BYTES, "Save it shorter, or as OGG or M4A.", at());
  };
  const known = (target: Known["target"]) =>
    c.known.find((k) => JSON.stringify(k.target) === JSON.stringify(target));

  for (const { world, maps } of model.worlds) {
    const dir = folder(world.id);
    for (const m of maps) {
      const at = () => locate(c, `map "${m.id}"`);
      const seen = mine.filter((r) => r.maps.some((v) => v.id === m.id && v.ships));
      const open = seen.some((r) => {
        const file = model.campaigns.find((x) => x.id === r.campaign)!;
        return !Object.hasOwn(file.maps, m.id) || file.maps[m.id].state !== "fogged";
      });
      for (const { src } of open ? m.layers : []) {
        const size = over(dir, src, HOST_FILE_LIMIT_BYTES);
        if (size === null) continue;
        const todo =
          "Save it smaller, as WebP or with fewer pixels, and use that one under Pictures.";
        add(`The picture of ${m.name}`, src, size, HOST_FILE_LIMIT_BYTES, todo, at());
      }
      for (const s of m.sound ?? []) {
        if (!mine.some((r) => r.sound.some((v) => v.map === m.id && v.id === s.id && v.ships))) {
          continue;
        }
        for (const src of [s.bed.src, s.bed.srcFallback]) {
          if (!src) continue;
          const what = `The sound ${s.name ? `"${s.name}"` : path.basename(src)} on ${m.name}`;
          addSound(what, dir, src, at);
        }
      }
    }
  }
  const hum = model.ocean?.sound;
  if (hum && mine.some((r) => oceanSoundShips(model.ocean, r.campaign))) {
    for (const src of [hum.bed.src, hum.bed.srcFallback]) {
      if (src) addSound("The sound of the ocean", folder(hum.world), src, () => ({}));
    }
  }
  for (const n of notes) {
    if (
      !mine.some((r) => r.notes.some((v) => v.id === n.note.id && v.world === n.world && v.ships))
    ) {
      continue;
    }
    // As the build: a picture in a DM-only part of the text doesn't ship.
    const shipped = { ...n.note, body: playersText(c, n) };
    for (const src of noteEntry(shipped, n.file, false).pictures) {
      const size = over(folder(n.world), src, SIZE_ERROR_BYTES);
      if (size === null) continue;
      const k = known({ kind: "note", note: n.note.id });
      const at = k ? { file: k.file, target: k.target } : {};
      const todo = "Save it smaller and use that one in the note.";
      add(`A picture of the note ${n.note.title}`, src, size, SIZE_ERROR_BYTES, todo, at);
    }
  }
  return out;
}
