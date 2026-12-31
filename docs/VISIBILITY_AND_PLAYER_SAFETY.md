# Visibility and player safety

The atlas's central job is to ship a player-safe build that **never** leaks DM-only content. This doc covers the visibility states, the stripping mechanisms, the safety scanners, and what "player-safe" actually guarantees.

## The model

Every entity has a `visibility` value. The four valid states:

| Visibility | Meaning                                                                 | Ships to player build? | Search-indexed? | Mapped?        |
| ---------- | ----------------------------------------------------------------------- | ---------------------- | --------------- | -------------- |
| `player`   | Canon, revealed                                                         | ✓                      | ✓               | ✓ (placements) |
| `rumor`    | Public but uncertain — players know _of_ this, may not know what's true | ✓                      | ✓               | ✓              |
| `dm`       | DM-only, never published                                                | ✗                      | ✗               | ✗              |
| `hidden`   | Like `dm`, plus an indication the DM intends to never reveal            | ✗                      | ✗               | ✗              |

Invalid visibility values are coerced to `dm` (fail-safe). In strict player builds, invalid values fail the build with exit 3.

`world.yaml` regions, routes and sound-only areas follow the same fail-closed rule: a missing
`visibility` is `dm`, and so is a value that is present but invalid (a typo such as `secret` or
`Player`, empty, `false`); for regions and routes that typo also gets a build warning
([ADR-0001](adr/0001-missing-visibility-is-dm.md), addenda). Ride-on sound areas (`regionId`) take their region's visibility. The editor always writes
an explicit `visibility:` when it saves these items, and draws new ones as `dm`. One helper decides
it everywhere: `worldItemVisibility` in `src/atlas/content/visibility.ts`.

## Three mechanisms for hiding DM content

### 1. Whole-entity visibility (`atlas.visibility`)

Set in frontmatter:

```yaml
---
title: The Vampire Lord
atlas:
  visibility: dm
---
```

DM and hidden entities are excluded entirely from player builds. Their titles, summaries, bodies, images, and placements do not ship.

### 2. Inline DM blocks (`%% ... %%`)

Obsidian-comment syntax inside an otherwise player-visible entry:

```markdown
The lord-mayor seems honorable.

%% DM NOTE: He secretly funds the cult. %%
```

In player builds: the `%% ... %%` is stripped from the body and from every shipping string (summary, aliases, tags, labels, credits, type, region/route names, profile.player freeform fields). In schema v2 a world, campaign or calendar name and a scale unit may not hold one at all: the file is refused.

An HTML comment (`<!-- ... -->`) is stripped the same way: no reader shows it, so a DM may take it for hidden. So are `<? ... ?>`, `<!NAME ... >` and Markdown's own comments, `[//]: # (...)` and `[comment]: <> (...)`, over more lines too: the closing bracket or quote must be the last thing on its line. The build stops when a hidden part isn't closed (a Markdown comment: before the next blank line), when two hidden parts overlap, and when `<!--`, `<?` or `<!NAME` without its end is shown as an example, in code too.

If a `%%`, `<!--` or `<?` is opened but never closed, or a `%%` in code pairs with one outside it, the build fails with an error — an unclosed comment block can silently leak everything after it.

### 3. Field-level DM callouts (`:::dm ... :::`)

For DM content embedded in an otherwise player-visible entry, a callout-style block:

```markdown
The Sapphire Coast is famous for its pearl divers.

:::dm
The cult of the Drowned Eye controls the dive co-op. Most divers don't know.
:::
```

The editor has a one-click button to wrap a selection in `:::dm ... :::`. In player builds the entire block is stripped — same guarantee as `%% ... %%`, just with a more legible authoring syntax for users who don't know Obsidian's comment notation.

`::: dm`, `:::dm A title`, `> :::dm` and `::::dm` work too, and a callout inside the block doesn't end it. The closing line needs at least as many colons as the opening line. A block that never closes stops the build, and so does a closing line after it that closes nothing: the block may have ended too soon. In a summary, a label or another short text the publish scan stops both.

### Files and the build's own words

A sound file ships without its tags (title, artist, comment, cover), a picture without its metadata. An SVG map, or a sound file that can't be read, stops the build. A player `atlas.json` has no build report: warnings and counts are for the DM's build and the log.

### Cross-references

If a player-visible entry contains a wikilink to a DM-only entity:

```markdown
The mayor's chief advisor is [[Vampire Lord]].
```

…the display text `Vampire Lord` would itself leak the secret name. The build catches this:

- In standard player builds: the link is rendered as `…` (redacted) and the build warns.
- In **strict** player builds (`atlas:build:player`): v1 content fails the build with exit 8. Schema v2 content only warns, because the whole link, text included, is already `…` (decided 2026-12-23); Publish lists each one. A relationship, area or route that names something hidden still fails (5, 6, 7), and so does a hidden name found anywhere in the output (12), the title, aliases and file name of each note behind a removed link included.
- On v2, a link to a DM-only note that only the **vault** has still fails with exit 8 (R-81): this computer knows the name from `.local-atlas/vault-names.json`, but GitHub builds the site and doesn't. Sync takes such links out of the notes it writes. A synced note for players that Sync never checked fails the same way when it links to a note that isn't there. Both look at everything players get of the note: text, title, summary, tags, other names, credit, profile, ties and the teaser of a secret. Such a link in a name or label on a map fails too, on the computer with the list. Without the list, the build log says how many links it couldn't compare.
- Redaction goes by the link's target only. Author-written text in a link to a shipped note (its display alias or heading, e.g. an alias that names a secret) is not redacted; only the name scan (`check-no-secrets`) covers it, and only for whole names.

Similarly, player-visible **regions** and **routes** that reference DM-only entities fail strict builds (exits 6 and 7).

The player build ships what the per-campaign resolver ([ADR-0004](adr/0004-per-campaign-visibility-and-outputs.md)) decides for campaign `main`, read through the v1 adapter: notes, pins, regions, routes and sound areas, fog included. A region or sound-only area with any part of its area under fog, or a route with any part of its path under fog, doesn't ship (fog between lit corners or waypoints counts). A DM-only item and a shipped one that share a name (rule 8) fail every player build, strict or not, with exit 10, naming both; an orphan `notes:` entry fails any player build with exit 11, naming world and key. A sound area with no id, or an id another area on its map shares, fails a strict player build with exit 22, and every player build drops all areas that id names (an area plays only on its own verdict). All three stay out of the shipped build report.

A hidden region hides what is inside it or reaching into it (ADR-0004 rule 9). On a map that ships, a region hidden for its own sake (its visibility, or a linked note that doesn't ship) is a _hiding region_; one hidden only by fog or only by this rule is not. These don't ship, with reason `in-hidden-region`: a pin inside a hiding region or on its edge; a route with any point inside one, or any segment crossing into it, touching it or running along its edge; and a sound-only area or region that shares interior with one without wholly containing it. A child map whose frame does the same doesn't ship either (`frame-in-hidden-region`), and takes its whole subtree with it. The hiding regions and the fog of every map further up count too (R-124; `ground-in-hidden-region`, `ground-fogged`), for the frame and for a picture that goes past its map's edge; there the frame of every map between must wholly contain the region as well, and a picture never may. Pins, routes, regions and sound areas of a map that ships are tested on every map above too, by the same rules as on their own map and with the same two reasons. The editor and the Publish check name the map and the area. "Wholly contains" means strictly inside, sharing no boundary, so an area identical to the hiding region hides. Hidden wins over a shipped region covering the same point. A hiding region with fewer than 3 finite points, or with no area, can't be tested (in v1, neither can a region the world loader drops, a repeated id or one short of 3 points, unless it is marked `visibility: player`): it hides everything on its map that this rule tests, and fails every player build with exit 12, naming map and region. The map's picture is not changed by it: what is drawn there stays visible, and covering that takes fog. A note whose every pin this rule hides still ships if its own visibility says so; the build warns, naming the note and the region. These messages stay out of the shipped build report too. `npm run atlas:tree` lists each shipped map's hidden items and why.

## Profiles and relationships

Profiles split into `player` and `dm` halves:

```yaml
atlas:
  profile:
    player:
      known_for: Ferries travelers across the marsh.
    dm:
      secret: He carries a shrine-token under his tongue.
```

`profile.dm` is dropped entirely in player builds. `profile.player.known_for`, `visible_traits`, and `rumors` go through `%%`-stripping in player builds.

Relationships have their own `visibility`:

```yaml
atlas:
  relationships:
    - entity: thornhold
      type: trades_with
      visibility: player
    - entity: deeproot-cavern
      type: secretly_funds
      visibility: dm
```

DM and hidden relationships are stripped. A player relationship pointing at a DM-only entity is treated as a spoiler leak (strict build fails with exit 5).

## The safety scanners

Every publish runs `npm run atlas:publish`, which chains:

```text
player build (strict)         # each campaign's store in .atlas-campaigns/<id>/; exits 3-12 on safety failures
site build, per campaign      # vite build into dist-campaigns/<id>/ (excludes the editor via __INCLUDE_EDITOR__)
scans                         # the safety scanners + audit-assets, on every campaign's store and site
stamp                         # says which bytes passed; a site changed afterwards no longer matches
dist/                         # the site of "pagesCampaign" (atlas.config.json), for GitHub Pages
```

The scans are run by `publish-orchestrator.ts`: nine safety scanners plus `audit-assets`. Most check each campaign's store and its built site; `check-shape` reads only the store's `atlas.json`, `check-player-files` only the built site, `check-vault-content` checks `content/`. When one fails, there is no `dist/` to upload.

What each scanner catches:

- **`check-no-secrets`** (`npm run atlas:check-secrets`) — greps the output for verbatim DM entity titles, ids, and aliases. Catches whole-name leaks.
- **`check-derived-secrets`** (`npm run atlas:check-derived`) — greps the output for DM-only profile values (e.g. the literal string from `profile.dm.secret`). Catches a content-fragment leak even if the entity name doesn't appear.
- **`check-campaign-isolation`** (`npm run atlas:check-isolation`, v2 only, exits 23/24/25) — checks one campaign's output against its must-not-ship file by structure, text and assets, so a hidden id or name too short for a text search still fails. See "Campaign isolation (R-17b)" below.
- **`check-artifact-shape`** (`npm run atlas:check-shape`) — validates the structure of `atlas.json`: no entity has visibility `dm`/`hidden`, no placement points at a missing entity, etc.
- **`check-image-privacy`** (`npm run atlas:check-image-privacy`) — catches two image-specific leak vectors a text scan can't see: leftover EXIF/IPTC/XMP metadata on a shipped image, and a filename that itself contains a derived-secret name.
- **`check-fog-safety`** (`npm run atlas:check-fog`) — re-derives the fog boundary from the source `world.yaml` and asserts the player artifacts don't leak it: the original (un-redacted) layer PNG, unstripped fog geometry, a player pin inside the fogged area or a region or route with any part of its area or path inside it (exit 15), a shipped sound-only area with any part of its area inside it (exit 21), or a redacted PNG that's still opaque at a fogged pixel. Since R-18 it is driven by the source, not the output: v1 and v2 load through `loadAtlasModel`, a map fogged in source that ships without its fog marker fails with 26, and on v2 every file in the output is hashed against the fogged maps' originals (13) and a frame-fogged child map (ADR-0004 rule 4) or its subtree must not appear (15). Rule 4 is read from source but with the resolver's own geometry (`frameQuads`, `frameUnderFog`), so it is not an independent re-derivation: a bug there would hide in both. A map drawn over the fog of any map above it is 15 too (R-124), and so is a pin, region or route of such a map (a sound area is 21); that part is worked out apart from the resolver (`scripts/atlas/mapOverFog.ts`); only the canvas's transform (`src/atlas/geometry/mapPlace.ts`) is shared. A redacted layer with any colour at alpha 0 fails with 27 (stripping alpha would show the fogged image). In a publish run (`--publish`, set by the scan registry) a source that can't load is 17 even when the output has no fog map.
- **`check-player-secrets`** — verifies no secret plaintext, passphrase, character key, or unstripped `{{secret:}}` marker reached the player artifacts. It looks for each line of a secret's hidden text of 24 letters or more and for each player key, as the content folder has them (R-72), and for each key in `ATLAS_CHARACTER_KEYS`, which gives GitHub's build the keys (R-105); shorter lines and passwords are not searched for, because players' own text may well hold them. Runs only inside the orchestrator — there is no standalone `atlas:check-player-secrets` npm alias.
- **`check-player-files`** — fails when `dist/atlas/atlas.json` is missing from a built `dist/` or `dist/atlas/` holds any file outside the player allowlist (`scripts/atlas/playerFiles.ts`: the atlas JSON, a `revealed.json` that is exactly `{ "ids": [...] }` naming only notes of the `atlas.json` beside it, images anywhere under `atlas/` except `assets/audio/`, the hashed audio `atlas.json` references, and empty `.gitkeep` files; not the audio manifest, which only the editor reads, nor `.last-published.json`, a whole earlier atlas with since-hidden notes). Vite copies all of `public/atlas/` into `dist/`, so a DM file dropped there (a `world.yaml`, a note) would otherwise ship. The player build's prune plugin already removes such files; this scan fails closed if one gets through. Runs only inside the orchestrator.
- **`check-vault-content`** (`npm run atlas:check-vault-content`, exit 19) — while `atlas.config.json` has `"hosting": "public"`, fails when `content/` holds a note from the DM's vault (Sync's `atlas.source: vault` marker, the sync map, or a hash match against this machine's vault) or any symlink. It doesn't look at maps, images or `world.yaml`. Details: [IMPORT_EXPORT.md](IMPORT_EXPORT.md), "Hosting guard".

Separately, **`audit-assets`** (`npm run atlas:audit-assets`) isn't a safety scanner — it's a content-quality check: oversize images, orphaned files, and broken asset references.

If any scanner finds a problem, the publish chain fails before deploy.

**A missing artifact fails the scan (R-03).** Every run through the scan registry
(`scripts/atlas/scanRegistry.ts`) is a publish run: `atlas:scan` runs only inside `atlas:publish`
(so inside `npm run gate`) and the deploy workflow, and the editor's Publish check reads the same
list. Each scan names the artifacts it reads: the player `atlas.json` (`dist/atlas/atlas.json` or
`public/atlas/atlas.json`) for the artifact scans, plus `atlas.config.json` and `content/` for
`check-derived-secrets` and `check-image-privacy` (the secret names come from it) and
`atlas.config.json` for `check-fog-safety`; `content/` for `check-vault-content`; and
the store's `atlas.json` and `assets/` plus `content/` for `audit-assets`. When one is missing or
empty, the scan fails with exit 20 and names the path, without running: a publish never passes on
"0 files checked". Run by hand (`npm run atlas:check-secrets dist` and the like), a scan still
skips a dir that isn't built yet. Tests: `scanRegistry.test.ts`.

**Every campaign's dirs (R-15, ADR-0004).** The registry reads the campaign list from the loaded
model (`loadAtlasModel`, through the `atlas.config.json` the scan context names), so there is no
second list of dirs. v1 content is one campaign, `main`, on `dist` and `public/atlas` (14 tasks,
as above). v2 content gives each campaign its built site `dist-campaigns/<id>/` and its store
`.atlas-campaigns/<id>/atlas/`; every per-artifact scan (and `audit-assets`, a size budget per
store) runs once per campaign per layout, labelled with the dir (`check-fog-safety
dist-campaigns/a`) and requiring that campaign's player `atlas.json`, so a listed campaign with no
output fails the publish. With `pagesCampaign` in the config, as `atlas.config.json` has (R-67), `dist` is a
copy of that campaign's scanned site, checked to be the same bytes. Without it, as in the test world's
config, a run also scans `dist` and `public/atlas` (campaign `(legacy)`).
`check-vault-content` runs once. If the model can't load, the
orchestrator exits 1 and the editor's Publish check errors: the registry never runs on zero dirs.

**One store per campaign (R-17, ADR-0004).** On v2 content, `npm run atlas:build:player` builds
every campaign (`--campaign <id>` builds one) and writes each to its own store,
`<outputDir>/<id>/atlas/` (`.atlas-campaigns/` in both configs; `--out <dir>` moves the
root). The stores root is refused when it is at or under `public/` (compared on the real path of
its nearest existing folder, case-folded on macOS and Windows, so `PUBLIC` or a symlink doesn't get
round it), when it is or holds the repo root, overlaps `src/`, `scripts/` or the content folder, or
is a non-empty folder without the `.atlas-campaigns-root` marker the build writes there.
A store holds `atlas.json`, `search-index.json` and `assets/`: copies, never links, of exactly the
map images and audio its `atlas.json` names (maps under `assets/maps/<sha256-16><ext>`, byte for
byte, so they stay lossless; audio under `assets/audio/<hash>.ogg`). No asset dir is shared. Each
store is built whole in a temp folder beside it and renamed over the old one, so nothing of the
last build survives (a campaign's folder that isn't a store is refused); a build of every campaign
also removes every other store-shaped folder (`<id>/atlas/atlas.json`) and leftover `.tmp-`/`.old-`
folder in the root, and warns about, but leaves, anything else. Stores are written only after every campaign has built and passed the check
below; if any fails, no store is written. (The swaps are one rename per campaign, not one atomic
step across campaigns.) Each
`atlas.json` names only its own campaign (`campaign: {id, name}`); the DM build carries every
campaign file instead. v1 output is unchanged.

What the resolver hides for a campaign (maps that are `dm` or `unknown`, their frames, subtree and
images; pins, routes and sound areas inside a hidden region) is absent from that store. The
resolver's must-not-ship set goes to `.atlas-campaigns/<id>/must-not-ship.json`, beside the store
and never inside it: `{campaign, ids, names, paths, pinLocations, otherCampaigns}`.
`check-derived-secrets` reads it (`--must-not-ship <file>`; the registry passes it for every v2
campaign dir and requires the file, and an unreadable file fails closed) and fails with 12 on any
of its ids or names as a whole word, or any of its paths (compared with `normalizePath` on both
sides). `check-fog-safety` reads a v2 campaign's fog from the campaign file. The build bakes it (R-18): each layer of a map fogged in the campaign is redacted into `assets/maps/<sha256-16>.fog.png` and the fog stripped to its marker. Redaction premultiplies: colour is scaled by the fog mask, so fog is RGB 0 and the feather carries only scaled colour (v1 uses the same `redactLayer`). A picture longer than 1024 px also ships a small copy for where its map shows small (`layer.small`, R-91; its size is `smallMapSide` in `imageEncoding.ts`), made from the redacted picture and redacted again at its own size, then kept to few colours with every pixel that shows nothing zeroed again (R-108); the scan's 13, 16, 17 and 27 read it like the whole picture. A layer it can't bake (external, tiled, rotated, unreadable), or a copy of a fogged map's original in the store (the same bytes, or the same decoded pixels at the same size), fails the build, writing nothing. Limit: an open map in the same campaign using a lossy re-encode, crop or resize of a fogged map's image is not caught by the build or by the scan's 13, which matches bytes only; don't reuse a fogged map's image for another map. A child map that lies on the fog of any map above it ships nothing to that campaign, with its subtree. `audit-assets`
requires `assets/` only when the store's `atlas.json` names a file there. The registry finds the
stores under the config's `outputDir`, where the build writes them.

The same match runs inside the build: every v2 player build, strict or not, checks each
campaign's `atlas.json` and `search-index.json` in memory against its must-not-ship set before
anything is written, and fails with exit 12, writing nothing, on a hit, wherever the name sits
(body text, a heading, `summary`, `tags`). The set it checks, here and in
`check-derived-secrets`, adds every other campaign's name (when specific enough to report); a
name holding `"` or `\` is also matched in its JSON-escaped form. Other campaigns' ids are too
common as words ("main"), so they are checked by structure instead (`foreignCampaignRefs`): the
store's top-level `campaign.id` must be its own, and no `campaign`, `campaigns`, `campaignId` or
`campaignIds` value, nor any key of a map under a key naming visibility or campaigns, may be
another campaign's id. R-17b's isolation scan goes further.

**Campaign isolation (R-17b).** `check-campaign-isolation`
(`scripts/check-campaign-isolation.ts`, `npm run atlas:check-isolation <dir> --must-not-ship <file>
[--config <file>] [--layout store|built-site]`) checks one v2 campaign's output, the store
`.atlas-campaigns/<id>/atlas` or the built site `dist-campaigns/<id>`, against that campaign's
must-not-ship file. It doesn't trust that file: it resolves the campaign again from the content
(`resolveCampaign` on the loaded model), fails with 23 on any difference between the two (ids,
names, paths, pin locations, other campaigns; a stale or hand-edited file can't vouch for the
output, so rebuild), and scans for the union of both. The registry runs it on both dirs of every v2 campaign; v1 content has no
must-not-ship file, so it doesn't run there (the one scan the registry test lets have no v1 task).
It prints every finding and exits with the first kind it found, in this order:

- **23, structure.** Reads `atlas.json` and `search-index.json` as data, so short ids count
  (every string compared in one Unicode form, NFC, and any letter case):
  `campaign` must be exactly this campaign's `{id, name}` (no top-level `campaigns`); no
  campaign field names another campaign; no value under an id key (`id`, `map`, `world`,
  `parent`, `backlinks`, `…Id`, `…Ids`, both halves of a `note@map` id) is a hidden id, and
  no value under a name key (`name`, `title`, `label`, `aliases`, `target`, `display`, `alt`,
  `caption`, `excerpt`, `summary`, `description`, `teaser`, `heading`, `text`, `bodyText`,
  `tags`) is exactly a hidden name, whatever its length; no string anywhere (a rendered body's
  wikilink included) carries a hidden id as a `data-entity-id` value or a `#/entity/<id>` link; no path value, %-decoded, is a hidden path or has a
  hidden path's file name. Every reference must resolve: an entity's `world` and a map's
  `worldId` name a shipped world; a world's `defaultMapId`, a map's `parent`, an ocean entry's
  `map` and a placement's `mapId` name a shipped map. Every map has a `worldId`, every
  placement's `entityId` is a shipped entity, and every search-index id is an atlas entity. No
  placement of a note sits where that note's dropped pin sat (the must-not-ship `pinLocations`,
  each `{map, index, note, x, y}`: same note, same map, x and y within 1e-6; the build copies pin
  coordinates as written, so the dropped pin shipping is an exact match). Another note's
  placement at the same spot carries nothing of the dropped pin and passes.
- **24, text.** Every text file (the bundle and `index.html` too, on a built site) is searched
  for the must-not-ship names and ids as whole words, and for hidden paths and their file names
  (when long enough to report, as in `check-derived-secrets`), in four forms: as written, with
  JSON escapes, HTML entities and %-encoding decoded and invisible characters (`&shy;`,
  zero-width spaces) removed, the same with inline tags removed (`Hook<em>haven</em>`), and, for
  JSON, every string and key decoded the same way; every form is compared in NFC, so a decomposed
  `Séverine` matches the composed one (`check-derived-secrets` does the same). Source maps
  (`.map`) count as text. Not decoded: base64 `data:` text and look-alike letters (homoglyphs,
  a Cyrillic `а` for a Latin `a`); the structural checks and the build's own filtering are the
  defence there. A file it can't read counts as a hit.
- **25, assets.** Every file in the store is `atlas.json`, `search-index.json` or a file
  `atlas.json` references, and each reference exists as a regular file (no links). A built site's
  `atlas/` holds exactly the store's files.
- **20**: the dir, its `atlas.json` or `search-index.json`, the must-not-ship file, or (for a
  built site) the store's `atlas.json` is missing. **1**: bad arguments, v1 content, an
  unreadable must-not-ship file, or a campaign the content doesn't list.

Other campaigns' ids aren't searched as text (`main` and `a` are everywhere in a bundle); the
structural checks cover them. The scan has eight planted-fault variants in
`scripts/atlas/publish-integrity-smoke.ts`.

A note body that links a hidden item (a hidden map or world, or any must-not-ship id or name, as
in `[[Hookhaven]]`) has that link redacted to `…`, as a link to a hidden note is, and the link
counts as a cross-reference leak, which v2 builds warn about.

A v2 note's pictures (`images:` and `![[name.png]]`) come from its world's `_atlas/images/` folder
and are copied into the campaign's store as `assets/images/<hash>.<ext>` (R-61,
`scripts/atlas/build/noteImages.ts`), only for notes that ship to that campaign. The build fails
closed (exit 1) on a picture that is missing, outside that folder (a link out counts), not really a
PNG, JPEG or WebP, or the image of a map the campaign hides or fogs, by its bytes or its pixels.

A v2 note may link only to the web or to atlas notes: the player build fails closed (exit 1) on any URL the body yields (each `src`,
`srcset` candidate, `href`, `poster` and the like of the rendered body, `url(...)`, and every
reference definition) that isn't `http(s):`, `data:`, `blob:`, `mailto:` or a `#fragment`.
Wikilinks and `![[embeds]]` are resolved by the build, not read as URLs. Tests:
`src/test/build/campaign-stores.test.ts` (sentinels listed in `content-next/README.md`).

## Folder-level exclusion

Folders listed under `exclude` in `atlas.config.json` (default: `_drafts`, `_dm`, `archive`, `deprecated`) are excluded entirely:

- Files in those folders never enter the build pipeline.
- Their titles, ids, and aliases are loaded into the cross-reference index _only_ to catch wikilinks from public entries — but they ship nothing.

The name scans (`check-derived-secrets`, `check-image-privacy`) count those titles, ids and aliases as secret. One exception, decided per v2 campaign: a name of a note in `<world>/archive/` is let through where a note that ships to that campaign has the same title or id, so a deleted note can be written again. Its other names, and everything in `_dm`, `_drafts` and `deprecated`, stay secret. Test: `src/test/build/archived-note-twin.test.ts`.

This means `_dm/Secret-Prep.md` and `_drafts/Wip.md` are safe to keep alongside published content.

## Rumor semantics

`rumor` is "public-but-uncertain." Concretely:

- Rumor entities **do** ship to player builds.
- Rumor entities **are** search-indexed.
- Rumor placements **do** render as pins on the map.
- The viewer renders a `Rumored — uncertain` badge so players can see the canon status.
- A `rumor`-visibility _relationship_ on a player entity ships in player builds (it's public info, even if uncertain).

If you want player-visible-but-treat-as-fact, use `visibility: player`. If you want a piece of canon that players have heard of but the DM hasn't confirmed in-fiction, use `visibility: rumor`. If you want DM-only, use `visibility: dm` or `hidden`.

## What player-safe **does** guarantee

- DM-visibility entities and their content do not ship.
- DM-visibility profile/relationship data does not ship.
- `%%` blocks and `:::dm` callouts do not ship in any shipping string.
- Wikilinks from public entries to DM entities are redacted; strict v1 builds fail, v2 builds warn.
- Player-visible regions/routes referencing DM entities fail strict builds.
- Map names, region names, route names, and labels are `%%`-stripped.
- Stripped DM warnings in player builds have secret names scrubbed.

## What player-safe **does not** guarantee

- **Inferable secrets.** A player can infer that a place is significant if it has a player-visible pin labeled "Vampire's Tomb" — the safety gate does not detect emotional spoilers, only data leaks.
- **External assets.** External URLs (`https://...`) are not scanned. Don't link to a private CDN that publishes DM-only images.
- **Service-worker cache.** A returning player's PWA may serve a cached `atlas.json` from before a visibility flip. Vite's content-hashed asset URLs handle this for code, but to fully unreveal an entity that previously shipped as `player`, publish a new build _and_ expect cached clients to need a refresh. See [the caching note in WORKFLOWS.md](WORKFLOWS.md#cache-invalidation).
- **The `git history`.** If you commit `visibility: player` and then change it to `dm`, the old version is still in `git log`. The published site is regenerated, but your repo's history retains it. Use `git filter-repo` if a true scrub matters.

## Recovering from a leak

If a build deploys and you discover a leak after the fact:

1. Fix the canon: change visibility, wrap content in `%%` or `:::dm`, or move the file under `_dm/`.
2. `npm run atlas:publish` to confirm the build is now green.
3. Commit and push. The workflow at `.github/workflows/publish-atlas.yml` publishes the site about ten minutes later.
4. For a true cache bust, increment the PWA version in `vite.config.ts` (the build hash usually does this automatically).

See [WORKFLOWS.md](WORKFLOWS.md) for the full rollback flow.

## Tests pinning these guarantees

The Vitest suite under `src/test/` exercises every guarantee above. The headline tests:

- `safety-fortress.test.ts` — end-to-end spoiler-leak gates. Hidden villains, hidden routes, hidden relationships, hidden DM notes; player build must not contain any of them.
- `atlas-region-route-strict.test.ts` — strict player builds fail on region/route leaks (exits 6 and 7).
- `atlas-build.test.ts` — visibility-based entity filtering, `%%` stripping, multi-map placements.
- `safety-fortress.test.ts` ("strict player build fails with exit 8 on cross-reference leak") — wikilink display-text redaction (exit 8).
- `safety-fortress.test.ts` ("unbalanced %% delimiter fails the build with exit 1") — unclosed `%%` fails the build.
- `sync-safety.test.ts` — what Sync from Obsidian leaves out, and that a `10_DmNotesAndSecrets` note never reaches the player build.

Run them with `npm run test:ci`. A green suite is the precondition for `git push`.
