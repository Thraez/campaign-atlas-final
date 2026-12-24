# R-67 The switchover to schema v2 and the new editor

Status: in-review
Blocked by: R-63, R-64, R-65, R-66 for the switch itself (not for merging this branch)
Size: L
Branch: `phase6-cutover-prep`
Model: Opus

This branch switches nothing. The live config, the publish workflow and `content/` are untouched, and
everything new is off until `atlas.config.json` or `content/` changes. The switch is one PR (below).

## Where things are

- `scripts/atlas/migrate/worldAssets.ts`: maps, note pictures and sounds move into the world folder
  (`_atlas/images/`, `_atlas/audio/`) without metadata; references and credits follow. A missing map,
  sound or picture of a shipping note, a name clash or an unusable name stops the migration.
- `scripts/atlas/migrate/compareOutputs.ts`: what players get, v1 against v2, files by their bytes.
- `scripts/atlas/pagesSite.ts`, `publishPlan.ts`, `scanRegistry.ts`: `"pagesCampaign": "<id>"` in a
  config makes `atlas:publish` end by copying that campaign's scanned site to `dist/`, with `404.html`.
- `scripts/atlas/liveContent.ts`: `/atlas/edit` and the editor's routes follow the live content. While
  it is v1: the old editor, and the new one on the test world. Once v2: the new editor on `content/`,
  and every write of the old one (and of `atlas:sync`) is refused with 403.
- `scripts/atlas/dmMapImages.ts`: map images in the DM's `/atlas` in the dev server.
- `src/lib/playerScope.ts`: campaign `main` keeps the storage names of the v1 site.

## Rehearsal (2026-12-23, on a copy of the repo with the real content)

Migration: 1 world, 1 map (`astrath-deeprealm-overview`), 6 layers, 6 pins, 3 sound areas, no regions,
routes or fog. 14 pictures and sounds copied, 34 files written. `--check` passed: no difference for
players, nothing missing for the DM, no difference after migrating back. Two warnings, both fine:
`sample-overview.svg` and `seed-placeholder.png` are used by nothing and stay behind; the
`yaml-language-server` line names the v1 schema and is dropped.

Strict publish of the migrated content with `ATLAS_BASE=/campaign-atlas-final/`: all 16 scans clean.
The integrity smoke test caught all 22 faults. No name from the test world is in the output.

|                       | v1 today               | v2                          |
| --------------------- | ---------------------- | --------------------------- |
| Build, site and scans | 8 + 44 + 12 s          | 91 s in all, migration 16 s |
| `dist/`               | 16 MB, 49 files        | 16 MB, 44 files             |
| Player atlas          | 1 map, 3 notes, 3 pins | the same                    |

Every difference between the two `dist/` folders:

| Difference                                                                                   | Wanted                          |
| -------------------------------------------------------------------------------------------- | ------------------------------- |
| The six map images have hashed names, same bytes                                             | Yes                             |
| `atlas.json`: version 2, `ocean`, `campaign`, map `zoom`; stamps                             | Yes, players see no new content |
| The site opens on the ocean, with the map on it                                              | Yes, the v2 home view           |
| Name: "The complete world of Astrath Deeprealm" / "Astrath Atlas" become "Astrath Deeprealm" | Yes, the campaign's name        |
| The link preview has no picture (it was a leftover from another host)                        | Yes                             |
| `404.html` is made by the publish, not the workflow; six `.gitkeep` files gone               | Yes                             |
| `sw.js` lists the new files                                                                  | Yes                             |

Search index and app icons are identical. Players see nothing new.

Rollback was rehearsed too: the old `content/` and config, published again, gave the same `dist/` as
before except the two time stamps. `--down` on the migrated content also ran.

## The switch, in order

Before it:

1. Merge R-63 to R-66 and this branch, and publish that once with v1 content. Where a branch still
   imports `EDITOR_CONFIG` or `CAMPAIGN_STORE_CONFIG` (removed here), use `editorConfigFile(root)` from
   `scripts/atlas/liveContent.ts`: R-64 `editor-publish/content.ts` and `preview.ts`, R-65
   `v2VaultPort.ts` (`v2SyncAllowed`). The typecheck names each one. Sync strips placements in R-65
   (`src/atlas/import/v2Note.ts`).
2. No unsaved work in the old editor, a clean `main`, and `npm run atlas:backup`.

The switch PR, on a new branch:

1. `npm run atlas:migrate-v2 -- --out ../atlas-v2` (checks first, writes only when it passes). Read the
   warnings; anything but the two above is new.
2. Replace the folder: `git rm -rq content`, delete what is left of `content/`, copy `../atlas-v2` to
   `content/`, `git add content`. Ignored files in `content/` are not in the copy: look first.
3. `atlas.config.json`: `"outputDir": ".atlas-campaigns"` and a new line `"pagesCampaign": "main"`.
   The rest stays, `"hosting": "public"` included.
4. `.github/workflows/publish-atlas.yml`, job `build`: replace the four steps "Build player-safe atlas
   (strict)", "Build site", "Scan built artifacts" and "Add SPA 404 fallback" by one, and keep "Upload
   Pages artifact" as it is:

   ```yaml
   - name: Build, scan and assemble the site
     env:
       ATLAS_BASE: /${{ github.event.repository.name }}/
     run: npm run atlas:publish
   ```

5. `.github/workflows/atlas-pr-check.yml`, job `scan`: the same step in place of "Build player-safe
   atlas (strict)", "Build site" and "Run full safety-scan orchestrator". Without it that check fails.
6. `scripts/atlas/backup.ts`: nothing now. `content/` holds the images and is already in the list.
7. Docs: `AGENTS.md`, `COMMANDS.md`, `GLOSSARY.md`, `README.md`, `docs/QUICK_START.md`,
   `docs/WORKFLOWS.md`, `docs/CODEBASE_MAP.md`, `docs/IMPORT_EXPORT.md`, `docs/PRODUCT_SPEC.md` and
   `docs/VISIBILITY_AND_PLAYER_SAFETY.md` say the player build is in `public/atlas/`, that map images go
   in `public/atlas/assets/maps/`, and describe the old editor. The emergency rollback in
   `docs/WORKFLOWS.md` that checks out `public/atlas/atlas.json` no longer does anything: remove it.
8. Leave `public/atlas/` alone. Nothing publishes it any more, but going back needs it.
9. Check, with `ATLAS_BASE=/campaign-atlas-final/`: `npm run gate`, then
   `npm run atlas:publish:integrity-smoke -- --config atlas.config.json`. `dist/atlas/atlas.json` must
   name campaign `main` and only its maps.
10. `npm run dev`: `/atlas/edit` opens the new editor on the real content, `/atlas` shows the DM's map
    with its images. Merge. On the live site open the home page, an old map link and an old note link,
    and look at saved notes in a browser that had some.

No test needs an edit: those that describe today's `content/` as v1 skip themselves once it is v2.

## Addresses, old links and saved data

- The site stays at `https://<owner>.github.io/campaign-atlas-final/`. Its campaign is `main`.
- Old links (`?map=`, `?entity=`, `cx`, `cy`, `cz`) have no `c=`. They land on the same map, note and
  spot; the site then adds `c=main`. Tested on the migration fixture. No redirects are needed.
- Notes, visited places and unlocked secrets stay: `main` uses the same storage names as v1.
- The service worker keeps its address and scope. Players with the app open get the usual update
  prompt. The app now live already reads version 2, so an old cached app still opens the new atlas.

## Going back

- Before the first save in the new editor: revert the PR. That brings back content, config and
  workflow in one step, and the old editor with them.
- After it, a revert loses what was edited since. Instead run `npm run atlas:migrate-v2 -- --down --out
<folder>`, revert the PR, then put that folder in place of `content/`. It refuses what v1 can't hold
  (a second campaign, a map inside a map). Copies of the pictures stay in `_atlas/`; they do no harm.
- Retire (below) ends this. Wait for some weeks of normal use first.

## Retire (phase 7): what goes, and in which order

Measured from the import graph of this branch: without the old editor, its publish and the migration,
154 files and about 27,800 lines have no user left. 89 test files test only those; 89 more also test
something that stays and need a look each. R-63 to R-66 use some of these files, so run the count again
after they are merged.

1. **Old editor page.** `src/pages/AtlasPlacementEditor.tsx` and its route in `src/App.tsx`; the page
   parts in `src/atlas/`: `shell/`, `tabs/`, `session/`, `categories/`, `sound-editor/`, `save/` (keep
   `sourcePathAllowlist.ts` and `localFsSave.ts` while Sync uses them), `publish/`, `secrets/`
   `CharacterKeysPanel`, `calendar/` `CalendarPanel` and `useCalendarDraft`, `settings/`, `view/`,
   `entity/` `EntityPanes` and `EntitySurface`, the draft hooks and layers in `fog/`, `regions/`,
   `routes/`, `MapLayer*`, `MapSettingsPanel`, `useMapLayers`, `useUndoStack`, `useUndoableState`,
   most of `editor/`, and the import wizard (`import/wizard-steps/`, `MapImportWizard`, `mapImport*`).
   Move the `/atlas/edit?panel=calendar` link in `AtlasTimeline.tsx` to the new editor's calendar.
2. **Its server side.** In `vite-plugin-atlas-save.ts`: `handleSaveRequest`, the routes in `V1_WRITES`,
   `cleanAsset`; keep the router, the loopback gate, the build lock, `read`, the vault and
   `.local-atlas` routes that Sync uses, and the DM overlay while `/atlas` in dev shows the DM build.
   Then `runPublishCheck.ts`, `runPublishPush.ts`, `publishScan.ts`, `publishTypes.ts`,
   `snapshot-baseline.ts` (`atlas:snapshot`, `bin/atlas-snapshot.cmd`).
3. **v1 publishing.** The legacy pair in `scanRegistry.ts`, the v1 branch of `publishPlan.ts`, the v1
   audio and fog output in `build-atlas.ts`, `public/atlas/`, `run-gate.ts` restoring that folder, the
   defaults in `check-artifact-shape.ts`, `check-player-secrets.ts`, `publish-integrity-smoke.ts`;
   `maps:optimize`, `images:optimize` and `audio:transcode` (they work on `public/atlas/assets`: point
   them at the world folder or drop them); `.claude/hooks/block-generated-paths.mjs`.
4. **v1 reading.** `loadWorldConfig.ts` (credits and layer readers are shared with v2: split first),
   `v1Model.ts`, `v1Model` uses in `check-fog-safety.ts`, `playerResolution.ts`, `worldSources.ts`,
   `defaultWorld`, `MapDocument.fog`, `yaml/`, `schemas/world.schema.json`, `examples/seed-world`.
5. **Migration.** `migrate-v2.ts`, `migrate/`, `pngMetadata.ts`, their tests and fixtures,
   `liveContent.ts` (the live config is then simply `atlas.config.json`; the test world needs a way to
   be opened, for example `/atlas/edit-next`), and every test marked "gone at retire".

Order matters: 1 before 2 (the page calls the routes), 2 before 3 (Publish writes `public/atlas/`), 5
last, because until then going back is possible. Steps 1 and 2 must not be merged before the switch:
until then the old editor is the only one that can edit `content/`. The plan keeps `layerGeometry`,
`pinClickIntent` and `saveGate`, but only the old editor uses them now.

## Provisional calls (for Isak's look)

1. The campaign's id is `main` and its name "Astrath Deeprealm" (the world's name). The name can be
   changed later in the Campaigns panel. The id is in links, so better not. Give it the group's name
   before a second campaign gets a site: that site may not say the world's name while a campaign has it,
   so publishing stops. The Campaigns panel says so (R-77).
2. The home page is the ocean with one map on it, not the map itself as today.
3. `main` keeps the plain storage names for good, so players lose nothing.
4. After the switch `/atlas/edit` opens the live content and the test world can only be published and
   served (`atlas:publish:next`), not edited.
5. Pictures behind a DM note that are missing give a warning; for a note that ships they stop the
   migration.

## Known gaps

- Sounds don't play in the DM's `/atlas` in the dev server after the switch, and pictures in notes may
  be missing there. The player preview (R-64) shows both.
- "Recently revealed" in search needs `revealed.json`, which only the old Publish writes. The live site
  has none today, so nothing is lost, but the v2 publish doesn't make one.
- `atlas:publish:next` and `atlas:publish` share `.atlas-campaigns/`, `dist-campaigns/` and `dist/`:
  the last one run wins. Each builds everything again, so nothing is mixed.
- R-65 notes that the first sync after the switch may show many notes as "edited here".

## Checked

Automated: migration, publish chain, scans, isolation, editor switch, old links. In the copy with
migrated content, about 250 test files that read the repo's content or config ran; the ones that failed
were v1-only tests (now skipping) and one style guard in `commands.ts` (fixed).

Not checked: nothing was seen in a browser, the edited workflows never ran on GitHub, and the full test
suite was not run on the migrated content.
