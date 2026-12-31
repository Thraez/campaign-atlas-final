# Import and export

How content gets in (existing Obsidian vault → this tool) and out (snapshots, handouts, backups).

## Import: bringing in an Obsidian vault

The atlas's content layer (`content/`) **is already an Obsidian-compatible vault**. You can:

- Open `content/<world>/` directly in Obsidian.
- Use the Obsidian graph, search, and wikilink completion.
- Edit frontmatter in Obsidian; the build picks up changes on the next `npm run atlas:build`.

This is the lowest-friction path. If you have an existing vault you want to fold in, just copy its folder under `content/<your-world>/` and add an `_atlas/world.yaml`.

**Line breaks.** Obsidian shows a single line break inside a paragraph; the atlas joins the lines. For a
break players should see (a poem, a letter), end the line with two spaces or a backslash, or write `<br>`.
A blank line starts a new paragraph in both. Sync changes nothing in the text for this.

### Hosting guard (R-01, 2026-11-07)

The GitHub repo is public, so real vault content waits until hosting is private (plan ticket H-04:
Cloudflare Access, repo private). `atlas.config.json` carries `"hosting": "public"` (or
`"private"`; missing or any other value reads as `"public"`). While it is public:

- a real Sync from Obsidian is refused, in the editor and in `npm run atlas:sync -- --write`, notes
  and pictures both (`HostingPublic`); in the editor the Sync button stays off and says why. A dry run (`--dry-run`, or
  **Check** in the Sync panel) still works;
- on schema v1 content the write itself also refuses, whatever `origin` says, any note whose content carries Sync's
  marker (below) or whose entity id `.local-atlas/sync-map.json` names. It doesn't trust the
  caller to say where a write came from;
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
It reads by the world's saved folder choices; without any, everything is DM only and it says so.
`--write` needs no DM build, leaves notes that are gone from the vault alone, stops on one the vault now hides, writes only
what else the panel ticks by itself, and can be undone from the
panel ("Undo this sync"). A note edited on both sides stops the run (`--skip-held` leaves it out); one that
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
into **Paste notes** (no vault path) don't. Sync's own diffing doesn't see it: whether a note is
unchanged is judged on the vault note's hash, and the sync map's `syncedFileHash` is taken from the
bytes written, marker included, so an unchanged note stays unchanged. The build ignores the key and
the player projection drops all frontmatter, so it never reaches players.

**One world per sync (R-14).** A sync writes into one world: the editor's Sync panel
says which. `npm run atlas:sync` always needs `--world <id>`. It only matches notes against that world's entities and only writes under
`content/<world>/`. Note ids are global across worlds (the build refuses a duplicate), so a
vault note whose id another world already holds is held for review and never written as a second
copy. `.local-atlas/sync-map.json` keeps one map per world (`{"version": 2, "worlds": {...}}`),
and each save merges its world into the file under a lock (`/__atlas/local-write` refuses
`sync-map.json`). An older flat map is assigned wholesale to the DM build's world when
`.local-atlas/atlas.json` has exactly one; with several, Sync refuses it: delete the map, or sync
once on a one-world build. Its entries can't be split between worlds. The save guard and the scan read every world's entries; while hosting is public, a map they
can't read (an unknown version, a malformed `worlds`, an entry without a string `id`) refuses every
note save.

**In the editor (R-65).** `/atlas/edit` has **Sync** and **Paste notes**, with this engine and the same guard: both `atlas.config.json` and `atlas.next.config.json`
must say `private`. A dry run ("Check") always works. Each run can be undone; its record, with the
notes' text, is in `.local-atlas/editor-imports/`.

**A stale sync map.** A machine whose old `.local-atlas/sync-map.json` lists sample notes fails the
scan (and can't save those notes while public). The scan's message says to delete the map.

Copying vault notes by hand or through **Paste notes** isn't Sync: only the vault
comparison above can catch it, and only on a machine that knows the vault's path. H-04 flips the value
to `"private"`; `publish-atlas.yml` then refuses to publish unless the GitHub repo is private.

### Frontmatter the build actually reads

The parser supports two forms for the same data: a **flat top-level form** (what most Obsidian vaults already use) and a **namespaced `atlas.*` form** (what the editor writes). Use whichever you prefer in any given file — the build accepts both. The namespaced form wins when both are present.

| Flat key (Obsidian-natural)   | Namespaced equivalent | What the build does with it                    |
| ----------------------------- | --------------------- | ---------------------------------------------- |
| `tags: [npc, scholar]`        | `atlas.tags`          | Search index, tag pages, filters               |
| `aliases: ["Kell", "Kellan"]` | `atlas.aliases`       | Wikilink resolution (`[[Kell]]` → entity)      |
| `type: region`                | `atlas.type`          | Pin icon / preset (npc, region, settlement, …) |
| `summary: "..."`              | `atlas.summary`       | Shown in entity card and search results        |
| `race: "high elf"`            | `atlas.race`          | Rendered next to type on NPC cards             |

Fields **only** read under `atlas.*` (no flat-form fallback): `visibility`, `publish`, `id`, `canon`, `date`, `dateValue`, `world`, `images`, `profile`, `relationships`. These are atlas-mode concepts; the editor manages them and they're rare to hand-author.

**Everything else in your frontmatter is ignored by the build** — including common Obsidian fields like `role`, `status`, `campaign`, `occupation`, `faction`, `voice`, `appearance`, `mannerism`, `catchphrase`, `connections`. They stay in your file as DM-only documentation; the build never reads, ships, or strips them. If you want richer structured DM data the app understands, write `atlas.profile.dm` and `atlas.relationships[]` in the note's frontmatter in the vault.

### What players actually see

Two sanitizations run on the player build so frontmatter that's useful for DM organization doesn't read as jargon in the player atlas:

- **`type` is translated for display.** The raw value (e.g. `npc`) stays in the data — it's still the URL slug for `/atlas/type/...` and the filter key — but the entity card, search results, browse chips, and timeline badge render it as a player-friendly label. `npc` and `person` become "Person"; `note` is hidden entirely; everything else is shown capitalized (`region` → "Region", `deity` → "Deity"). For NPCs, the kicker becomes `Person · {race}` if `race` is set.
- **Meta tags are stripped in player builds.** Tags that name an entity category (`npc`, `region`, `settlement`, `faction`, `stub`, `draft`, `wip`, `todo`, etc. — the full list is `META_TAGS` in `scripts/build-atlas.ts`) are dropped from `entity.tags` in player builds only. DM builds keep them so you can filter the editor by `#npc`. Real descriptive tags (`scholar`, `tidemarrow`, `chase-target`) ship through unchanged.
- **Aliases that duplicate the title are dropped** in both modes — the vault convention of listing the title inside `aliases:` is fine on disk, but rendering "aka {title}" alongside the title itself looks like a bug.

If you want a category-name tag to ship to players (say you really do want a `#faction` tag in the player atlas), it can be reintroduced under a non-meta synonym in the source — or the `META_TAGS` set can be edited.

### Which notes get a pin

A note is a page in the atlas; its pins are in `world.yaml`, and you place them in the editor (**Place pin**).
Files in an excluded folder (`atlas.config.json`) or with `publish: false` are skipped. A note without
a visibility is DM only.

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
`01_Lore` or `02_Regions` arrives as `player`, from anywhere else as `dm`. A note's own tag wins. That is schema v1, and what
the Sync panel starts with on v2. An update keeps the atlas's visibility unless the vault now hides a note it
showed before, its folder is for players now (below), or the DM approves showing it to more people in the
Sync panel, which shows exactly the visibility it will write.

### Who gets a vault folder's notes (v2, R-118)

`vaultFolders` in a world's `world.yaml` holds the DM's choice per vault folder: `players`, `dm` or `skip` (not
read). `src/atlas/import/vaultFolders.ts` makes one rule of it, for Sync, `atlas:sync` and the list of hidden
names (`vaultNames.ts`), so the three can't differ:

- the closest folder with a choice decides. No choice in any folder above, a value that means nothing or a
  missing setting: DM only. While a hidden folder is gone, whatever hid it, it may have another name: then a new folder
  inside one for players is DM only too, unless it has a choice itself (below). Two spellings of one folder: the one that shows least;
- the ignore list above always wins, and a file in no folder isn't read;
- the names of notes in a skipped folder still count as hidden. Pictures in a folder that is skipped, or that
  nobody chose for, aren't copied;
- `vault-names.json` notes the choices it was made with (`madeWith`). With other choices in `world.yaml` the player build, the publish check
  and the scan for hidden names stop until a **Check** that is known to have seen the whole vault;
- while `hosting` is `public` the panel doesn't write the choices, since folder names would be public. It sends them along
  with **Check** instead (`vault.sees`), and the server uses that only then.

**What each Check saw** is kept in `.local-atlas/vault-memory.json` (`scripts/atlas/vaultMemory.ts`): every folder and whether it was hidden, every
file, and the names of every note. A folder counts as hidden when its choice, the ignore list or a built-in name hides it or a file in it. Two things follow:

- a hidden folder that is gone stays remembered until the DM presses **Forget** and says who gets the new ones (`vault.forget`). Until then a new folder inside one for players is DM only;
- a vault is whole when no hidden note of before is missing, by its path or its names, and everything could be opened. If one is
  missing, its names stay on the list, and a changed choice keeps the publish stopped until the note is back or the DM says that this is the whole vault
  (`vault.whole`). A folder with fewer than half of the notes may be another vault. What it hides is
  remembered too, so the next check of the right one asks about it, once (R-132). A note over 1 MB, a link,
  or one with broken properties keeps the names it had. A hidden note that is a file of 0 bytes now counts as missing. With a list of names but no memory, the DM is asked once.

If that file is damaged, Sync stops and says so.

**A note follows its folder to players** only when Sync itself made it DM only, for its folder. The sync map
and `atlas.vault` remember that as `gave`. The note must also be unedited and have no entry under `notes:`. Anything else stays
hidden, and the list says so. **Losing players** needs less: a note that was edited here, is in a skipped folder or can't be read gets only
`atlas.visibility: dm`, and keeps its text (`hideOnly`).

What the DM unticks is kept in `.local-atlas/sync-left-out.json`, by the note's text and who would see it, so it comes back ticked when
either changes. If that file is damaged, Sync stops and says so.

A tie, area or route stop that players see and that points at a hidden or missing note stops the strict build (exit 5, 6
and 7). The plan names these before the sync (`stopsPublish`). A pin or a link doesn't stop it.

### Hidden parts that players get (v2, R-118)

`hiddenParts` in a world's `world.yaml` holds what the DM ticked in the list of hidden parts:
`{ <note id>: { <fingerprint>: everyone | { for: <character> } } }`. The note and the vault aren't changed.

- `src/atlas/content/hiddenParts.ts` finds the `%%` parts and decides who gets one (`shownTo`). The build, the scan, the
  preview, Publish and the list all ask it. When it isn't sure, the answer is nobody.
- The fingerprint is made of the note's id and the exact text (SHA-256, 40 characters). Other text or another note: no tick.
- For everyone, the build takes the two marks off before it strips. For one character, it puts a locked secret there
  (R-105). All later rules (links, names, DM-only words) then apply as to any text.
- `check-player-secrets` looks for the text of every part that wasn't shown to everyone. A line under 24 characters is looked for only
  in the text of its own note.
- A short text can be guessed from its fingerprint. While `hosting` is `public`, `check-vault-content` therefore fails (exit 19)
  unless the note beside it, not from the vault, holds that same text in the open. A part for one character always fails there.

### Two notes with the same title

The build refuses two notes with the same id, and names both. **Sync** and **Paste notes** say so before
anything is written.

## Export: handouts

The viewer's per-entity print button (`src/atlas/printHandout.ts`) produces a printable HTML page for one entity, suitable for printing or saving as PDF. For a session, hand out one entity at a time:

1. Player viewer → click the entity → **Print handout**.
2. Browser's print dialog → save as PDF.

### Multi-entity bundles

For session prep ("hand out these 5 NPCs"), repeat the single-entity print flow per entity. A multi-entity bundle is not built.

## Export: full backup

`npm run atlas:backup`, or **Earlier versions**, **Make a full copy (zip)** in the editor. The zip in
`backups/` holds the content folder with its pictures and sounds, `public/atlas/assets/`, the config files and `examples/seed-world/`. It
leaves out what a build makes again, and `.git/`. It holds DM secrets, so keep it private.

`npm run atlas:restore` lists the backups and says what to type. It unpacks one into a new folder and says
what to copy where; the atlas itself is not touched.

A backup is a copy of one moment. For the last weeks of work, use **Earlier versions** in the editor
([WORKFLOWS.md](WORKFLOWS.md#you-made-a-mistake)).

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

1. Take `atlas/atlas.json` from the site your players open.
2. Use it as a reference for what entities and placements existed.
3. Rebuild canon by hand. There is no shortcut.

This is intentional — `atlas.json` is a derived artifact, and we don't want a workflow where it's treated as canon.

## Asset audit

```bash
npm run atlas:audit-assets
```

Reports:

- Images over 1 MB; over 4 MB stops the publish. A map's own picture gets a warning over 4 MB and stops the publish over 25 MB, which is what the private host takes per file.
- Unreferenced assets (potential orphans).
- Per-map asset size totals.

Chained into `atlas:publish` via `atlas:scan` (`publish-orchestrator.ts` runs it as its `audit-assets` step), so every publish reports these numbers. Run `npm run atlas:audit-assets` directly for a quick standalone check between publishes.
