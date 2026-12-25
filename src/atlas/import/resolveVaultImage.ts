/**
 * Pure resolution of an Obsidian image embed against a vault file index.
 *
 * Two rules, both required:
 *   1. the image must exist in the index;
 *   2. it must sit inside a folder the DM chose, and never in one Sync skips
 *      (`IGNORED_FOLDERS`: the DM-only ones), whatever was chosen.
 *
 * Rule 2 is a secrecy rule, not a tidiness rule: an embed can name an image
 * living in a DM-only folder, and copying that out would publish it. Refusal
 * is reported to the DM, never silent.
 */
import { shouldConvertToWebp, webpTargetName } from "../assets/imageEncoding";
import { slugify } from "../content/slugify";
import { isIgnoredPath } from "./inferType";

export type VaultImageResolution =
  { ok: true; relPath: string } | { ok: false; reason: "not-found" | "outside-candidates" };

function inCandidates(relPath: string, candidateFolders: string[]): boolean {
  if (candidateFolders.length === 0) return true;
  return candidateFolders.some((f) => relPath === f || relPath.startsWith(`${f}/`));
}

/** The files an embed can mean, the first one first: more than one only for a bare name. */
export function vaultImageHits(
  rawSrc: string,
  noteRelPath: string,
  vaultFileIndex: readonly string[],
): string[] {
  const src = rawSrc.trim();
  if (!src || src.includes("..")) return [];

  // Relative to the note's folder first, then vault-root-relative, then a bare
  // name anywhere: two pictures can share a name, one of them for the DM.
  const noteDir = noteRelPath.split("/").slice(0, -1).join("/");
  const hit = [noteDir ? `${noteDir}/${src}` : src, src].find((p) => vaultFileIndex.includes(p));
  if (hit) return [hit];
  return src.includes("/") ? [] : vaultFileIndex.filter((p) => p.split("/").pop() === src);
}

export function resolveVaultImage(
  rawSrc: string,
  noteRelPath: string,
  vaultFileIndex: string[],
  candidateFolders: string[],
): VaultImageResolution {
  const [hit] = vaultImageHits(rawSrc, noteRelPath, vaultFileIndex);
  if (!hit) return { ok: false, reason: "not-found" };
  if (!inCandidates(hit, candidateFolders) || isIgnoredPath(hit))
    return { ok: false, reason: "outside-candidates" };
  return { ok: true, relPath: hit };
}

/**
 * Target filename for a copied image. Derived from the entity id and an index —
 * never from the source filename, which can itself be a spoiler
 * ("the-cabal-lair.png") and would trip the image-privacy filename scan.
 *
 * The extension follows the shared encoding policy rather than the source, so
 * the name and the bytes agree: a PNG published as WebP is called `.webp`.
 */
export function vaultImageTargetName(entityId: string, index: number, sourceName: string): string {
  const ext = (sourceName.match(/\.[^.]+$/)?.[0] ?? ".png").toLowerCase();
  // The id comes from the note's own frontmatter and can be anything
  // ("../../x"): only its slug may name a file.
  const base = `${slugify(entityId) || "image"}-${index + 1}`;
  return shouldConvertToWebp(ext) ? webpTargetName(base) : `${base}${ext}`;
}

/**
 * Swap Obsidian image embeds for plain markdown images.
 * An embed with no entry in `copied` was refused or skipped; it is removed
 * rather than left as a broken link or a hint that something exists.
 * `show` writes a copied image's target as markdown.
 */
export function rewriteEmbeds(
  body: string,
  copied: Record<string, string>,
  show: (target: string) => string = (target) => `![](${target})`,
): string {
  return body.replace(/!\[\[([^\]]+)\]\]/g, (_match, inner: string) => {
    const src = String(inner).split("|")[0].trim();
    const target = Object.hasOwn(copied, src) ? copied[src] : undefined;
    return target ? show(target) : "";
  });
}
