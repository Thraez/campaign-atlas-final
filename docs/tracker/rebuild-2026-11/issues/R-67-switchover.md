# R-67 The switchover to schema v2 and the new editor

Status: in-review
Blocked by: the merge into `main` (that is what publishes it)
Size: L
Branch: `phase6-switchover`, merged into `phase6-all`; before it `phase6-cutover-prep`
Model: Opus

`content/` is schema v2, `/atlas/edit` opens the new editor on it, and `atlas:publish` makes the GitHub Pages
site from campaign `main`. Nothing is live until this reaches `main`.

## Where things are

- `scripts/atlas/migrate/worldAssets.ts`: maps, note pictures and sounds move into the world folder
  (`_atlas/images/`, `_atlas/audio/`) without metadata; references and credits follow. A missing map,
  sound or picture of a shipping note, a name clash or an unusable name stops the migration.
- `scripts/atlas/migrate/compareOutputs.ts`: what players get, v1 against v2, files by their bytes.
- `scripts/atlas/pagesSite.ts`, `publishPlan.ts`, `scanRegistry.ts`: `"pagesCampaign": "<id>"` in a
  config makes `atlas:publish` end by copying that campaign's scanned site to `dist/`, with `404.html`.
- `scripts/atlas/liveContent.ts`: `/atlas/edit` and the editor's routes follow the live content. While
  it is v1: the old editor, and the new one on the test world. Once v2: the new editor on `content/`,
  and every write of the old one is refused with 403. `atlas:sync` then follows the new editor's rules (R-73).
- `scripts/atlas/dmMapFiles.ts`: map images and sounds in the DM's `/atlas` in the dev server.
- `scripts/atlas/dmAtlas.ts`: the DM's `/atlas` in the dev server is built again when the content changed.
- `src/lib/playerScope.ts`: campaign `main` keeps the storage names of the v1 site.

## The switch as done (2026-12-24)

Done from scratch by the steps below. The result is the same, file by file, as the older rehearsal.

Migration: 1 world, 1 map (`astrath-deeprealm-overview`), 6 layers, 6 pins, 3 sound areas, no regions,
routes or fog. 14 pictures and sounds copied, 34 files written. Its check passed: no difference for players,
nothing missing for the DM, no difference after migrating back. The two warnings are the known ones: two
unused pictures stay in `public/`, and the line that names the v1 schema is dropped.

`atlas:publish` with `ATLAS_BASE=/campaign-atlas-final/`: all 16 scans clean. The integrity smoke test caught
all 22 faults. It took 3 minutes.

What players get, the same code with v1 and with v2 content:

| Difference                                                                                   | Wanted                          |
| -------------------------------------------------------------------------------------------- | ------------------------------- |
| The six map images are named by the first 16 characters of their hash; same bytes, same size | Yes                             |
| The six sound files have other names and bytes: v2 takes out their tags (R-85)               | Yes                             |
| `atlas.json`: version 2, `ocean`, `campaign`, map `zoom`; stamps                             | Yes, players see no new content |
| `/` opens on the ocean, with the map on it, not on the page with tiles                       | Yes, the v2 home view           |
| Name: "The complete world of Astrath Deeprealm" / "Astrath Atlas" become "Astrath Deeprealm" | Yes, the campaign's name        |
| The link preview has no picture (it was a leftover from another host)                        | Yes                             |
| `404.html` is made by the publish, not the workflow; six `.gitkeep` files gone               | Yes                             |
| A link to a note without a zoom lands one zoom step closer                                   | Harmless                        |
| A link to something players don't get says "Not found in this campaign", for any wrong name  | Yes, it gives nothing away      |

The search index is identical: 3 notes, 3 pins. Pictures are not made smaller by a publish: it copies them, and
stops at a map picture over 25 MB. The real ones are about 2 MB each.

"Recently revealed": the publish and the editor's check now keep `content/_atlas/revealed.json` (R-82). There is
none yet, because nothing was revealed by the switch. The workflow finds the content equal to what is published
and leaves the list alone.

Found on the real content, and fixed here:

- Picking a picture under **Its 6 pictures** covered all the others with the loading paper, for good. The map in
  the test world has one picture, so nobody saw it. The paper also covered pictures that had loaded while
  another one was still loading, for players too (`CanvasLayers.tsx`).
- Sounds did not play in the DM's `/atlas` in the dev server (`dmMapFiles.ts`).

## The switch, in order

Steps 1 to 7 are done on this branch. What is left:

1. The orchestrator: `npm run gate`, and all tests in bulk.
2. Merge into `main`. No unsaved work in the old editor then, a clean `main`, and `npm run atlas:backup`. If
   `content/` on `main` changed since `af0a2edf`, a merge is not enough: migrate again (step 1 and 2).
3. On the live site open the home page, an old map link and an old note link, and look at saved notes in a
   browser that had some.

What was done, for doing it again:

1. `npm run atlas:migrate-v2 -- --out <new folder>` (checks first, writes only when it passes).
2. The folder in place of `content/`. Ignored files in `content/` are not in the copy: look first. In the main
   checkout that is above all `_dm/character-keys.yaml`; there was none on 2026-12-24.
3. `atlas.config.json`: `"outputDir": ".atlas-campaigns"` and `"pagesCampaign": "main"`. The rest stays,
   `"hosting": "public"` included.
4. `publish-atlas.yml`, job `build`, and `atlas-pr-check.yml`, job `scan`: one step, `npm run atlas:publish`
   with `ATLAS_BASE`, in place of the player build, the site build, the scans and the 404 page.
5. `scripts/atlas/backup.ts`: nothing. `content/` holds the images and is already in the list.
6. The docs. `AGENTS.md` is not changed yet: see "Left for the owner".
7. `public/atlas/` stays as it is. Nothing publishes it any more, but going back needs it.

Tests: `safety-ci-and-docs.test.ts` holds that the config names a Pages campaign (without it a publish would
quietly send the old atlas in `public/atlas/`) and that nothing builds `dist/` again after the scans.
`live-content-v2.test.ts` has the sounds, the refusal of other computers and the DM's `/atlas` after a change, `frames-and-pictures.test.tsx` the pictures. The tests that describe
today's `content/` as v1 skip themselves (`liveContentIsV2`); those that read it either way (`schemaV2`,
`resolver-site-unchanged`, `check-vault-content`, `atlas-build`) should follow. That is from reading them; I
found none that doesn't. The tests that came with R-88 and R-89 use invented content only.

Found by the review, and fixed:

- `npm run dev -- --host` was the way to show the atlas to players on the same network. On v2 content they would
  have kept getting the old `public/atlas/`, with notes hidden since. Vite also hands out the files in `content/`
  themselves, and did so before the switch. The dev server now refuses every other computer, for every address.
  Players on the network get the published site: `npm run atlas:publish`, then `npm run preview -- --host`.
- The new editor saves without a build, so the DM's `/atlas` stayed old until a restart. Opening or reloading it
  now builds first when a file changed or went away (0.3 seconds on the real content).

## Left for the owner

`AGENTS.md` (which `CLAUDE.md` loads) tells agents how to work, so it was not changed on an agent's word. These
lines are out of date:

- "`npm run atlas:build:player`: strict player atlas in `public/atlas/`": now in `.atlas-campaigns/<id>/atlas/`.
- "Never hand-edit `public/atlas/atlas.json`, `.local-atlas/`, `dist/`, `dist-ssr/`": add `.atlas-campaigns/` and
  `dist-campaigns/`, also in `.claude/hooks/block-generated-paths.mjs`.
- "Keep `AtlasPlacementEditor` and `/__atlas/save` behind the `__INCLUDE_EDITOR__` gate": add `src/editor/` and
  `/__atlas/v2/`.
- "`maps:optimize` owns them": it works on `public/atlas/assets/maps` only, which is no longer used.

## Addresses, old links and saved data

- The site stays at `https://<owner>.github.io/campaign-atlas-final/`. Its campaign is `main`.
- Old links (`?map=`, `?entity=`, `cx`, `cy`, `cz`) have no `c=`. They land on the same map, note and
  spot; the site then adds `c=main`. Seen on the built sites, also from
  the app that is live today. No redirects are needed.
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
5. The dev server is for the DM's computer only, also with `--host`. An address at home for players comes from
   `npm run preview -- --host`.
6. Pictures behind a DM note that are missing give a warning; for a note that ships they stop the
   migration.

## Known gaps

- A picture inside a note is looked for in `public/atlas/assets/images/` in the DM's `/atlas` in the dev
  server. The two there today show; one added in the new editor won't. The player preview shows it.
- When the DM's `/atlas` can't be built, or a publish check is running, it shows the last good atlas. Only the
  terminal says so.
- `atlas:publish:next` and `atlas:publish` share `.atlas-campaigns/`, `dist-campaigns/` and `dist/`:
  the last one run wins. Each builds everything again, so nothing is mixed.
- `npm run build` alone fills `dist/` with the old atlas from `public/atlas/`. Only `atlas:publish` makes the
  site. The docs say so.
- Until this is on `main`, Publish lists the whole atlas as a new campaign: what is published is still v1.
- R-65 notes that the first sync after the switch may show many notes as "edited here". Sync is off while the
  repository is public.

## Checked

In headless Chrome, on the site of `main` as it is live now, the same content with today's code, and the new
site, at the Pages address with a 404 page:

- Home, map, note, note on a map, a spot with zoom, browse, timeline, credits, a hidden note, the editor's address
  (there is none). Home, map, note, spot and browse also at the size of a phone.
- A player with the live site, a note of their own and visited places: the old app reads the new atlas, the
  update prompt comes, and after **Refresh** note and places are there. The other way round too.
- With the server gone: home, map with all pictures, note, browse, timeline.
- The new editor on the real content: every task on the left, the world settings, notes, pins, sounds, pictures, keys, credits, search,
  the player preview, and a whole Publish check, which passed. The commit button was not pressed, nothing was
  saved, and `content/` was unchanged after it.
- `--down` on the new content: its check passed.
- After taking in R-88, R-89, R-90 and R-92 (no conflicts): all 13 tasks of the editor open on the real content
  without an error in the console, and so does the DM's `/atlas`.

Not checked: the dev server and the preview from a second computer (the refusal is tested with a network address,
not a real one), the changed workflows (never ran on GitHub), a real phone, sound by ear, and the full test suite.
