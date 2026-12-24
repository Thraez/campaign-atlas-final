# Import and export

How content gets in (existing Obsidian vault → this tool) and out (snapshots, handouts, backups).

## Import: bringing in an Obsidian vault

The atlas's content layer (`content/`) **is already an Obsidian-compatible vault**. You can:

- Open `content/<world>/` directly in Obsidian.
- Use the Obsidian graph, search, and wikilink completion.
- Edit frontmatter in Obsidian; the build picks up changes on the next `npm run atlas:build`.

This is the lowest-friction path. If you have an existing vault you want to fold in, just copy its folder under `content/<your-world>/` and add an `_atlas/world.yaml`.

### Hosting guard (R-01, 2026-11-07)

The GitHub repo is public, so real vault content waits until hosting is private (plan ticket H-04:
Cloudflare Access, repo private). `atlas.config.json` carries `"hosting": "public"` (or
`"private"`; missing or any other value reads as `"public"`). While it is public:

- a real Sync from Obsidian is refused, in the editor and in `npm run atlas:sync -- --write`. The
  save endpoint refuses writes marked `origin: "sync"` and the vault image copy with 403
  `HostingPublic`; in the editor, pressing Commit in Staging shows that reason in a toast. A dry run
  (`--dry-run`, or opening Staging) still works;
- the save endpoint also refuses, whatever `origin` says, any note whose content carries Sync's
  marker (below) or whose entity id `.local-atlas/sync-map.json` names. The server doesn't trust the
  client to say where a write came from;
- `check-vault-content` (one of the publish scans, so `npm run gate` runs it) fails if `content/`
  holds a `.md` file that carries the marker, that the sync map names by entity id or by the hash of
  what Sync wrote, or whose text matches a note in this machine's vault (the path saved in
  `.local-atlas/editor-settings.json`; the same whole text or the same body, line endings
  normalized, never titles). It also fails on any symlink under `content/`. The marker travels with
  the file, so that signal works from any checkout (a fresh clone, the PC, CI); the sync map and the
  vault comparison are machine-local and skipped where they don't exist (the output says when the
  vault comparison is skipped).

**Not covered: maps, images and `world.yaml`.** Neither the save guard nor the scan looks at map
uploads, images or `world.yaml`. Until H-04 makes the repo private, keeping real maps out is up to
the DM: the H-04 block is the only guard for map uploads.

**On schema v2 content** `npm run atlas:sync` runs by the rules of the new editor's Sync panel (R-73,
`scripts/atlas/syncV2Cli.ts`). `--world <id>` is always needed. `--dry-run` lists every note with its file, type and who would see it.
`--write` needs no DM build, writes only what the panel ticks by itself, and can be undone from the
panel ("Undo it"). A note edited on both sides stops the run (`--skip-held` leaves it out); one that
would show players something new always does.

**What a v2 note remembers (R-73).** Sync also writes `atlas.vault` in each v2 note: the vault path, a
hash of the vault text and of its pictures, the type the vault gives it, who the vault says may see it, and a check that shows whether
the atlas file was edited since (`src/atlas/import/vaultRecord.ts`). It travels with the repository, so
another computer sees what changed, moved or is gone without this one's `sync-map.json`. The note's
record wins over an older entry in the map. A picture redrawn under the same name counts as a change of
the note. Players never get any of this: their build drops all frontmatter.

**Names of DM-only vault notes (R-81).** GitHub builds the site without this computer's
`.local-atlas/vault-names.json`, so Sync itself takes such a name out of what it writes
(`scripts/atlas/takeOutNames.ts`): in a note for players, a link to a vault note that is DM only and not in
the atlas becomes "…", its own words included. Links in DM blocks, secrets and notes that are DM only stay,
and the vault is never changed. `atlas.vault.linksOut` counts them, and the hash of the vault text is of the
text without them. A copy players see that has no count stops a strict build when it links to a note that
isn't there, in its text, title or settings: Sync lists such a note again, and still follows it when it was
renamed. A note for players whose **title** links to a note they don't get is held until the title is changed,
because its id and file name come from the title. When a link would come back but its note is nowhere in the
vault, the note is held, since the vault may be half downloaded.

**The vault marker.** Every note Sync writes into `content/`, created or updated, gets
`atlas.source: vault` in its frontmatter (`src/atlas/import/vaultSourceMarker.ts`). Files dropped
into the Import wizard (no vault path) don't. Sync's own diffing doesn't see it: whether a note is
unchanged is judged on the vault note's hash, and the sync map's `syncedFileHash` is taken from the
bytes written, marker included, so an unchanged note stays unchanged. The build ignores the key and
the player projection drops all frontmatter, so it never reaches players.

**One world per sync (R-14).** A sync writes into one world: the editor's Sync panel uses the
world of the open map and says which; `npm run atlas:sync` needs `--world <id>` when the DM build has
more than one world. It only matches notes against that world's entities and only writes under
`content/<world>/`. Note ids are global across worlds (the build refuses a duplicate), so a
vault note whose id another world already holds is held for review and never written as a second
copy. `.local-atlas/sync-map.json` keeps one map per world (`{"version": 2, "worlds": {...}}`),
and each save merges its world into the file under a lock (`/__atlas/local-write` refuses
`sync-map.json`). An older flat map is assigned wholesale to the DM build's world when
`.local-atlas/atlas.json` has exactly one; with several, Sync refuses it: delete the map, or sync
once on a one-world build. Its entries can't be split between worlds. The save guard and the scan read every world's entries; while hosting is public, a map they
can't read (an unknown version, a malformed `worlds`, an entry without a string `id`) refuses every
note save.

**In the new editor (R-65).** `/atlas/edit-next` has its own Sync and Paste notes, on the v2 content
root, with the same engine and the same guard: both `atlas.config.json` and `atlas.next.config.json`
must say `private`. A dry run ("Check") always works. Each run can be undone; its record, with the
notes' text, is in `.local-atlas/editor-imports/`.

**A stale sync map.** A machine whose old `.local-atlas/sync-map.json` lists sample notes fails the
scan (and can't save those notes while public). The scan's message says to delete the map.

Copying vault notes by hand or dropping them into the Import wizard isn't Sync: only the vault
comparison above can catch it, and only on a machine that knows the vault's path. H-04 flips the value
to `"private"`; `publish-atlas.yml` then refuses to publish unless the GitHub repo is private.

### Frontmatter the build actually reads

The parser supports two forms for the same data: a **flat top-level form** (what most Obsidian vaults already use) and a **namespaced `atlas.*` form** (what the visual editor writes). Use whichever you prefer in any given file — the build accepts both. The namespaced form wins when both are present.

| Flat key (Obsidian-natural)   | Namespaced equivalent | What the build does with it                    |
| ----------------------------- | --------------------- | ---------------------------------------------- |
| `tags: [npc, scholar]`        | `atlas.tags`          | Search index, tag pages, filters               |
| `aliases: ["Kell", "Kellan"]` | `atlas.aliases`       | Wikilink resolution (`[[Kell]]` → entity)      |
| `type: region`                | `atlas.type`          | Pin icon / preset (npc, region, settlement, …) |
| `summary: "..."`              | `atlas.summary`       | Shown in entity card and search results        |
| `race: "high elf"`            | `atlas.race`          | Rendered next to type on NPC cards             |

Fields **only** read under `atlas.*` (no flat-form fallback): `visibility`, `publish`, `id`, `canon`, `date`, `dateValue`, `world`, `images`, `placements`, `profile`, `relationships`. These are atlas-mode concepts; the visual editor manages them and they're rare to hand-author.

**Everything else in your frontmatter is ignored by the build** — including common Obsidian fields like `role`, `status`, `campaign`, `occupation`, `faction`, `voice`, `appearance`, `mannerism`, `catchphrase`, `connections`. They stay in your file as DM-only documentation; the build never reads, ships, or strips them. If you want richer structured DM data the app understands, write `atlas.profile.dm` and `atlas.relationships[]` in the note's frontmatter in the vault.

### What players actually see

Two sanitizations run on the player build so frontmatter that's useful for DM organization doesn't read as jargon in the player atlas:

- **`type` is translated for display.** The raw value (e.g. `npc`) stays in the data — it's still the URL slug for `/atlas/type/...` and the filter key — but the entity card, search results, browse chips, and timeline badge render it as a player-friendly label. `npc` and `person` become "Person"; `note` is hidden entirely; everything else is shown capitalized (`region` → "Region", `deity` → "Deity"). For NPCs, the kicker becomes `Person · {race}` if `race` is set.
- **Meta tags are stripped in player builds.** Tags that name an entity category (`npc`, `region`, `settlement`, `faction`, `stub`, `draft`, `wip`, `todo`, etc. — the full list is `META_TAGS` in `scripts/build-atlas.ts`) are dropped from `entity.tags` in player builds only. DM builds keep them so you can filter the editor by `#npc`. Real descriptive tags (`scholar`, `tidemarrow`, `chase-target`) ship through unchanged.
- **Aliases that duplicate the title are dropped** in both modes — the vault convention of listing the title inside `aliases:` is fine on disk, but rendering "aka {title}" alongside the title itself looks like a bug.

If you want a category-name tag to ship to players (say you really do want a `#faction` tag in the player atlas), it can be reintroduced under a non-meta synonym in the source — or the `META_TAGS` set can be edited.

### When to use the import wizard

The wizard at `/atlas/edit` → **Import** tab is for:

- Auditing a folder before committing: what classifies as "placeable" vs "wiki-only"?
- Detecting conflicts (duplicate titles, frontmatter shape errors) before they hit the build.
- Producing a single import-batch record you can later roll back.

### How files classify

The wizard categorizes each `.md` file:

| Class                | Rule                                            | Build behavior                                                  |
| -------------------- | ----------------------------------------------- | --------------------------------------------------------------- |
| **Ignored**          | Under an excluded folder, or `publish: false`   | Skipped entirely. Identity walked for cross-ref leak detection. |
| **Wiki-only**        | No `atlas.placements` or legacy `atlas.x/y`     | Ships as a wiki entry but no map pin.                           |
| **Placeable**        | Has placements or legacy coords                 | Ships with one or more pins.                                    |
| **Player-published** | `visibility: player` or `rumor`, plus the above | Visible to players in the final build.                          |

### Vault folder names

`src/atlas/import/inferType.ts` infers note types from vault folder names: `03_Entities/NPCs` -> npc,
`03_Entities/Gods` -> deity, `02_Regions/Places` -> location. A v2 sync also reads a numbered folder
(`04_Factions` -> faction, `02_Regions` -> region) when no closer folder says a type. Those names must not change without updating the
importer. Its ignore list (`IGNORED_FOLDERS`) matches whole folder names, lowercase: `templates`, `archive`,
`00_templates`, `98_templates`, `99_templates`, `z_archive`, `90_inbox`, `z_codex_proposals`, the DM-only
`00_sessionnotes`, `10_dmnotesandsecrets` and `11_dmtoolbox`, and others. Sync never reads those, even with no
folders ticked. Saved sync
settings and `sync-map.json` also key on vault folder names and note paths.

The same file holds the visibility rule for new notes (`PLAYER_VAULT_FOLDERS`): an untagged note from
`01_Lore` or `02_Regions` arrives as `player`, from anywhere else as `dm`. A note's own tag wins. An
update keeps the atlas's visibility unless the DM approves a secrecy increase in Staging. Staging
shows exactly the visibility the commit writes.

### Duplicate-title detection

The build already fails on duplicate slugs (same `atlas.id` or same slugified title). The wizard surfaces these **before** commit:

- If two files would produce the same id, the wizard offers **merge** (one canonical file, append body), **rename** (suffix one), or **skip** (drop one).
- The build's own duplicate-slug check is the final guard — the wizard helps you avoid hitting it.

### Import-batch tracking and undo (planned)

The import wizard today produces YAML patches for manual paste; it does **not** write to disk on its own. Once the wizard gains a write-direct affordance (via the existing `/__atlas/save` dev plugin), every commit will also write a JSON record to `atlas/import-batches/<ISO-timestamp>.json`:

```json
{
  "timestamp": "2026-05-14T15:00:00Z",
  "files": [
    { "path": "content/world/settlements/Foo.md", "action": "created", "hash": "..." },
    {
      "path": "content/world/_atlas/world.yaml",
      "action": "modified",
      "hashBefore": "...",
      "hashAfter": "..."
    }
  ],
  "summary": "Imported 12 entities, 4 placements, 0 new maps."
}
```

The batch list will offer **remove this batch**:

- For `created` files: delete them (only if their current hash matches the recorded `hash` — otherwise warn).
- For `modified` files: restore the original (only if the current hash matches `hashAfter` — otherwise warn).

A conflict warning means a file has been edited since the import. The wizard will refuse to silently overwrite. Resolve manually, then retry.

For the current patch-paste workflow, the audit trail lives in git: every paste produces a commit, and `git log` is the batch history. Status: **planned**, not yet shipped — track it in `superpowers:writing-plans` style follow-up work.

## YAML previews

The editor has no patch export: **Save** writes entity frontmatter and `world.yaml` directly
through the local save endpoint (`npm run dev`). The Regions, Routes and Fog tabs each have a
read-only **advanced YAML preview** of the `world.yaml` block they would write. If you copy a block
by hand, paste only the YAML into `world.yaml`, never markdown code fences; the build rejects a
fenced `world.yaml`.

## Export: handouts

The viewer's per-entity print button (`src/atlas/printHandout.ts`) produces a printable HTML page for one entity, suitable for printing or saving as PDF. For a session, hand out one entity at a time:

1. Player viewer → click the entity → **Print handout**.
2. Browser's print dialog → save as PDF.

### Multi-entity bundles

For session prep ("hand out these 5 NPCs"), repeat the single-entity print flow per entity. A multi-entity bundle is not built.

## Export: full backup

```bash
npm run atlas:backup
```

This produces `backups/<timestamp>.zip` containing:

- `content/` — the entire canon vault.
- `public/atlas/assets/` — all images and assets referenced by the build.
- `atlas.config.json` — the build config.
- `examples/seed-world/` — the seed world (so a restore is self-sufficient).

It does **not** include:

- `node_modules/`, `dist/`, `public/atlas/atlas.json` — regenerable from canon.
- `.local-atlas/` — local DM build, also regenerable.
- `.git/` — use `git bundle` or push to a remote for git history.

To restore from a backup:

1. Unzip into an empty project directory.
2. `git init` (if you want history; otherwise skip).
3. `npm install`.
4. `npm run atlas:build`.

The backup is a **snapshot**, not a sync. For ongoing version control, use git.

## Export: clean Obsidian vault

Because `content/` is already Obsidian-compatible, no explicit export is needed:

- Copy `content/<world>/` to your Obsidian vault directory.
- Optional: delete `_atlas/` if you don't want world-config noise.
- Optional: delete `atlas:` frontmatter keys with a vim macro or Obsidian plugin if you want a "plain prose" version.

The build pipeline does **not** rewrite your markdown. If you author `# H1` headings, they remain `# H1`. If you use list-style choices the build's markdown renderer normalizes, the rendered output may differ — but the source is unchanged.

## Reverse: from atlas.json back to canon

There is no `atlas.json → markdown` reverse builder. The build is one-way:

```text
markdown + world.yaml ──► atlas.json
```

If you've lost the source and only have a deployed `atlas.json`, the practical recovery is:

1. Pull `public/atlas/atlas.json` from the GitHub Pages deploy or repo.
2. Use it as a reference for what entities and placements existed.
3. Rebuild canon by hand. There is no shortcut.

This is intentional — `atlas.json` is a derived artifact, and we don't want a workflow where it's treated as canon. The roundtrip test in `src/test/` confirms `markdown → atlas.json → markdown → atlas.json` produces a stable output, but the round trip is build-side only; the second stage is a snapshot comparison, not a regenerated source.

## Asset audit

```bash
npm run atlas:audit-assets
```

Reports:

- Images over 1 MB; over 4 MB stops the publish. A map's own picture gets a warning over 4 MB and stops the publish over 25 MB, which is what the private host takes per file.
- Unreferenced assets in `public/atlas/assets/` (potential orphans).
- Per-map asset size totals.

Chained into `atlas:publish` via `atlas:scan` (`publish-orchestrator.ts` runs it as its `audit-assets` step), so every publish reports these numbers. Run `npm run atlas:audit-assets` directly for a quick standalone check between publishes.
