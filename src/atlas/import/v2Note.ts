/**
 * What schema v2 asks of a note's text before it is written (R-65):
 *
 *   - no `atlas.placements`, `atlas.x` or `atlas.y`: a v2 note can't place
 *     itself on a map, and the build refuses one that tries. Pins live in
 *     `world.yaml`, which this never touches;
 *   - no picture its world's `_atlas/images/` folder doesn't have, in
 *     `atlas.images` or as `![[name.png]]`: the build stops on a missing one.
 *     Web addresses are kept.
 *
 * Relative imports only: the dev server's config loads this file.
 */
import { noteImagePath } from "../content/noteSource";
import { extractImageEmbedFilenames } from "../content/renderEntityMarkdown";
import { parseFrontmatter, stringifyFrontmatter } from "../content/frontmatter";

const isWebAddress = (src: string) => /^(https?:|data:)/i.test(src);

export interface CleanNote {
  text: string;
  /** Pictures left out because the world doesn't have them. */
  dropped: number;
}

/** `hasPicture` gets a path inside the world's `_atlas/images/` folder. */
export function cleanV2Note(text: string, hasPicture: (file: string) => boolean): CleanNote {
  const { data, content } = parseFrontmatter(text);
  let dropped = 0;
  let next = data;
  if (typeof data.atlas === "object" && data.atlas !== null && !Array.isArray(data.atlas)) {
    const { placements, x, y, ...atlas } = data.atlas as Record<string, unknown>;
    let changed = placements !== undefined || x !== undefined || y !== undefined;
    // One picture may be written without a list.
    const images = typeof atlas.images === "string" ? [atlas.images] : atlas.images;
    if (Array.isArray(images)) {
      const kept = images.filter((src: unknown) => {
        if (typeof src !== "string") return false;
        if (isWebAddress(src)) return true;
        const rel = noteImagePath(src);
        return rel.startsWith("images/") && hasPicture(rel.slice("images/".length));
      });
      dropped += images.length - kept.length;
      changed ||= kept.length < images.length;
      if (kept.length > 0) atlas.images = kept;
      else delete atlas.images;
    }
    if (changed) next = { ...data, atlas };
  }

  const missing = new Set(extractImageEmbedFilenames(content).filter((f) => !hasPicture(f)));
  const body =
    missing.size === 0
      ? content
      : content.replace(/!\[\[([^[\]\n]+?)\]\]/g, (whole, inner: string) => {
          if (!missing.has(inner.split("|")[0].trim())) return whole;
          dropped++;
          return "";
        });
  if (next === data && body === content) return { text, dropped };
  return { text: stringifyFrontmatter(body, next), dropped };
}
