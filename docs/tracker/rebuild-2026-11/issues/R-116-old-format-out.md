# R-116 Take out the old content format's code

Status: ready-for-human (waits for Isak: step 1 of R-70, then the questions below)
Blocked by: [R-70](R-70-retire-old-editor.md) step 1 (branch `phase6-retire-editor`). PR 3, and PR 6 and later, also wait for R-70's section 8
Size: L, as nine small pull requests
Branch: `old-format-1-proof`, `old-format-2-sync` and so on, one per pull request
Model: Opus

This makes steps 2 to 4 of R-70 ready to build. R-70 has the long lists. Here: what changed since, and the order.
"v1" is the old format, "v2" the new one. File lines below are on `phase6-retire-editor`, 2026-12-25.

## Why

Players should notice nothing. For Isak it means one set of rules for what players may see, not two. A fix can't
land in the wrong half, and there is less code to test. The price: old backups need an older copy of the program.

## What is there today: only for the old format

| What                                                                                                                                                                                                                  | Goes in |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| The v1 half of `scripts/atlas-sync.ts`, and `scripts/atlas/fsVaultPort.ts`                                                                                                                                            | PR 2    |
| Old routes in `scripts/atlas/devRoutes.ts:14-26`, but not `vaultFolders`, `localEditorSettings`, `localWrite`                                                                                                         | PR 3    |
| `scripts/atlas/runPublishCheck.ts`, `runPublishPush.ts`                                                                                                                                                               | PR 3    |
| `loadSyncMapFile`, `saveWorldSyncMap` (`src/atlas/sync/useSyncSettings.ts:51,65`); `localFsIo` in `CharacterKeysPanel`                                                                                                | PR 3    |
| `scripts/atlas/migrate-v2.ts`, `migrate/`, `loadWorldConfig.ts`, `src/atlas/content/v1Model.ts`                                                                                                                       | PR 6    |
| v1 branches: `loadAtlasModel`, `build/loadBuildModel.ts:72-89`, `build/worldSources.ts:85,102`, `playerResolution.ts:132`, `scanRegistry.ts:248`, `publishPlan.ts:147-153`, `check-fog-safety.ts:195`, `audit-assets` | PR 6    |
| `snapshot-baseline.ts`, `atlas:snapshot`, `atlas:migrate-v2`, `bin/atlas-snapshot.cmd`                                                                                                                                | PR 6    |
| `schemas/world.schema.json`, `examples/seed-world` (also in `backup.ts:64`), and the tests of both and of the v1 loader                                                                                               | PR 6    |
| `public/atlas/` (31 files in git) and the "legacy" scan pair                                                                                                                                                          | PR 7    |
| `!isV2` branches in `src/pages/AtlasViewer.tsx`, `worlds[0]` in `atlasName.ts:5` and `viewCredits.ts:25`                                                                                                              | PR 8    |

**Different from R-70:** `snapshot-baseline` can't go in step 2. The v1 publish still runs it (`publishPlan.ts:149`).
It goes with that branch in PR 6.

## Looks old, but is needed

- `atlas:sync`: on v2 it runs `syncV2Cli.ts`. That file takes `readLocalAtlasJson` from `fsVaultPort` (line 21). Move that function first.
- `handleVaultScanRequest`, `indexVaultImages`, `readVaultImage`: `v2VaultPort.ts` uses them. Only the routes go.
- `projectAssetCredits` (`loadWorldConfig.ts:66`): the v2 build uses it (`build-atlas.ts:51`). It also needs the types `RawRoute`, `WorldConfig`, `DroppedRegion`. Move them to files of their own.
- `schemaVersion.ts`: `atlasGuard.ts:14`, on the player site, reads its highest version. Keep `readSchemaVersion` too, so that old content gets a clear message.
- `publishScan.ts`, `gitFailure.ts`, `computeAtlasDiff`, `worldYamlSerialize`: the new editor or its Publish uses them.
- `localFsSave.ts`: its types are used by Sync and Player keys. Only the part that calls `/__atlas/save` goes.
- Fixtures `atlas-build`, `atlas-resolver-site` and `sentinel-vault` are v1, but guard safety scans. Port, don't drop.
- `publish-integrity-smoke.ts` writes a v1 project (line 271) and uses `atlas-build`. Port it as well.
- `derived-secret-scan`, `check-fog-safety`, `check-player-secrets`, `playerFiles`, `artifact-shape`: these stay. [R-92](R-92-safety-tests-on-v2.md), "Known limits", says which blocks may go. This corrects section 7 of R-70.
- **Old backups.** `backup.ts:276-294` tells Isak to run `atlas:migrate-v2` on a backup from before the switch. After PR 6 that command is gone, so those words must change in the same PR.

## The design

**The way back.** Before PR 6, tag the last commit that reads v1: `archive/last-v1-reader`. The restore text then
says: get that version, install it in another folder, run the migration there, copy the result back. Try it once.

**The proof, "same site".** Two builds are never the same byte for byte, even of the same code: `version` and
`publishedAt` hold the time (`build-atlas.ts:1852-1854`), and locked secrets get a random salt
(`secretCrypto.ts:61`). So PR 1 adds `scripts/dev/same-site.ts <before> <after>`. It compares the list of files and
every byte, and allows only: those two times, the locked text of a secret (opened with the keys and compared), and
the service worker's hash of a file that differs for those reasons. Anything else fails, with file names only.
`migrate/compareOutputs.ts` has `compareSecrets` (line 372): move that part, since the rest goes.

**Out of scope:** new features, a new look, the test world's content, old tickets, `docs/archive/`. ADRs stay as history.

## Steps, one pull request each

1. **Proof.** `same-site.ts` with tests: a changed letter, a missing file and a changed secret each fail. Two builds of the same commit pass. Change nothing else.
2. **Sync.** Move `readLocalAtlasJson`. Drop the v1 half and `fsVaultPort`. Point `sync-safety` at `v2VaultPort`.
3. **Old server routes.** Take out the routes, their handlers and the old publish pair. Keep every v2 route in the scan's list.
4. **Move out and port.** Move the shared code above. Port the v1 fixtures and tests to v2. Break each ported rule once and see its test go red. No product behaviour changes. This is the largest one; split it by test area.
5. **Way back.** Make the tag, try it with the `migrate-v2-site` fixture, and write the steps in the guide.
6. **The old reader.** The loader, the migration and all v1 branches in `scripts/`, together. Old content stops with a message that names the tag. The restore text changes here too.
7. **`public/atlas/`.** Also the legacy pair, the restore in `run-gate.ts:34`, the defaults of the scans, the path in `backupPaths` (`backup.ts:62`), and the hook. The test world has no Pages campaign, so its publish still builds that plain site (`publishPlan.ts:211`): change that first.
8. **Player site code.** The branches in `src/`. The only step where the site's own script is meant to change.
9. **Leftovers.** Packages, unused exports, `retire-graph.ts`, and `AGENTS.md`, `COMMANDS.md`, `README.md`, `GLOSSARY.md`, `CODEBASE_MAP`, `IMPORT_EXPORT`, `VISIBILITY_AND_PLAYER_SAFETY`, `WORKFLOWS`.

## How to test it

- Before each PR, run `npm run atlas:publish` on its base and copy `dist/` and `dist-campaigns/` outside the repo. Do the same on the branch, with the same content and packages, then run `same-site.ts` on both.
- PRs 1 to 7 and 9 must pass. If a script or style file differs, find out why. Tailwind reads source files for class names, so deleting editor code might change the style file (a guess).
- PR 8 can't be the same byte for byte. There `atlas/` must be the same, and a browser look at every kind of page, on a phone size too, must show no change.
- Each PR: `npm run gate`, and `retire-graph.ts` with the deleted files as `--cut`. PR 6 and 7 also: `npm run atlas:publish:integrity-smoke -- --config atlas.config.json`, and a backup made and restored.

## Done when

- A search for `loadWorldConfig`, `v1Model`, `migrate-v2` and `public/atlas` in `src` and `scripts` finds only the message about old content.
- Every PR has its `same-site` result in the text, and no safety rule lost its test.

## Questions for Isak

1. Is it fine that a backup from before the switch needs the tagged old version? Recommended: yes.
2. When may PR 6 start? Recommended: R-70's rule, four weeks of normal use and two real publishes. PRs 1, 2, 4 and 5 can go sooner. PR 3 waits for one real publish and a good first session: after it, reverting step 1 alone no longer brings the old editor back.
3. Keep `atlas:sync` on the command line? Recommended: yes, it already works on v2 and costs little.

## Checked

By search and reading on `phase6-retire-editor`: the imports, routes, branches and lines named here. Not run: any
build, test or `retire-graph.ts`. Guesses: the sizes, the Tailwind effect, and that nothing else differs between two builds.
