/**
 * The one player projection: a DM-side entity in, the entity a player sees
 * out. `scripts/build-atlas.ts` ships its player build through
 * `projectEntityWithReport`, and the editor's player preview uses
 * `projectEntityForPlayer`, so the two cannot drift (code-retro 08).
 *
 * Imports stay relative: the build runs this file under `tsx` from any
 * working directory, where the `@/` alias may not resolve.
 */
import { isAttachment } from "./attachment";
import { looseNameKey } from "./looseNameKey";
import { markdownToHtml } from "./markdownCore";
import type { Entity, EntityVisibility, ExcludedNoteName } from "./schema";
import {
  replaceSecretMarkers,
  stripDmBlocks,
  stripDmFromShippingString,
  stripSecretMarkers,
} from "./dmMarkup";
import { resolveImageEmbeds } from "./renderEntityMarkdown";
import { findWikilinks, tokenizeWikilinks, renderLinkTokens } from "./parseWikilinks";
import { sanitizeAtlasHtml } from "../sanitizeHtml";
import {
  compactProfile,
  stripDmProfile,
  filterRelationshipsForPlayer,
  type RelationshipFilterResult,
} from "../profiles/profileBuild";

import { noteIsSecret } from "./visibility";

/**
 * Tags that are organizational/meta for the DM but read as jargon to players
 * ("#npc", "#stub"). Stripped from `entity.tags` in player output only; DM
 * builds keep them so the DM can still filter the editor by these.
 */
export const META_TAGS: ReadonlySet<string> = new Set([
  "npc",
  "person",
  "region",
  "settlement",
  "city",
  "town",
  "village",
  "faction",
  "organization",
  "guild",
  "deity",
  "god",
  "event",
  "item",
  "artifact",
  "note",
  "location",
  "ruin",
  "dungeon",
  "cave",
  "temple",
  "shop",
  "port",
  "stub",
  "draft",
  "wip",
  "todo",
]);

export interface ProjectionContext {
  /** ids that must never be linked from player output (DM/hidden notes, folder-excluded notes). */
  secretIds: Set<string>;
  /** Title/alias → id, with the loose fallback (see `NameIndex`). */
  resolveByName: (name: string) => string | undefined;
  /** Folder-path basename fallback — undefined when ambiguous. */
  resolveByBasename: (basename: string) => string | undefined;
  /** Entity id → visibility, for filterRelationshipsForPlayer. */
  entityVisibility: Map<string, EntityVisibility>;
  /**
   * Rendered HTML -> the same, sanitized. A build of several campaigns shares
   * one: most bodies are the same in each, and sanitizing is its slowest step.
   */
  sanitized?: Map<string, string>;
}

export { looseNameKey };

/**
 * Title + alias → id index used to resolve wikilinks. Exact (case-insensitive)
 * names win; otherwise the name with dashes, underscores and spaces folded
 * together (code-retro 06), where one owner wins outright and among several a
 * secret one wins so the link is redacted (fail closed). Basename lookups
 * (Q49) refuse a name owned by more than one entity, unless one is secret.
 */
class NameIndex {
  private readonly exact = new Map<string, string>();
  private readonly owners = new Map<string, Set<string>>();
  private readonly looseOwners = new Map<string, Set<string>>();

  constructor(private readonly secretIds: ReadonlySet<string>) {}

  register(name: string, id: string): void {
    const key = name.toLowerCase();
    this.exact.set(key, id);
    addOwner(this.owners, key, id);
    addOwner(this.looseOwners, looseNameKey(name), id);
  }

  /** A name for `id`, unless some note has that name. */
  registerFree(name: string, id: string): void {
    if (name && !this.looseOwners.has(looseNameKey(name))) this.register(name, id);
  }

  private onlyOrSecret(owners: ReadonlySet<string>): string | undefined {
    if (owners.size === 1) return [...owners][0];
    return [...owners].find((id) => this.secretIds.has(id));
  }

  private resolveLoose(n: string): string | undefined {
    const owners = this.looseOwners.get(looseNameKey(n));
    return owners && this.onlyOrSecret(owners);
  }

  resolveByName = (n: string): string | undefined =>
    this.exact.get(n.trim().toLowerCase()) ?? this.resolveLoose(n);

  resolveByBasename = (n: string): string | undefined => {
    const owners = this.owners.get(n.trim().toLowerCase());
    return owners ? this.onlyOrSecret(owners) : this.resolveLoose(n);
  };
}

function addOwner(index: Map<string, Set<string>>, key: string, id: string): void {
  let owners = index.get(key);
  if (!owners) {
    owners = new Set();
    index.set(key, owners);
  }
  owners.add(id);
}

/** A note the projection may link to, shipped or not. */
export interface ProjectionNote {
  id: string;
  title: string;
  aliases?: readonly string[];
  visibility: EntityVisibility;
  /** True when the note never reaches players (non-player visibility or `atlas.publish: false`). */
  isSecret: boolean;
}

/** The secret id of an excluded note that shares its id with a parsed one; no note id has a space. */
export const excludedTwinId = (id: string) => `(excluded) ${id}`;

/**
 * The one way to build a projection context, used by the build and the
 * editor preview alike. `notes` are every parsed note; `excluded` are the
 * folder-excluded notes (`_dm/`, `_drafts/`, ...) known only by name, which
 * are always secret. Names register in that order, so an excluded note that
 * shares a name with a shipped one wins the exact match and its links redact.
 * A secret note answers to its id too: that is often its file's name, or the
 * name it had before (R-79). An excluded one with an empty title has no other.
 * An excluded note may have the id of a parsed one (deleted, then written
 * again): the names no other note has are secret, under `excludedTwinId`.
 */
export function createProjectionContext(
  notes: readonly ProjectionNote[],
  excluded: Iterable<ExcludedNoteName> = [],
): ProjectionContext {
  const secretIds = new Set<string>();
  const entityVisibility = new Map<string, EntityVisibility>();
  const names = new NameIndex(secretIds);
  const seen = new Set<string>();
  for (const n of notes) {
    seen.add(n.id);
    if (n.isSecret) secretIds.add(n.id);
    // Only notes that ship are valid relationship targets.
    else entityVisibility.set(n.id, n.visibility);
    names.register(n.title, n.id);
    for (const a of n.aliases ?? []) names.register(a, n.id);
  }
  // A title with a DM block in it answers to the words outside the block too.
  for (const n of notes) names.registerFree(stripDmFromShippingString(n.title) ?? "", n.id);
  const twins: ExcludedNoteName[] = [];
  for (const n of excluded) {
    if (seen.has(n.id)) {
      twins.push(n);
      continue;
    }
    secretIds.add(n.id);
    if (n.title) names.register(n.title, n.id);
    for (const a of n.aliases ?? []) names.register(a, n.id);
  }
  for (const id of secretIds) names.registerFree(id, id);
  for (const n of twins) {
    const id = excludedTwinId(n.id);
    secretIds.add(id);
    for (const name of [n.title, ...(n.aliases ?? []), n.id]) names.registerFree(name, id);
  }
  return {
    secretIds,
    resolveByName: names.resolveByName,
    resolveByBasename: names.resolveByBasename,
    entityVisibility,
  };
}

/** Is this DM-side entity kept out of player builds? The one rule, `noteIsSecret`. */
function entityIsSecret(e: Entity): boolean {
  const atlas = (e.frontmatter as { atlas?: unknown } | undefined)?.atlas;
  return noteIsSecret(e.visibility, atlas);
}

/**
 * Projection context for the editor preview, from the DM atlas: its entities
 * plus the folder-excluded notes the DM build lists in
 * `buildReport.excludedNotes`, so a link the build redacts redacts here too.
 */
export function buildProjectionContext(
  entitiesById: Map<string, Entity>,
  excludedNotes: readonly ExcludedNoteName[] = [],
): ProjectionContext {
  const notes = [...entitiesById.values()].map((e) => ({
    id: e.id,
    title: e.title,
    aliases: e.aliases,
    visibility: e.visibility,
    isSecret: entityIsSecret(e),
  }));
  return createProjectionContext(notes, excludedNotes);
}

/** What the projection removed, for the build's counters and warnings. */
export interface ProjectionReport {
  /** Links redacted because they pointed at a secret note: the original target and id. */
  redactedLinks: { target: string; resolvedId: string }[];
  /** Relationship filter outcome; undefined when the entity had none. */
  relationships?: RelationshipFilterResult;
  /** True when the entity carried a DM profile half that was dropped. */
  strippedDmProfile: boolean;
}

/**
 * Replace each wikilink in `text` whose target is a secret note with `…`, by
 * the span `findWikilinks` found it at, and list the links replaced. `where`
 * picks every link, or only those inside code (shown literally, never
 * tokenized, so the HTML must lose them before rendering).
 */
function redactSecretLinkSpans(
  text: string,
  ctx: ProjectionContext,
  where: "all" | "code",
): { text: string; links: ProjectionReport["redactedLinks"] } {
  const redacted: ProjectionReport["redactedLinks"] = [];
  let out = "";
  let from = 0;
  for (const { link, span, inCode } of findWikilinks(text, resolveContext(ctx))) {
    if (where === "code" && !inCode) continue;
    if (!isSecretId(ctx, link.resolvedId)) continue;
    redacted.push({ target: link.target, resolvedId: link.resolvedId });
    out += text.slice(from, span.start) + "…";
    from = span.end;
  }
  return { text: out + text.slice(from), links: redacted };
}

/** A name, label or other short text with "…" for each link to a secret note. */
export function redactSecretLinks(text: string, ctx: ProjectionContext) {
  return redactSecretLinkSpans(text, ctx, "all");
}

/**
 * A shown `%%` part (R-118) with "…" for the links that what comes after doesn't take out. In a note
 * from the vault: one that leads to no note here, since Sync never checked it, and GitHub can't tell
 * that it names a DM note of the vault (`isVaultName`: this computer can). In a part that ships locked: one to a secret note.
 */
export function redactPartLinks(
  text: string,
  ctx: ProjectionContext,
  is: { fromVault: boolean; locked: boolean; isVaultName?: (id: string) => boolean },
): string {
  let out = "";
  let from = 0;
  for (const { link, span } of findWikilinks(text, resolveContext(ctx))) {
    const { resolvedId: id, target } = link;
    const unknown = id === undefined ? !isAttachment(target) && !target.startsWith("#") : !!is.isVaultName?.(id);
    if (!(is.fromVault && unknown) && !(is.locked && isSecretId(ctx, id))) continue;
    out += text.slice(from, span.start) + "…";
    from = span.end;
  }
  return out + text.slice(from);
}

function isSecretId(ctx: ProjectionContext, id: string | undefined): id is string {
  return id !== undefined && ctx.secretIds.has(id);
}

/** Wikilink resolution for the player: a malformed link that could name a secret note does. */
function resolveContext(ctx: ProjectionContext) {
  return {
    resolveByName: ctx.resolveByName,
    resolveByBasename: ctx.resolveByBasename,
    isSecret: (id: string) => ctx.secretIds.has(id),
  };
}

export function projectEntityForPlayer(entity: Entity, ctx: ProjectionContext): Entity {
  return projectEntityWithReport(entity, ctx).entity;
}

/**
 * Project one entity for players. `entity.body` is the authored markdown
 * (DM blocks and secret markers may still be in it). Secret markers render as
 * sealed-box placeholders only for ids in `entity.secrets`, which the
 * build fills first with the secrets it could lock; every other marker is dropped.
 */
export function projectEntityWithReport(
  entity: Entity,
  ctx: ProjectionContext,
): { entity: Entity; report: ProjectionReport } {
  // 1. Body: DM blocks stripped. The shipped markdown also loses secret
  // markers; the HTML below turns known ones into placeholders instead.
  const noDm = stripDmBlocks(entity.body ?? "").text;
  let body = stripSecretMarkers(noDm);

  // 1b. Resolve ![[image.ext]] embeds AFTER DM stripping so embeds inside %% blocks are already gone.
  const bodyForHtml = resolveImageEmbeds(noDm);

  // 1c. Secret markers: replace {{secret:id}} with an inert placeholder span. The
  // client (EntityPanel effect) resolves the matching entity.secrets blob and
  // renders the sealed-box UI. Orphan markers (no matching secret blob) are dropped.
  const knownSecretIds = new Set((entity.secrets ?? []).map((s) => s.id));
  const bodyWithSecrets = replaceSecretMarkers(bodyForHtml, (rawId) => {
    const id = String(rawId).trim();
    if (!knownSecretIds.has(id)) return "";
    const esc = id.replace(/"/g, "&quot;");
    return `<span class="atlas-secret-block" data-secret-id="${esc}"></span>`;
  });

  // 2. Tokenise wikilinks (from embed-resolved text so <img> appears in rendered
  // HTML). A link to a secret note inside code is shown literally, never
  // tokenized, so it is redacted from the HTML's source first.
  const htmlSource = redactSecretLinkSpans(bodyWithSecrets, ctx, "code").text;
  const { tokenized, links } = tokenizeWikilinks(htmlSource, resolveContext(ctx));

  // 3. Redact links to secret targets: the display text is usually the
  // secret's name. The shipped markdown loses each such link, code included,
  // by the span the tokenizer found (whatever its spacing, case or alias);
  // the HTML's link is marked broken. The report lists the markdown's links:
  // it is the authored text, where a note embed (`![[Secret]]`) is a link too.
  const redacted = redactSecretLinkSpans(body, ctx, "all");
  body = redacted.text;
  const redactedLinks = redacted.links;
  const shippedLinks = links.filter((l) => !isSecretId(ctx, l.resolvedId));
  for (const l of links) {
    if (isSecretId(ctx, l.resolvedId)) {
      l.resolvedId = undefined;
      l.display = "…";
      l.target = "";
      l.broken = true;
    }
  }

  // 4. Render bodyHtml; broken links render as plain display text.
  const html = markdownToHtml(tokenized);
  const linked = renderLinkTokens(html, links, { hideBroken: true });
  const bodyHtml = ctx.sanitized?.get(linked) ?? sanitizeAtlasHtml(linked);
  ctx.sanitized?.set(linked, bodyHtml);

  // 5. Shipping-string scrubs + meta-tag scrub + alias dedup
  // (a link to a secret note is redacted and listed as in the body).
  function strip(s: string): string;
  function strip(s: string | undefined): string | undefined;
  function strip(s: string | undefined): string | undefined {
    if (typeof s !== "string") return s;
    const { text, links: found } = redactSecretLinks(stripDmFromShippingString(s) ?? "", ctx);
    redactedLinks.push(...found);
    return text;
  }
  const stripArr = (arr: string[]) => arr.map((x) => strip(x)).filter((x) => x.length > 0);
  const scrubTags = (arr: string[]) => arr.filter((t) => !META_TAGS.has(t.toLowerCase()));
  const dedupAliases = (arr: string[], t: string) => {
    const tl = t.toLowerCase();
    return arr.filter((a) => a.trim().toLowerCase() !== tl);
  };

  const title = strip(entity.title);

  // 6. Relationships filtered for player via the canonical shared implementation.
  // filterRelationshipsForPlayer enforces both r.visibility and target entity visibility.
  // Copies, so the caller's (DM-side) entity is never changed.
  let relationships = entity.relationships;
  let relReport: RelationshipFilterResult | undefined;
  if (relationships && relationships.length > 0) {
    relReport = filterRelationshipsForPlayer(relationships, {
      entityVisibility: ctx.entityVisibility,
    });
    const kept = relReport.kept.map((r) => {
      const out = { ...r, type: strip(r.type) || r.type };
      if (out.label) out.label = strip(out.label);
      if (out.description) out.description = strip(out.description);
      return out;
    });
    relationships = kept.length > 0 ? kept : undefined;
  }

  // 7. Scrub DM inline strings from profile.player fields; drop profile.dm.
  const compacted = compactProfile(entity.profile);
  if (compacted?.player) {
    const pp = compacted.player;
    if (pp.known_for) pp.known_for = strip(pp.known_for);
    if (pp.visible_traits) pp.visible_traits = stripArr(pp.visible_traits);
    if (pp.rumors) pp.rumors = stripArr(pp.rumors);
  }

  const projected: Entity = {
    ...entity,
    title,
    aliases: dedupAliases(stripArr(entity.aliases ?? []), title),
    tags: scrubTags(stripArr(entity.tags ?? [])),
    summary: strip(entity.summary),
    race: strip(entity.race),
    type: strip(entity.type) || "note",
    canon: strip(entity.canon) as Entity["canon"],
    credit: strip(entity.credit),
    body,
    bodyHtml,
    frontmatter: {},
    sourcePath: "",
    // Without the redacted ones: an empty entry each would count them for players.
    links: shippedLinks,
    profile: stripDmProfile(compacted),
    relationships,
    ...(entity.secrets
      ? { secrets: entity.secrets.map((x) => (x.teaser ? { ...x, teaser: strip(x.teaser) } : x)) }
      : {}),
  };
  if (entity.dateLabel !== undefined) projected.dateLabel = strip(entity.dateLabel);

  return {
    entity: projected,
    report: {
      redactedLinks,
      relationships: relReport,
      strippedDmProfile: !!entity.profile?.dm,
    },
  };
}
