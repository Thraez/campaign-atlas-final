/**
 * Open a self-contained, print-ready window for one or many atlas entities
 * and trigger the browser print dialog. Users can choose "Save as PDF" to
 * produce a player handout (single entity) or a session bundle (many).
 *
 * We render an isolated HTML doc instead of printing the live app so map
 * chrome, sidebars, and toolbars never bleed into the output. The HTML
 * builder is pure (no DOM, no window) so it can be unit tested.
 */
import { toast } from "sonner";
import type { AssetCredit, CreditsConfig, Entity } from "./content/schema";
import { playerTypeLabel } from "./content/typeLabel";
import { normalizeAtlasAssetUrl } from "./url";
import { resolveImageCredit } from "./content/imageCredit";
import { sanitizeAtlasHtml } from "./sanitizeHtml";

/** Names the handout when the caller gives no site name; never a world's own name. */
const DEFAULT_SITE_NAME = "Atlas";

const EMPTY_ENTITIES: Map<string, Entity> = new Map();

const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c] as string,
  );

const HANDOUT_CSS = `
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111; font-family: Georgia, "Times New Roman", serif; line-height: 1.55; }
  .handout { max-width: 720px; margin: 0 auto; padding: 8px 0 24px; }
  @media screen { body { padding: 56px 16px 24px; } }
  .handout + .handout { padding-top: 0; }
  .handout.page-break { page-break-after: always; }
  header.handout-head { border-bottom: 2px solid #b08d3a; padding-bottom: 12px; margin-bottom: 18px; }
  .kicker { text-transform: uppercase; letter-spacing: 0.12em; font-size: 11px; color: #8a6a1f; font-family: "Helvetica Neue", Arial, sans-serif; }
  h1.handout-title { font-family: "Cinzel", Georgia, serif; font-size: 30px; margin: 4px 0 0; color: #1a1a1a; }
  .aliases { font-size: 12px; color: #555; margin: 4px 0 0; font-style: italic; }
  .summary { font-size: 14px; font-style: italic; color: #444; border-left: 3px solid #b08d3a; padding-left: 10px; margin: 14px 0; }
  .rumor { font-size: 12px; font-style: italic; color: #8a6a1f; margin: 6px 0 0; }
  .hero { max-width: 100%; max-height: 340px; border-radius: 4px; margin: 0 auto; display: block; }
  .hero-credit, .story-credit { font-size: 9px; color: #6c6c6c; font-style: italic; text-align: center; margin: 4px 0 16px; font-family: "Helvetica Neue", Arial, sans-serif; }
  .gallery { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; align-items: end; margin: 16px 0 18px; }
  .gallery figure { margin: 0; break-inside: avoid; }
  .gallery img { max-width: 100%; max-height: 180px; border-radius: 3px; display: block; margin: 0 auto; }
  .gallery figcaption { font-size: 9px; color: #6c6c6c; font-style: italic; text-align: center; margin-top: 2px; font-family: "Helvetica Neue", Arial, sans-serif; }
  .body p { margin: 0.6em 0; orphans: 3; widows: 3; }
  .body h1, .body h2, .body h3 { font-family: "Cinzel", Georgia, serif; color: #1a1a1a; margin: 1.2em 0 0.3em; break-after: avoid; }
  .body h1 { font-size: 22px; } .body h2 { font-size: 18px; } .body h3 { font-size: 15px; }
  .body blockquote { border-left: 3px solid #b08d3a; margin: 0.8em 0; padding: 0.1em 0 0.1em 12px; color: #555; font-style: italic; }
  .body table { border-collapse: collapse; width: 100%; margin: 0.8em 0; font-size: 13px; }
  .body th, .body td { border: 1px solid #d8c99c; padding: 4px 8px; text-align: left; }
  .body details { border-left: 3px solid #b08d3a; padding: 2px 0 2px 12px; margin: 0.8em 0; break-inside: avoid; }
  .body summary { font-weight: bold; list-style: none; }
  .body ul, .body ol { padding-left: 1.4em; margin: 0.5em 0; }
  .body a, .body a.atlas-wikilink { color: #5d4a1a; text-decoration: none; border-bottom: 1px dotted #b08d3a; }
  .connections { break-inside: avoid; margin-top: 18px; border-top: 1px solid #e0d4b0; padding-top: 12px; }
  .conn-heading { font-family: "Cinzel", Georgia, serif; font-size: 15px; color: #1a1a1a; margin: 0 0 8px; }
  .connections ul { margin: 0; padding-left: 1.2em; font-size: 13px; }
  .connections li { margin-bottom: 3px; }
  .conn-label { color: #8a6a1f; font-style: italic; }
  .tags { margin-top: 18px; font-size: 11px; color: #6c6c6c; font-family: "Helvetica Neue", Arial, sans-serif; }
  .tags span { display: inline-block; margin-right: 8px; }
  .body .footnotes { margin-top: 1.4em; border-top: 1px solid #e0d4b0; padding-top: 10px; font-size: 12px; color: #555; }
  .body .footnotes ol { padding-left: 1.3em; margin: 0; }
  .body .footnotes li { margin-bottom: 4px; }
  .body a.footnote-ref { color: #8a6a1f; text-decoration: none; font-size: 0.75em; }
  .body a.footnote-backref { color: #888; text-decoration: none; margin-left: 4px; }
  footer.handout-foot { margin-top: 26px; padding-top: 10px; border-top: 1px solid #ddd; font-size: 10px; color: #6c6c6c; font-family: "Helvetica Neue", Arial, sans-serif; display: flex; justify-content: space-between; }
  .body img { max-width: 100%; max-height: 420px; height: auto; display: block; margin: 0.8em auto; break-inside: avoid; }
  .empty { padding: 40px 20px; text-align: center; color: #666; font-style: italic; }
  @media print {
    .no-print { display: none !important; }
    a { color: inherit; text-decoration: none; border-bottom: none; }
  }
  .no-print { position: fixed; top: 12px; right: 12px; z-index: 10; }
  .no-print button { font: 12px "Helvetica Neue", Arial, sans-serif; padding: 6px 12px; background: #1a1a1a; color: #fff; border: none; border-radius: 4px; cursor: pointer; margin-left: 6px; }
`;

/** The footnote extension (`markdownCore.ts`) scopes ids only by the
 *  footnote's own label (`fnref-{id}` / `fn-{id}`), which is fine for a
 *  single rendered entity but collides when several entities' bodyHtml are
 *  concatenated into one bundle and happen to share a label. Rewrite those
 *  ids/hrefs to be unique per entity position in the bundle. */
function scopeFootnoteIds(html: string, scope: number): string {
  return html
    .replace(/id="fnref-([^"]+)"/g, `id="fnref-${scope}-$1"`)
    .replace(/href="#fnref-([^"]+)"/g, `href="#fnref-${scope}-$1"`)
    .replace(/id="fn-([^"]+)"/g, `id="fn-${scope}-$1"`)
    .replace(/href="#fn-([^"]+)"/g, `href="#fn-${scope}-$1"`);
}

/** Render one entity as a self-contained <article>. Page break is applied by
 *  the caller (so the last entity in a bundle doesn't get a trailing blank). */
function renderEntitySection(
  entity: Entity,
  withPageBreak: boolean,
  entitiesById: Map<string, Entity>,
  scope: number,
  assetCredits: Record<string, AssetCredit> | undefined,
  showCredits: boolean,
  siteName: string,
  where: string | null | undefined,
): string {
  const creditFor = (src: string): string | null =>
    showCredits ? resolveImageCredit(src, assetCredits, entity.credit) : null;
  // A picture the story itself shows is printed there, not twice; its credit goes under the story.
  const inStory = (src: string) =>
    !!entity.bodyHtml?.includes(src) || !!entity.bodyHtml?.includes(escapeHtml(src));
  const pictures = entity.images.filter((src) => !inStory(src));
  const storyCredits = [
    ...new Set(entity.images.filter(inStory).flatMap((src) => creditFor(src) ?? [])),
  ];
  const heroImg = pictures[0] ? normalizeAtlasAssetUrl(pictures[0]) : null;
  const heroCredit = pictures[0] ? creditFor(pictures[0]) : null;
  const galleryImgs = pictures.slice(1).map((src) => ({
    url: normalizeAtlasAssetUrl(src),
    credit: creditFor(src),
  }));
  const tagsHtml = entity.tags.length
    ? `<div class="tags">${entity.tags.map((t) => `<span>#${escapeHtml(t)}</span>`).join("")}</div>`
    : "";
  const aliases = entity.aliases.length
    ? `<p class="aliases">Also known as ${escapeHtml(entity.aliases.join(", "))}</p>`
    : "";
  const summary = entity.summary ? `<p class="summary">${escapeHtml(entity.summary)}</p>` : "";
  // entity.bodyHtml is sanitized at build time; it is sanitized again here
  // (defense in depth, as the viewer does before rendering) because the
  // handout is written straight into a window with document.write. Footnote
  // ids/hrefs are then scoped per entity to avoid collisions when this
  // section is concatenated into a multi-entity bundle.
  const body = entity.bodyHtml
    ? scopeFootnoteIds(sanitizeAtlasHtml(entity.bodyHtml), scope)
        // A closed fold can't be opened on paper.
        .replace(/<details(?![^>]*\bopen\b)/g, "<details open")
    : `<p>${escapeHtml(entity.body || "")}</p>`;
  const cls = withPageBreak ? "handout page-break" : "handout";
  // An entry the atlas doesn't hold is left out, never printed by its id.
  const connections = (entity.relationships ?? []).flatMap((r) => {
    const target = entitiesById.get(r.entity);
    if (!target) return [];
    const label = escapeHtml(r.label ?? r.type);
    return `<li><span class="conn-label">${label}:</span> ${escapeHtml(target.title)}</li>`;
  });
  const connectionsHtml = connections.length
    ? `<div class="connections"><h2 class="conn-heading">Connections</h2><ul>${connections.join("")}</ul></div>`
    : "";

  return `<article class="${cls}">
    <header class="handout-head">
      ${(() => {
        const label = playerTypeLabel(entity.type);
        const kicker = [label, entity.race, entity.dateLabel, where].filter(Boolean).join(" · ");
        return kicker ? `<div class="kicker">${escapeHtml(kicker)}</div>` : "";
      })()}
      <h1 class="handout-title">${escapeHtml(entity.title)}</h1>
      ${aliases}
      ${entity.visibility === "rumor" ? `<p class="rumor">A rumor: heard, not confirmed.</p>` : ""}
    </header>
    ${heroImg ? `<img class="hero" src="${escapeHtml(heroImg)}" alt="${escapeHtml(entity.title)}" />` : ""}
    ${heroImg && heroCredit ? `<div class="hero-credit">${escapeHtml(heroCredit)}</div>` : ""}
    ${summary}
    <div class="body">${body}</div>
    ${storyCredits.length ? `<div class="story-credit">${escapeHtml(storyCredits.join(" · "))}</div>` : ""}
    ${
      galleryImgs.length
        ? `<div class="gallery">${galleryImgs
            .map(
              (img) =>
                `<figure><img src="${escapeHtml(img.url)}" alt="" />${img.credit ? `<figcaption>${escapeHtml(img.credit)}</figcaption>` : ""}</figure>`,
            )
            .join("")}</div>`
        : ""
    }
    ${connectionsHtml}
    ${tagsHtml}
    <footer class="handout-foot">
      <span>${escapeHtml(siteName)} · player handout</span>
      <span>${new Date().toLocaleDateString()}</span>
    </footer>
  </article>`;
}

/** Pure builder for the print-window HTML. Exported for testing. */
export function buildHandoutHtml(
  entities: Entity[],
  entitiesById: Map<string, Entity> = EMPTY_ENTITIES,
  assetCredits?: Record<string, AssetCredit>,
  credits?: CreditsConfig,
  siteName: string = DEFAULT_SITE_NAME,
  /** Where the entry is ("Brindlecross, Oskmark"), from `whereIs`. */
  where?: (e: Entity) => string | null | undefined,
): string {
  const docTitle =
    entities.length === 0
      ? "Atlas handout"
      : entities.length === 1
        ? `${entities[0].title} · ${siteName}`
        : `${entities.length} entries · ${siteName}`;

  const showCredits = credits?.badges !== false;

  const sections =
    entities.length === 0
      ? `<div class="empty">No entries selected for this handout.</div>`
      : entities
          .map((e, i) =>
            renderEntitySection(
              e,
              i < entities.length - 1,
              entitiesById,
              i,
              assetCredits,
              showCredits,
              siteName,
              where?.(e),
            ),
          )
          .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&display=swap" rel="stylesheet" />
  <style>${HANDOUT_CSS}</style>
</head>
<body>
  <div class="no-print">
    <button onclick="window.print()">Print / Save as PDF</button>
    <button onclick="window.close()">Close</button>
  </div>
  ${sections}
  <script>
    // Print once the page has loaded (its pictures with it) and the fonts are in,
    // so neither is missing from the PDF. A picture that hangs holds it 8 s at most.
    (function(){
      var fired = false;
      function go(){ if (fired) return; fired = true; setTimeout(function(){ window.focus(); window.print(); }, 250); }
      var fonts = (document.fonts && document.fonts.ready) || Promise.resolve();
      window.addEventListener('load', function(){ fonts.then(go, go); });
      setTimeout(go, 8000);
    })();
  </script>
</body>
</html>`;
}

function openPrintWindow(html: string): boolean {
  // No "noopener" here: with it, window.open returns null by spec, so the
  // handout could never be written. The opener is cut by hand instead.
  const w = window.open("", "_blank", "width=900,height=1100");
  if (!w) {
    toast.error(
      "Your browser blocked the handout window. Allow pop-ups for this site and try again.",
    );
    return false;
  }
  w.opener = null;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

export function printEntityHandout(
  entity: Entity,
  entitiesById: Map<string, Entity> = EMPTY_ENTITIES,
  assetCredits?: Record<string, AssetCredit>,
  credits?: CreditsConfig,
  siteName?: string,
  where?: string | null,
): boolean {
  return openPrintWindow(
    buildHandoutHtml([entity], entitiesById, assetCredits, credits, siteName, () => where),
  );
}

/** Print a bundle of entities as a single PDF, one entity per page. */
export function printEntityBundle(
  entities: Entity[],
  assetCredits?: Record<string, AssetCredit>,
  credits?: CreditsConfig,
  siteName?: string,
): boolean {
  return openPrintWindow(
    buildHandoutHtml(
      entities,
      new Map(entities.map((e) => [e.id, e])),
      assetCredits,
      credits,
      siteName,
    ),
  );
}
