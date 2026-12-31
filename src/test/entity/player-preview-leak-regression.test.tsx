/**
 * G1 — Mandatory leak-regression test: "honest player preview"
 *
 * Constructs an entity carrying every DM channel and asserts that what
 * players get of it, on the site and in the editor's preview, has none of them.
 *
 * Channels under test:
 *   1. %%dm%% body block       — "DM_BLOCK_SECRET"
 *   2. profile.dm field         — "DM_PROFILE_SECRET" (not rendered in DOM but verified in entity data)
 *   3. visibility:dm relationship label — "DM_RELATION_SECRET" (not rendered in DOM)
 *   4. [[DM-only entity]] link  — "Secret Villain" (DM entity title; redacted → '…')
 */
import { describe, it, expect } from "vitest";
import {
  projectEntityForPlayer,
  buildProjectionContext,
} from "@/atlas/content/projectEntityForPlayer";
import type { Entity } from "@/atlas/content/schema";
import type { EntityRelationship } from "@/atlas/profiles/profileTypes";

// A DM-only entity referenced via wikilink in the body (channel 4).
const dmEntity: Entity = {
  id: "secret-villain",
  title: "Secret Villain",
  type: "npc",
  visibility: "dm",
  aliases: [],
  tags: [],
  images: [],
  body: "",
  bodyHtml: "",
  frontmatter: {},
  sourcePath: "villain.md",
  links: [],
  backlinks: [],
};

// Entity under test — carries all 4 DM channels.
const leakTestEntity: Entity = {
  id: "test-npc",
  title: "Test NPC",
  type: "npc",
  visibility: "player",
  aliases: [],
  tags: [],
  images: [],
  // Channel 1: %%...%% dm block, Channel 4: [[Secret Villain]] wikilink to dm entity
  body: "Public content.\n\n%%\nDM_BLOCK_SECRET\n%%\n\nMeet [[Secret Villain]] — or so they say.",
  bodyHtml: "",
  frontmatter: {},
  sourcePath: "test-npc.md",
  links: [],
  backlinks: [],
  // Channel 2: profile.dm field
  profile: { dm: { secret: "DM_PROFILE_SECRET" } },
  // Channel 3: relationship with visibility "dm"
  relationships: [
    { entity: "secret-villain", type: "ally", label: "DM_RELATION_SECRET", visibility: "dm" },
  ] as EntityRelationship[],
};

// A player-visible entity, the target of the control relationship.
const publicAlly: Entity = {
  ...dmEntity,
  id: "public-ally",
  title: "Public Ally",
  visibility: "player",
};

const entitiesById = new Map([
  [leakTestEntity.id, leakTestEntity],
  [dmEntity.id, dmEntity],
  [publicAlly.id, publicAlly],
]);

// ── Unit layer ────────────────────────────────────────────────────────────────

describe("G1 — projectEntityForPlayer: all 4 DM channels stripped from entity data", () => {
  it("strips the %%dm%% body block (channel 1)", () => {
    const projected = projectEntityForPlayer(leakTestEntity, buildProjectionContext(entitiesById));
    expect(projected.body).not.toContain("DM_BLOCK_SECRET");
  });

  it("removes profile.dm field (channel 2)", () => {
    const projected = projectEntityForPlayer(leakTestEntity, buildProjectionContext(entitiesById));
    expect(projected.profile?.dm).toBeUndefined();
  });

  it("filters out visibility:dm relationship (channel 3)", () => {
    const projected = projectEntityForPlayer(leakTestEntity, buildProjectionContext(entitiesById));
    const labels = (projected.relationships ?? []).map((r) => r.label);
    expect(labels).not.toContain("DM_RELATION_SECRET");
  });

  it("redacts [[DM-only entity]] link — title absent from body and bodyHtml (channel 4)", () => {
    const projected = projectEntityForPlayer(leakTestEntity, buildProjectionContext(entitiesById));
    expect(projected.body).not.toContain("Secret Villain");
    expect(projected.bodyHtml).not.toContain("Secret Villain");
  });

  it("keeps only the ties players may know: not one the DM hid, not one to a DM-only note", () => {
    const ties = [
      { entity: "secret-villain", type: "ally", label: "HIDDEN_TIE", visibility: "dm" },
      { entity: "public-ally", type: "ally", label: "HIDDEN_TIE_TO_ALLY", visibility: "dm" },
      { entity: "secret-villain", type: "knows_about", label: "TIE_TO_DM", visibility: "player" },
      { entity: "public-ally", type: "ally", label: "SAFE_TIE", visibility: "player" },
    ] as EntityRelationship[];
    const projected = projectEntityForPlayer(
      { ...leakTestEntity, relationships: ties },
      buildProjectionContext(entitiesById),
    );
    expect((projected.relationships ?? []).map((r) => r.label)).toEqual(["SAFE_TIE"]);
  });
});

// ── K1 — Re-import merge leak-regression ─────────────────────────────────────
//
// Proves the merge + player pipeline cannot silently expose DM content:
//   A. DM-only entity re-synced from a vault copy with no visibility stays dm
//   B. Real %%...%% and :::dm::: blocks in merged prose are stripped by the player pipeline

import { mergeImportFrontmatter } from "@/atlas/import/mergeImportFrontmatter";
import { readNote } from "@/atlas/content/readNote";
import { stripDmBlocks } from "@/atlas/content/dmMarkup";

describe("K1 — re-import merge: never auto-exposes, strips real DM blocks", () => {
  it("DM-only entity re-synced from a visibility-less vault copy stays dm (channel A)", () => {
    const disk = readNote(
      "---\natlas:\n  id: villain\n  visibility: dm\n---\nsecret plans\n",
      "content/w/npcs/villain.md",
    );
    const vault = { data: { atlas: {} }, content: "updated public lore %%dm only note%%" };
    const r = mergeImportFrontmatter({ disk, vault, inferredType: "npc", baseType: "npc" });
    expect((r.data.atlas as Record<string, unknown>).visibility).toBe("dm");
    expect(r.exposureIncrease).toBe(false);
  });

  it("a real (non-sentinel) %%...%% and :::dm::: block in merged prose is stripped on the player path (channel B)", () => {
    const body = "Public.\n%%hidden plot twist%%\n:::dm\nGM only\n:::\nMore public.";
    const out = stripDmBlocks(body);
    expect(out.text).not.toContain("hidden plot twist");
    expect(out.text).not.toContain("GM only");
    expect(out.text).toContain("Public.");
    expect(out.text).toContain("More public.");
  });
});
