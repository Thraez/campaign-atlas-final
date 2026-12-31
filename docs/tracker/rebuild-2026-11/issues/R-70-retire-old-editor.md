# R-70 Retire the old editor and the v1 path (phase 7)

Status: steps 1 and 2 done (2026-12-31, #224), steps 3 and 4 open
Blocked by: steps 3 and 4 wait for section 8
Size: L
Branch: `retire-old-editor`, from main of 2026-12-31. It holds `phase6-retire-editor`, where step 1 was first built
Model: Opus

Old editor: `src/pages/AtlasPlacementEditor.tsx`, `/atlas/edit`. New editor: `src/editor/`. The branches read
for this: R-63 notes, R-64 publish, R-65 sync, R-66 world, R-67 cutover, as of 2026-12-23.

## Steps 1 and 2 on today's main, 2026-12-31

The owner gave his word that the old editor may go.

**Step 1.** `phase6-retire-editor` joined with main in one merge. One conflict: `build-full-world-yaml.test.ts`, where
main had renamed a map in a test that goes. `retire-graph.ts --cut src/pages/AtlasPlacementEditor.tsx`, run on main of
that day, finds the same 118 files. Added: ESLint keeps every `**/editor/**` folder out of the player's entry files,
and the scan looks for `EditorPage`, the name of the page's file in a build.

**Step 2.** The old page's ten routes are gone, with what only they used: `runPublishCheck`, `runPublishPush`, the
save client in `localFsSave`, the two sync-map calls in `useSyncSettings`, `CharacterKeysPanel`'s old way of saving,
`computeAtlasDiff`, `writeRevealed` and the result types of the old Publish. The scan now looks for `/__atlas/`
itself, so it also finds a route no list names.

**What stays in step 2, against 4b and section 6.** `npm run atlas:sync` on v1 content runs through
`fsVaultPort.ts`, which calls `handleSaveRequest`, `handleVaultScanRequest`, `handleVaultImageCopyRequest` and
`handleLocalWriteRequest`. The first three are the v1 path and go in step 3, with `handleSaveRequest`'s `rebuild`,
which only tests ask for now. `snapshot-baseline` stays too: the v1 chain of `atlas:publish` runs it.

**Tests of step 2 that went, and what holds the same now**

| Old test                                                                       | What it held                                                                             | Now                                                                                                           |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `runPublishPush.integration`                                                   | the push sends only its paths, never from a wrong branch, never without a green check    | `editor-publish`, `publish-push-v2`                                                                           |
| same, and `writeRevealed`                                                      | `revealed.json` names only what ships                                                    | `editor-publish` ("records what a campaign's players newly get"), `campaign-revealed`, `revealed`             |
| `build-lock-until-settled`                                                     | a build that outlives its request keeps the lock                                         | `editor-build-lock`, `buildLock`                                                                              |
| `write-failed-not-saved`, `rebuildFailure`, the client half of `local-fs-save` | a write that was rolled back isn't shown as saved                                        | `editor-v2-routes` ("together, or neither"); the old page was the only caller                                 |
| the image list, delete and `clean-asset` cases of `atlas-save-plugin`          | paths outside the picture folders refused, metadata out                                  | `editor-upload-metadata`, `editor-v2-routes`; the shared cleaning keeps its tests through `handleSaveRequest` |
| the routes' cases in `sync-any-world`, `hosting-guard`, `live-content-v2`      | one world's sync map at a time, no vault picture while public, no v1 write on v2 content | the same files, asked of the functions `atlas:sync` uses                                                      |
| `atlas-diff`                                                                   | the old list of changes                                                                  | `campaignChanges` has its own tests                                                                           |

**Packages without a user**, still in `package.json`: `@radix-ui/react-label`, `-popover`, `-slider`, `-switch`,
`-tabs`, `zod`, and for tests `fake-indexeddb`.

**Checked:** types, lint, format, `test:ci`, and `atlas:publish` with its 16 scans on the real content. The scan
refuses the editor's own build. In the browser, on a copy of the content: `/atlas/edit` opens, a new note with text
and its pin are saved hidden, three undos leave no change in git, a player key is saved, `/atlas/edit-next` and the
old routes are not found. Not tried: the way back, Sync against a real vault, and a push from Publish.

## Step 1, done 2026-12-24

Written on `phase6-retire-editor`. What it says of the server routes, `CharacterKeysPanel` and the packages is
answered by the section above.

The old editor's page is deleted. `/atlas/edit` is the new editor and nothing else; `/atlas/edit-next` is gone.

**What went**

- 118 source files, 21,517 lines: the page (2,895 lines) and the 117 files only it used.
- 131 test files, 18,292 lines. 72 used only old code. 59 also touched something that stays, such as the reader of
  a note's head or the save client; those have tests of their own.
- 12 mixed test files lost only the cases of the old page (911 lines out, 71 in). They are listed below.
- The style of the old picture handles in `src/index.css`.
- With what the branch did before: 296 files changed, about 41,060 lines out and 260 in.

**The list against 4a.** The script finds 118 files again, 21,635 lines by its own way of counting. Two names
changed since the plan: `editor/toolbarActions` goes too, because the new editor has its own buttons (R-72), and
`content/misfiledEntity` stays, because the new editor uses it (R-89).

**What stays, so there is a way back**

- Every old server route, Publish's old path on the server, the migration, `--down` and the v1 build. Nothing in
  `scripts/` changed but comments, the address of the page, what `atlas:new` prints, and the old page's name in the
  words `check-no-secrets` looks for. It still looks for `/atlas/edit` and every route.
- Going back to the old editor is: revert this pull request, then `--down` (section 8). `--down` alone is not
  enough any more: on v1 content `/atlas/edit` would open the test world.

**Which old test went on which proof.** "Broken" means the rule was broken on purpose and the v2 test named went
red. 25 rules were broken in the round before. Those marked * were broken now, against the tests as they are.

| Old test                                                                                                           | What it held                                       | Seen to go red on v2 when broken                                                                              |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `projectMapForPlayer`                                                                                              | pins, areas, routes: hidden, under fog, no setting | `build-v2`, `hidden-markers`: own setting, under fog, missing setting, hidden note                            |
| `filter-entities-for-lens`, `category-list-lens`, the page's smoke test                                            | the editor's player view lists no hidden note      | `editor-notes` ("notes seen by"), `editor-campaigns-areas-fog` ("pins seen by")                               |
| `EntityPanes`, the pane cases of `player-preview-leak-regression`                                                  | the player pane has no DM text, no hidden name     | `editor-notes`: DM text kept \*, hidden links kept \*                                                         |
| same, Connections                                                                                                  | no tie the DM hid, none to a hidden note           | `build-v2`, `hidden-markers`: a hidden tie \*, a tie to an unknown or hidden note \*. The unit test stays too |
| `atlas-patch-engine`, `atlas-publish-check`, `publish-check-link-leaks`, `publish-check-resolver`, `atlas-regions` | the old check blocks what the build refuses        | `build-v2`: exit 3, 5, 6, 7, a link to a hidden note, `publish: false`, a leftover entry (exit 11) \*         |
| the drafts in `atlas-routes-fog` and `world-yaml-leak-rule`                                                        | the same, while drawing                            | the same                                                                                                      |
| `useSoundscapeDraft`, `newEntitySave`                                                                              | new things start hidden                            | `editor-sound`, `editor-note-text`, `editor-note-store`, `editor-store`: note, pin, route, sound              |
| `build-full-world-yaml`                                                                                            | a missing setting is written as `dm`               | `hidden-markers`: a missing setting read as player                                                            |
| the drawing cases of `fog-shape-area`                                                                              | a flat shape is refused                            | `editor-campaigns-areas-fog` \*; the file rule stays tested                                                   |

Two old tests went on R-92's table, not on a fault I broke myself: `map-import-zip` (metadata in map pictures,
now `editor-upload-metadata`) and `useMdImportFlow-vault-images` (a refused picture leaves no link, now
`sync-module`). The other old tests held how the old page worked, not what players may see.

One break stayed green: letting a tie to a hidden note through. A second check stops it, since a hidden note
isn't in the list of notes a tie may name. With that second check broken two tests go red.

**The mixed files that stay:** `accessibility-labels`, `assetCredits-registry`, `atlas-routes-fog`, `audioAssetUrl`,
`build-import-changes`, `fog-shape-area`, `player-preview-leak-regression`, `publish-check-build-parity`,
`sync-any-world`, `sync-safety`, `world-yaml-leak-rule`, `write-failed-not-saved`. The parity file is now
`strict-build-refusals`: all 11 vaults, held to the strict build alone. `player-import-graph` stays and points at
the new page. `player-preview-leak-regression` got one case more, for ties.

**Provisional calls**

1. `/atlas/edit-next` gives "no page at this address" and does not send you on. It was only ever a building site.
2. `CharacterKeysPanel` keeps its old way of saving (`localFsIo`) until step 2. Only its tests use it.
3. The three files that were unused before (`scripts/atlas/slugify.ts`, `yaml/canon.ts`, `NavLink.tsx`) wait for
   step 4, with the five packages nothing imports now (`@radix-ui/react-label`, `-popover`, `-slider`, `-switch`,
   `-tabs`) and the exports without a user.
4. `docs/CODEBASE_MAP.md`, `AGENTS.md` and `GLOSSARY.md` name the new page. Other docs wait for step 3.

**Checked**

- Types, lint, and once `npm run test:safety`: 38 files, 1435 tests passed, 5 skipped.
- In headless Chrome on the test world: the page opens at `/atlas/edit`; notes, fog, sync, paste, campaigns, world
  settings and player keys open; a new pin starts hidden and undo takes it away; a note reads as a campaign;
  Timeline's link lands on the calendar; Publish opened and was stopped.
- A player build of the site's code: `check-no-secrets` is clean, and a search for words of both editors finds
  nothing. The editor build of the same code is refused by the same scan, so the scan still works.
- In headless Chrome on the real content, looking only: `/atlas/edit` opens, and Preview as players builds, passes
  its 16 checks and shows the players' site. After Back to editing its address is closed. No file changed.
- Read side by side, not broken on purpose: `editor-upload-metadata` holds what `map-import-zip` held about
  metadata, and `sync-module` ("drops a refused embed") what `useMdImportFlow-vault-images` held.

**Known limits**

- The whole suite and `npm run gate` were not run. They run when the branches are joined.
- The old route `clean-asset` has no caller and goes in step 2. Its handler has its own tests again, in
  `atlas-save-plugin`: metadata goes, a path outside the picture folders and a turned map are refused.
- `State.md` and `docs/TODO.md` still name old files.
- Not tried: a full publish, an edit on the real content, and the way back (revert, then `--down`).
- `phase6-all` and `phase6-switchover` were both fully in this branch when it was made.

## 1. Missing: what the owner loses if nothing is done

Nobody has decided to drop these. Build each one, or let the owner cross it out, before step 1.

Done, 2026-12-24: all 36 are in the new editor now. [R-89](R-89-parity-before-retire.md) says where.

**Named in the plan's parity list, so these block:**

1. **Secrets for one character, and puzzle secrets.** The old note editor adds, edits and removes them: which
   character, or a password, the teaser and the hidden text. The new one has player keys (R-66) but no way to
   write a secret. A note keeps the ones it has.
2. **Command-line Sync.** `npm run atlas:sync` is refused once content is v2 (R-67). The Sync panel works.

**Finding things:**

3. Filter pins by who sees them, type, tag, or placed or not. Find and Place pin search by name only.
4. A list of the pins on this map, with a jump to each.
5. A list of the areas, and one of the routes, on this map, with "fit in view".
6. One list per kind of note (characters, places and so on) with search, sort by date and a "placed" mark.
7. The notice that a note sits in the wrong folder for its type, with "File as".

**On the map:**

8. Add a point in the middle of an existing route, or remove one. Points can only be dragged.
9. Make a route stop at a pin, or change the stop. Stops a route has are kept.
10. A route's description. It is kept in the file. Players never get it.
11. Move a whole area at once. Only its corners move.
12. Copy an area or a route on the same map.
13. A list of the fog shapes, with delete for one. Undo and Cover are the ways now.
14. An exact radius for a round reveal. The brush has a size.
15. Hide the map pictures or the areas while working.
16. Ruler and minimap. The player site has both.

**Pictures and maps:**

17. Many maps at once, and SVG maps. Add map takes one PNG, JPEG or WebP.
18. Picture layers: fit to width or height, centre, reset the place, scale by steps, scale from the centre
    with Alt, nudge, and a name per layer.
19. Pictures in a note's text: type `![[` to pick one, or search and insert. The new editor sets only the
    note's one picture.
20. Delete a picture from the project.
21. The picture list: small previews, file size with a "too large" warning, and which notes use it.
22. Turn credit badges on or off for all pictures at once.

**Writing notes:**

23. Buttons for highlight, footnote, code, task, callout and table. The Markdown still works when typed.
24. Templates: person, place, secrets and clues, read aloud.
25. Ctrl+B, Ctrl+I and Ctrl+K in the text.

**Sync and Publish:**

26. The box for folders and files Sync must skip. The saved list is used, but can't be changed on screen.
27. Type, who sees it and target folder per note in the Sync list. Paste notes has them.
28. "Select all overwrites". Tick all leaves out notes that were edited on both sides.
29. Download or copy the check report, and see the last build's report.
30. Tips that don't stop a publish, such as a note with no summary, and the list of what passed. R-64 gives
    tips for monuments, map scales, dead links and notes no campaign gets.
31. "Recently revealed" in the players' search. Only the old Publish writes `revealed.json`. The live site has
    none today (R-67).

**Small:**

32. Ctrl+Y for redo (Ctrl+Shift+Z works). Ctrl+S now opens the browser's own save window.
33. `/atlas/edit?panel=...` links. The Timeline page's "Name your months" uses one, so it lands on the
    editor and not on the calendar.
34. A link from the editor to the player pages.
35. Typing a sound file's name. The new editor picks from a list.
36. Three saved copies of each file from before the last saves (`.atlas-backups/`). The new editor has undo,
    an archive for notes and a trash for map images, but no copy of an overwritten file. Git and
    `atlas:backup` remain.

## 2. Dropped on purpose

"Plan" is quoted. The other lines were dropped by a ticket's own reading of the plan, so the owner has not
seen them.

| Old editor                                                     | Why                                                                                          |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Save button, change review, Discard all, draft restored banner | Plan: "One save state, one undo"                                                             |
| Undo per map and per tool                                      | Plan: "One save state, one undo"                                                             |
| The menu behind three lines                                    | Plan: "No hamburger menu"                                                                    |
| Import wizard, its modes and zip file                          | Plan: "Throw away the UI at retire", "Replaced by Add map (E3)"                              |
| Category panels                                                | Plan: "Replaced by E8, the unplaced list and Ctrl+K". Lines 3 to 7 above are what that loses |
| Fog colour                                                     | R-66: "v2 has no such setting"                                                               |
| Zoom at which a pin's name shows                               | R-66: the player view does not read it. Checked: true                                        |
| Nudge a pin, "place next", copy a pin to a map                 | R-66: drag, type the numbers, or place the note again                                        |
| Move an area or a route to another map                         | R-66: the shape means nothing on another map                                                 |
| Image by web address, layer lock, copy a layer                 | R-66                                                                                         |
| Map size                                                       | R-66: changing it moves every pin                                                            |
| List of shortcuts                                              | R-66: each has a visible control                                                             |
| One credit text for every picture                              | It overwrote credits by accident too easily                                                  |
| YAML previews of areas and routes, "Where does this save?"     | Saving is automatic                                                                          |
| Drop `.md` files anywhere                                      | R-65: only on the Paste notes panel                                                          |

## 3. Done in the new editor

| Old editor                                                         | New editor                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------ |
| Choose a map                                                       | Breadcrumb, map tree, Find                             |
| DM or Player view                                                  | "Seen by", and Preview of the real scanned site (R-64) |
| Changes on disk                                                    | Reload or Keep mine                                    |
| Pins: place, drag, numbers, name, look, remove, reset              | Place pin, pin inspector, "Look" (R-66)                |
| Areas: draw, corners, name, note, who sees it, colours, delete     | Hide area, area inspector                              |
| Routes: draw, drag points, name, travel, speed, look, who sees it  | Draw route, route inspector                            |
| Fog: on or off, shape, brush, soft edge, cover all                 | Fog                                                    |
| Fog: reveal an area, along a route, around a pin                   | "Reveal at once" (R-66)                                |
| Sounds: areas, file, loudness, who hears it, volume                | Sound (R-66), with a listen button                     |
| Map pictures: add, replace, remove, order, strength, place, size   | "Its picture" (R-66)                                   |
| Background, wrap, grid, scale                                      | Map inspector                                          |
| World name, credits, months, living water                          | World settings (R-66). Water is per world              |
| Credit per picture                                                 | "Credit each picture" (R-66)                           |
| Player keys                                                        | Player keys (R-66)                                     |
| Notes: new, name clash, text, type, who sees it, tags, other names | Write note (R-63)                                      |
| Notes: bold, italic, heading, list, quote, link, `[[` list         | Note text (R-63)                                       |
| Notes: read as DM or player                                        | "Read it as", per campaign (R-63)                      |
| Sync, folders, last sync, paste, `.md` files                       | Sync, Paste notes (R-65), with undo                    |
| Check, reasons with a jump, what changes for players, publish      | Publish (R-64)                                         |
| Ctrl+K                                                             | Find (R-66)                                            |

## 4. What goes

From the import graph over this branch and the five others. Run it again after they are merged:

```
npx tsx scripts/dev/retire-graph.ts --cut src/pages/AtlasPlacementEditor.tsx
```

### 4a. With the page: 118 files, 21,541 lines

- Whole folders in `src/atlas/`: `calendar/`, `categories/`, `regions/`, `routes/`, `schemas/`, `session/`,
  `settings/`, `shell/`, `sound-editor/`, `tabs/`, `view/`, `import/wizard-steps/`.
- `src/atlas/`: `MapLayerEditableOverlay`, `MapLayerPanel`, `MapSettingsPanel`, `NudgeButtons`,
  `layerGeometry`, `nudgeStep`, `useMapLayers`, `useUndoStack`, `useUndoableState`.
- `assets/`: `AssetManagerPanel`, `mapLayerTarget`. `content/`: `browserFile`, `misfiledEntity`,
  `projectMapForPlayer`. `entity/`: `EntityPanes`, `EntitySurface`. `fog/`: `FogLayer`, `useFogDraft`.
  `pins/`: `PinStateBadge`. `sync/`: `SyncPanel`, `devEndpointPort`.
- `editor/`: all but `textareaInsert`, `toolbarActions` and `wikilinkAutocomplete`.
- `import/`: `ImportStagingModal`, `MapImportWizard`, `PasteMarkdownDialog`, `mapImport`, `mapImportZip`,
  `summarizeImport`, `useMdDropZone`, `useMdImportFlow`.
- `publish/`: all but `computeAtlasDiff` and `publishTypes`. `save/`: all but `localFsSave` and
  `sourcePathAllowlist`. `yaml/`: all but `canon` and `worldYamlSerialize`.
- `src/components/ui/`: `label`, `popover`, `slider`, `switch`, `tabs`. `src/pages/AtlasPlacementEditor.tsx`.
- 70 test files go whole. 74 more also touch something that stays (section 7).
- Packages with no user left: `@radix-ui/react-label`, `-popover`, `-slider`, `-switch`, `-tabs`. `jszip` stays
  for `backup.ts`. The lockfile changes in the main checkout, not in a worktree.
- Unused today already: `scripts/atlas/slugify.ts`, `src/atlas/yaml/canon.ts`, `src/components/NavLink.tsx`.

The plan keeps `layerGeometry`, `pinClickIntent` and `saveGate`. Nothing but the old editor uses them, so they
go. Exports left without a user are printed by the script. Some are used inside their own file: then only take
`export` away.

### 4b. Dev server

| Goes                                                            | Stays, and who uses it                                                |
| --------------------------------------------------------------- | --------------------------------------------------------------------- |
| `read`, `vault-scan`, `vault-image-copy`, `save`, `clean-asset` | `vault-folders`: Sync (`src/editor/importApi.ts`)                     |
| `local/sync-map.json`, `local/sync-map/world`                   | `local/editor-settings.json`, `local-write`: Sync's settings          |
| `assets/images` (GET and DELETE)                                | `/atlas/atlas.json` and `search-index.json`: the DM's `/atlas` in dev |
| `publish-check`, `publish-push`                                 | every `/__atlas/v2/` and canvas route                                 |

R-67 says Sync uses `read`. R-65's code doesn't. The plan drops the two `/atlas/*.json` overlays, but R-67 uses
them to show the DM's map, so they stay.

These functions in `vite-plugin-atlas-save.ts` stay: the router, the loopback guard, the build lock,
`handleVaultScanRequest`, `indexVaultImages`, `readVaultImage` (R-65's `v2VaultPort.ts`),
`handleVaultFoldersRequest` and `handleLocalWriteRequest`. `handleSaveRequest` stays until the command-line
Sync has moved.

### 4c. The v1 path: 12 more files, about 3,800 lines

- `scripts/atlas-sync.ts`; `scripts/atlas/`: `fsVaultPort`, `loadWorldConfig`, `migrate-v2`, `runPublishCheck`,
  `runPublishPush`, `snapshot-baseline`, `migrate/` (R-67 adds `worldAssets` to it); `src/atlas/content/v1Model.ts`.
- v1 branches in `loadAtlasModel`, `build/worldSources`, `build/loadBuildModel`, `build-atlas`, `scanRegistry`
  (the legacy pair), `publishPlan`, `playerResolution`, `pinVisibility`, `audit-assets`, `check-fog-safety` and
  `publish-integrity-smoke`.
- `schemas/world.schema.json`, `scripts/atlas/default-world-allowlist.json`, `examples/seed-world`,
  `public/atlas/`, and what R-67 lists: `run-gate` restoring that folder, the defaults in the shape and secrets
  checks, `maps:optimize`, `images:optimize`, `audio:transcode`, `.claude/hooks/block-generated-paths.mjs`.
- npm scripts: `atlas:migrate-v2`, `atlas:snapshot`, and `atlas:sync` unless it is moved. `bin/atlas-snapshot.cmd`.
- Workflows: `atlas-pr-check.yml` and `publish-atlas.yml` leave the v1 chain at the switch (R-67). Check that
  nothing in them names it.
- Docs: `AGENTS.md`, `README.md`, `GLOSSARY.md`, `COMMANDS.md`, and in `docs/`: `CODEBASE_MAP`, `IMPORT_EXPORT`,
  `PRODUCT_SPEC`, `QUICK_START`, `VISIBILITY_AND_PLAYER_SAFETY`, `WORKFLOWS`.

**Move out first:** `projectAssetCredits` with its helpers and the types `WorldConfig`, `RawRoute`,
`DroppedRegion` from `loadWorldConfig` (the v2 build uses them); `V1_CAMPAIGN_ID` and `v1FallbackMap` from
`v1Model` (`loadBuildModel`, `playerResolution`, `check-fog-safety`, `worldSources`). Then delete or rename.

### 4d. Looks old, but stays

| File in `src/atlas/`                                                                                | Who uses it                                  |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `editor/textareaInsert`, `toolbarActions`, `wikilinkAutocomplete`                                   | Note text (R-63)                             |
| `secrets/CharacterKeysPanel`                                                                        | Player keys (R-66). Its old `localFsIo` goes |
| `save/localFsSave`, `save/sourcePathAllowlist`                                                      | Player keys, Sync settings, dev server       |
| `sync/sync`, `sync/vaultPort`, `sync/useSyncSettings`, `sync/hosting`                               | Sync (R-65)                                  |
| `import/` except the files in 4a                                                                    | Sync and Paste notes (R-65)                  |
| `publish/computeAtlasDiff`, `publish/publishTypes`                                                  | Publish (R-64)                               |
| `content/projectEntityForPlayer`, `yaml/worldYamlSerialize`, `fog/fogShape`, `assets/imageEncoding` | The build, the player site or the new editor |

## 5. What the new editor must take over first

1. Every line in section 1 that the owner keeps, secrets first.
2. `atlas:sync`: point it at R-65's `v2VaultPort`, or drop it with the owner's word.
3. The Timeline link (line 33).
4. A way to open the test world. After the switch `/atlas/edit` opens only the live content.

## 6. The steps

Each is one PR and leaves tests and build green. After every step:

```
npm run typecheck:all
npm run lint
npm run gate
npm run build:player -- --outDir ../check-dist
npx tsx scripts/check-no-secrets.ts ../check-dist
```

**Step 0, before the switch or right after.** Settle section 1. Port the tests marked "first" in section 7.
Run the script again and compare with 4a.

**Step 1, the page.** Not before the switch: until then it is the only editor for `content/`.

- `src/App.tsx`: one lazy route, `/atlas/edit`, to `src/editor/EditorPage.tsx`, behind `__INCLUDE_EDITOR__`.
- Delete 4a and its tests. Fix the 12 tests in section 7 that are trimmed.
- `helpers/editorOnlyPaths.ts` and `build/player-import-graph.test.ts`: point them at `src/editor/EditorPage.tsx`.
  Without this the test passes because the file is gone, and proves nothing.
- `check-no-secrets.ts`: take out only `AtlasPlacementEditor`. `eslint.config.js`: the import rule's file list.
  `devRoutes.ts`: the page is `/atlas/edit`.
- Proof: `grep -rn "AtlasPlacementEditor\|placementOverrides" src scripts` finds nothing. Done, see the top.

**Step 2, its server side.** The left column of 4b, `runPublishCheck`, `runPublishPush`, `snapshot-baseline`,
and the command-line Sync's old port once it has moved.

- `/__atlas/save` and the others leave the scan's list by themselves, since it reads `devRoutes.ts`. Every v2
  route must still be in it: `atlas-dev-routes.test.ts` checks that.
- Proof: `npx vitest run src/test/atlas-dev-routes.test.ts src/test/sentinel-scan.test.ts src/test/sync`.

**Step 3, no way back after this.** Only when section 8 says so. The v1 path and the migration (4c), together:
the migration reads v1 with the v1 loader and checks itself with the v1 build.

- Port the tests in section 7 to v2 first, in their own PR.
- Proof: `npm run atlas:publish`, and `npm run atlas:publish:integrity-smoke -- --config atlas.config.json`.
  `dist/` must be the same before and after, apart from time stamps.

**Step 4, leftovers.** Packages, unused exports, docs, `bin/`, `worlds[0]` in `atlasName.ts`, `viewCredits.ts` and
`AtlasViewer.tsx` (the plan wants none), and `scripts/dev/retire-graph.ts`.
Once those hits are gone, set `SCANNED` in `src/test/build/default-world-allowlist.test.ts` to all of `src`, and
allow only the first choice in the forms of the new editor (R-79, `world-7`).

### The trial, 2026-12-23

Steps 1 and 2 were done in this worktree and taken back.

- After deleting 4a, **no product code failed to typecheck**. Every error was in the tests that touch both.
- Typecheck (both), lint of the changed files, and 48 test files passed after the fixes. Two tests needed a new
  text: `sentinel-scan` named an old route, and `local-write` named the old sync map route.
- The player build and the editor build both ran. The scan of the player build was clean. The scan of the editor
  build found the new editor, so it still works.
- 278 files changed: 41,529 lines out, 94 in, not counting one new test.
- The full suite, `npm run gate` and step 3 were not run.
- The trial was made on `phase6-retire`, without the five other branches. The patch will not apply after they
  are merged. Use it as an example.

## 7. Safety tests: what replaces the old cover

**The 12 that are trimmed, not deleted, in step 1:** `accessibility-labels`, `assetCredits-registry`,
`atlas-dm-tools-gate`, `atlas-routes-fog`, `audioAssetUrl`, `build-import-changes`, `fog-shape-area`,
`player-preview-leak-regression`, `publish-check-build-parity`, `sync-any-world`, `sync-safety`,
`world-yaml-leak-rule`.

| Covers only the old path                                                                                                         | What must be there before it goes                                                                                               | When    |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `publish-check-build-parity`: 11 bad vaults                                                                                      | Keep the half that runs the strict build. The trial has it as `strict-build-refusals.test.ts`                                   | first   |
| `publish-check-link-leaks`, `-resolver`, `atlas-publish-check`, `atlas-patch-engine`                                             | The new Publish runs the real build and scans, so there is no second set of rules to compare                                    | step 1  |
| `atlas-dm-tools-gate`, `player-import-graph`                                                                                     | The same tests, on `EditorPage`                                                                                                 | step 1  |
| `projectMapForPlayer`, `filter-entities-for-lens`, part of `EntityPanes`                                                         | `editor-campaigns-areas-fog` ("Seen by") and `editor-preview` (the scanned site)                                                | covered |
| `atlas-save-plugin`, metadata: WebP EXIF and XMP, a turned JPEG or WebP, broken WebP, GIF, too large                             | `editor-v2-routes` has PNG and JPEG only. **Add the rest** for the v2 upload. `jpegMetadata` and `webpMetadata` unit tests stay | first   |
| `jpg-map-metadata-guard`, `map-import-zip`                                                                                       | A v2 test that an upload is refused when metadata survives                                                                      | first   |
| `vault-image-copy`: metadata off a copied picture, no way out through a link or an odd id, no overwrite, the vault never changed | `editor-import-routes` has only the skipped folder. **Add the rest** on `v2VaultPort`                                           | first   |
| `hosting-guard`: no vault picture while public                                                                                   | `editor-import-routes`: refused for both configs                                                                                | covered |
| `useMdImportFlow-*`, `write-failed-not-saved`                                                                                    | `sync-r65`, `editor-import-routes`                                                                                              | covered |
| `sync-safety`                                                                                                                    | Stays. Point it at `v2VaultPort` and the v2 build                                                                               | step 2  |
| `atlas-save-plugin`: paths, conflicts, half-written saves                                                                        | `editor-v2-routes`: paths, conflicts, "together, or neither"                                                                    | covered |
| `build-lock-until-settled`                                                                                                       | A v2 test: a build that outlives its time limit keeps the lock                                                                  | step 2  |
| `keys-allowlist`                                                                                                                 | `editor-v2-routes` and `editor-keys` (R-66)                                                                                     | covered |
| `atlas-dev-routes`, `atlas-dev-request-guard`                                                                                    | Stay. They guard the new routes too                                                                                             | -       |

**Tests of the build and scans that use only v1 content. Port to v2 before step 3:** `artifact-shape`,
`atlas-audio-build-order`, `atlas-build`, `atlas-region-route-strict`, `build-atlas-programmatic`,
`build-failure-writes-nothing`, `check-fog-safety`, `check-player-secrets`, `derived-secret-scan`, `fog-conceals`,
`frontmatter-fail-closed`, `note-reading-parity`, `player-build-resolver-redaction`, `player-frontmatter-scrub`,
`playerFiles`, `preview-matches-build`, `redactBuild`, `rumor-semantics`, `runPublishPush.integration`,
`secrets-fortress`, `timeline-date-label`, `xref-name-variants`.

**Build refusals with no v2 test at all:** exit 3, 5 (a relationship), 6 (an area) and 7 (a route). Port them, or
test that v2 leaves the area or route out. Exit 8, 10 and 22 have v2 tests.

R-67 lets some tests skip themselves once `content/` is v2. They describe v1 content or the v1 loader, and the
fixtures stay, but read them again at the switch so that no cover lapses unseen.

## 8. The migration and the way back

| What                                                        | Keep until                                                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Old editor page and its server side (steps 1 and 2)         | One real publish from v2 was checked on the live site, and the first session of real editing went well |
| `migrate-v2`, `--down`, the v1 loader and v1 build (step 3) | Four weeks of normal use, with at least two real publishes, and a fresh `atlas:backup`                 |
| `public/atlas/`                                             | Step 3. Going back needs it                                                                            |

- Before the first save in the new editor, going back is reverting the switch PR.
- After it, a revert loses what was edited since. `--down` first (R-67) keeps it, but it refuses what v1 can't
  hold: a second campaign, a map inside a map, or settings kept for a note. So `--down` stops being a way back
  the day a second campaign is made. The plan ends the window at the first save.
- After step 1, going back also means reverting step 1. After step 3 there is only git and the backup.

## Provisional calls (for the owner's look)

1. Step 1 waits for the owner's word on section 1. Only lines 1 and 2 are treated as blocking by the plan.
2. Four weeks before step 3. The plan names no number; R-67 says "some weeks".
3. v1 and the migration go in the same step.
4. The 61 mixed tests about old panels go, and 12 are trimmed.
5. The `/atlas/*.json` overlays stay, against the plan, because the DM's `/atlas` uses them.

## Checked

By running: the graph on six branches, and the trial above. By reading: every old panel against the code of the
new editor and the five branches. Not checked: nothing was seen in a browser, and nothing was tried on the
merged branches.
