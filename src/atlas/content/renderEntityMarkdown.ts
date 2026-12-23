import { dropOrphanFootnoteRefs, renderMarkdownBodyToSafeHtml } from "./markdownCore";
import { stripDmBlocks } from "./dmMarkup";
import { replaceOutsideCode } from "./codeRegions";

export interface RenderOpts {
  showDmNotes: boolean;
  resolveAsset?: (name: string) => string;
}

const EMBED_RE = /!\[\[([^[\]\n]+?)\]\]/g;
const WIKILINK_RE = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g;
const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;
// Obsidian's image-resize pipe syntax: ![[image.png|300]] or ![[image.png|300x200]].
const DIMENSION_RE = /^(\d+)(?:x(\d+))?$/i;

export const DEFAULT_RESOLVE_ASSET = (n: string): string => `/atlas/assets/images/${n}`;

/** Convert Obsidian image embed syntax to standard markdown img before the wikilink pass.
 *  Handles the optional pipe-alias: ![[image.png|Alt text]] → ![Alt text](resolved/image.png)
 *  With no pipe-alias the author gave no description, so the alt is left empty — never the
 *  raw filename. A filename is not a useful description, and it is exactly the text a
 *  screen-reader user (or a broken-image box) is read out when the image can't be shown.
 *  A pipe segment that is purely `W` or `WxH` is Obsidian's resize syntax, not a caption —
 *  it renders `<img width height>` instead of using the digits as alt text.
 *  Non-image embeds (e.g. ![[Some Note]], ![[doc.pdf]]) are not transclusion — Obsidian note
 *  embedding is an explicit non-goal — so they render an inert placeholder instead of a
 *  broken <img> pointing at a note or document that was never an image asset.
 */
/** Filenames referenced via Obsidian image-embed syntax (`![[image.png]]` or
 *  `![[image.png|alias]]`), in document order. Non-image embeds (note
 *  transclusion, PDFs, etc.) are excluded — same filter `resolveImageEmbeds`
 *  itself applies. Single source of truth for "what image embeds does this
 *  body reference," shared by the build's asset-existence check and the
 *  standalone asset auditor so the two can't drift apart. */
export function extractImageEmbedFilenames(md: string): string[] {
  const out: string[] = [];
  const re = new RegExp(EMBED_RE.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(md)) !== null) {
    const raw = m[1];
    const pipeIdx = raw.indexOf("|");
    const filename = (pipeIdx >= 0 ? raw.slice(0, pipeIdx) : raw).trim();
    if (IMAGE_EXT_RE.test(filename)) out.push(filename);
  }
  return out;
}

/** Rename the files of image embeds (`![[old.png|alt]]`), the alias kept. Every embed,
 *  in code too: the build uses it to swap a DM file name for the one that ships. */
export function renameImageEmbeds(md: string, names: ReadonlyMap<string, string>): string {
  return md.replace(new RegExp(EMBED_RE.source, "g"), (whole, raw: string) => {
    const pipeIdx = raw.indexOf("|");
    const name = names.get((pipeIdx >= 0 ? raw.slice(0, pipeIdx) : raw).trim());
    return name === undefined ? whole : `![[${name}${pipeIdx >= 0 ? raw.slice(pipeIdx) : ""}]]`;
  });
}

export function resolveImageEmbeds(
  md: string,
  resolveAsset: (name: string) => string = DEFAULT_RESOLVE_ASSET
): string {
  return replaceOutsideCode(md, EMBED_RE, (...args: unknown[]) => {
    const name = args[1] as string;
    const pipeIdx = name.indexOf("|");
    const filename = (pipeIdx >= 0 ? name.slice(0, pipeIdx) : name).trim();
    const alt = pipeIdx >= 0 ? name.slice(pipeIdx + 1).trim() : "";
    if (!IMAGE_EXT_RE.test(filename)) {
      return `<span class="atlas-embed-missing">embedded note not shown</span>`;
    }
    const dims = pipeIdx >= 0 ? DIMENSION_RE.exec(alt) : null;
    if (dims) {
      const [, width, height] = dims;
      const heightAttr = height ? ` height="${height}"` : "";
      return `<img src="${resolveAsset(filename)}" width="${width}"${heightAttr} alt="">`;
    }
    return `![${alt}](${resolveAsset(filename)})`;
  });
}

export function renderEntityMarkdown(body: string, opts: RenderOpts): string {
  const resolveAsset = opts.resolveAsset ?? DEFAULT_RESOLVE_ASSET;

  let text = opts.showDmNotes
    ? body
    : dropOrphanFootnoteRefs(stripDmBlocks(body).text);

  // ![[image.ext]] → markdown image (resolved), before wikilink pass.
  text = resolveImageEmbeds(text, resolveAsset);

  // [[target#anchor|alias]] → styled non-navigating reference.
  // data-link holds the entity name only (no anchor) so navigation resolves the
  // entity regardless of whether the anchor exists in the rendered view.
  text = text.replace(WIKILINK_RE, (_m, target: string, alias?: string) => {
    const hashIdx = target.indexOf("#");
    const entityName = (hashIdx >= 0 ? target.slice(0, hashIdx) : target).trim();
    const label = (alias ?? target).trim();
    return `<span class="atlas-wikilink" data-link="${entityName}">${label}</span>`;
  });

  return renderMarkdownBodyToSafeHtml(text);
}
