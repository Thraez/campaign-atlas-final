# Codebase Map — campaign-atlas-final

> **Purpose:** a navigation aid for humans and AI agents. It answers "where does X
> live and what must I not break?" so you can jump straight to the right file
> instead of re-deriving the architecture every session.
>
> **How to use it:** skim [Cross-cutting invariants](#cross-cutting-invariants)
> first — those are the rules that, if broken anywhere, break the whole product.
> Then jump to the subsystem you're touching. Each subsystem lists its key files
> (with the important exports), where execution enters, the traps, and the tests
> that cover it.
>
> **This is a map, not the source of truth.** Code wins on conflict. If a path or
> export here is wrong, fix the code first, then fix this line. Design rationale
> lives in [`docs/adr/`](adr/); build contracts live in the `scripts/`
> scan scripts.
>
> _Last verified: 2026-07-09 against branch `fix/audit-cleanup` (tip `020261b8`)._

---

## 30-second orientation

A D&D world atlas. The DM writes lore as **Obsidian markdown** (YAML frontmatter +
body); `_atlas/atlas.yaml`, a `world.yaml` per world and a file per campaign describe the
ocean, maps, pins, areas, routes, sound and fog. A **build pipeline**
compiles that vault into two JSON artifacts (`atlas.json` + `search-index.json`),
which a **React + react-leaflet** app renders. The app ships in **two modes** from
one codebase:

- **Player build** — safety-gated static site. DM-only content is stripped, fog is
  baked into images, the editor is tree-shaken out. This is what gets published.
- **DM build / dev** — full content plus the **editor** (`src/editor/`), backed by
  **dev-only local routes** that write edits back to `content/` on disk.

```
content/_atlas/*.yaml ─────────────┐
content/<world>/_atlas/world.yaml ─┤
content/<world>/**/*.md ───────────┤
                                   ├─▶ scripts/build-atlas.ts ─▶ .atlas-campaigns/<id>/atlas/
                                   │     per campaign:             (atlas.json, search index,
                                   │     filter by visibility →     images, sounds)
                                   │     strip DM → resolve             │
                                   │     links → redact fog             ▼
                                   │                     dist-campaigns/<id>/  ─▶ scans ─▶ dist/
                                   └── the editor writes back via /__atlas/v2/* (dev only)
```

The whole product is one promise: **players never see DM secrets.** Almost every
invariant below exists to keep that promise.

---

## Cross-cutting invariants

Read these before editing anything. They span subsystems and are enforced by tests.

| #   | Invariant                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Where it's anchored                                                                                                                              |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **Visibility has one vocabulary.** `EntityVisibility = player \| dm \| hidden \| rumor`. `player`+`rumor` ship; `dm`+`hidden` don't. Every gate imports from one file — never hardcode the strings.                                                                                                                                                                                                                                                                              | [`src/atlas/content/visibility.ts`](../src/atlas/content/visibility.ts); `scripts/atlas/visibility.ts` is a re-export shim, never a redefinition |
| 2   | **Generated artifacts are never hand-edited.** `.atlas-campaigns/`, `dist-campaigns/`, `public/atlas/*.json`, `.local-atlas/`, `dist/`, `dist-ssr/`, `*.fog.png` are build outputs. Edit source + rebuild. A pre-tool hook enforces this.                                                                                                                                                                                                                                        | build pipeline output                                                                                                                            |
| 3   | **Coordinate flip at the Leaflet boundary.** Atlas space is `[x, y]` top-left origin. Leaflet `CRS.Simple` is lat-up. Conversion is always `lat = mapHeight − y`, `lng = x`. Miss it in one place and pins/clicks land wrong.                                                                                                                                                                                                                                                    | `src/atlas/map/`, viewer + every editor layer, `mapClickToAtlasCoord`                                                                            |
| 4   | **The editor is build-time gated.** `__INCLUDE_EDITOR__` (a Vite `define`) is `false` in player builds, so `lazy(() => import(...Editor))` becomes dead code and tree-shakes out. Never import editor modules from a player entry point.                                                                                                                                                                                                                                         | [`vite.config.ts`](../vite.config.ts), [`src/App.tsx`](../src/App.tsx)                                                                           |
| 5   | **The save endpoint is loopback-only and dev-only.** `apply: "serve"` keeps `/__atlas/*` out of prod bundles; `rejectNonLoopback` 403s any non-loopback request; writes additionally require a present, loopback `Origin`.                                                                                                                                                                                                                                                       | [`scripts/vite-plugin-atlas-save.ts`](../scripts/vite-plugin-atlas-save.ts)                                                                      |
| 6   | **Build-time and runtime share byte-identical core logic.** `slugify`, wikilink parsing and the visibility vocab live in `src/` and are re-exported by `scripts/atlas/` shims; parity tests lock them. DM markup (`%%`, `:::dm`, `{{secret:`) has no shim: the build and every scan import `src/atlas/content/dmMarkup.ts`, and one fixture table tests strip and detect together.                                                                                               | `scripts/atlas/*.ts` shims + `src/test/content/*-parity.test.ts`; `src/test/content/dmMarkup.test.ts`                                            |
| 7   | **The test suite must be sharded.** A single `vitest run` OOMs the coordinator (~4 GB) on ~151 files. Always run `npm run test:ci` (all four shards in turn; shard flags in `scripts/dev/shardOutcome.ts`, pool and worker cap in `vitest.config.ts`) and require all green. A lone shard can exit non-zero on a worker↔coordinator RPC timeout under load even with every test passing — `npm run test:ci` re-runs such a shard once by itself (`scripts/dev/shardOutcome.ts`). | `vitest.config.ts`, `scripts/dev/run-sharded-tests.ts`                                                                                           |
| 8   | **Player builds must be scanned before they ship.** `npm run atlas:publish` chains the build with secret/derived/image/fog/shape scans. CI (`.github/workflows/atlas-pr-check.yml`) re-runs the player build + scans on dispatch.                                                                                                                                                                                                                                                | `scripts/check-*.ts`, `scripts/atlas/publish-orchestrator.ts`                                                                                    |

---

## Directory geography

| Path                                                                                               | What lives here                                                                                                                     |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `content/<world>/`                                                                                 | The atlas's notes (`.md`), `_atlas/world.yaml`, and its pictures and sounds in `_atlas/`. **Source of truth.**                      |
| `scripts/build-atlas.ts`                                                                           | Build orchestrator (`buildAtlas` in memory, `writeBuildOutput` writes, `runBuild` both).                                            |
| `scripts/atlas/`                                                                                   | Build helpers (frontmatter, world config, fog redaction, asset validation) + `src/` re-export shims + publish/backup/audit tooling. |
| `scripts/check-*.ts`                                                                               | Post-build safety scans (secrets, derived secrets, image privacy, fog safety, artifact shape).                                      |
| `scripts/vite-plugin-atlas-save.ts`                                                                | Dev-only save endpoint (`/__atlas/*`).                                                                                              |
| `src/atlas/content/`                                                                               | The data model + load boundary + content transforms (schema, loader, guards, markdown, wikilinks, DM-strip, projection).            |
| `src/atlas/{search,map,pins,entity,categories,profiles}/`                                          | Viewer-side domains.                                                                                                                |
| `src/atlas/{editor,fog,regions,routes}/`, `useMapLayers.ts`, `layerGeometry.ts`, `useUndoStack.ts` | Editor-side domains.                                                                                                                |
| `src/atlas/save/`                                                                                  | Save client + path allowlist (shared client/server).                                                                                |
| `src/pages/`                                                                                       | Route-level screens (`AtlasViewer`, `AtlasPlacementEditor`, `AtlasBrowse`, `AtlasTimeline`).                                        |
| `src/components/ui/`                                                                               | shadcn/Radix wrappers (styling only, no business logic).                                                                            |
| `src/hooks/`, `src/lib/`                                                                           | Cross-cutting hooks + the logger seam.                                                                                              |
| `src/test/`                                                                                        | ~151 test files, subdivided to mirror feature areas; `fixtures/` holds test vaults.                                                 |

---

## Subsystems

### 1. Build pipeline — `scripts/build-atlas.ts`

Turns the vault into `atlas.json` + `search-index.json`. Two-pass: **PASS 1** parses
every file (incl. DM) to build a cross-reference index for spoiler-leak detection;
**PASS 2** builds entities and filters by visibility.

| File                                   | Role                                                                                                                                   | Key exports                                                                                                                |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `scripts/build-atlas.ts`               | Orchestrator; parse → filter → project → resolve links → redact fog; writes only via `writeBuildOutput`, and nothing when a gate fails | `buildAtlas`, `runBuild`, `writeBuildOutput`, `formatBuildReport`, `parseFlags`, `BuildFlags`, `BuildResult`, `BuildError` |
| `scripts/atlas/parseFrontmatter.ts`    | Typed atlas fields on top of `readNote` (no gray-matter)                                                                               | `parseFrontmatter`, `parseNoteFields`, `AtlasFrontmatter`, `ParsedFile`                                                    |
| `scripts/atlas/readContentFiles.ts`    | Read every file under the content folder for `scanContentFolder` (node fs)                                                             | `readContentFiles`                                                                                                         |
| `scripts/atlas/loadWorldConfig.ts`     | Parse `world.yaml` (maps/regions/routes/fog/calendar), migrate, validate                                                               | `loadWorldConfig`, `WorldConfig`, `WorldConfigError`                                                                       |
| `scripts/atlas/validateAsset.ts`       | Path/extension/existence/size-budget checks for images                                                                                 | `validateAsset`, `isExternalAssetUrl`, `ASSET_SIZE_BUDGET_BYTES`                                                           |
| `scripts/atlas/redactFogMap.ts`        | Bake feathered fog alpha mask into layer PNGs (sharp)                                                                                  | `redactLayer`, `FogRedactionError`                                                                                         |
| `scripts/atlas/schemaVersion.ts`       | Detect/validate/migrate `world.yaml` schema version                                                                                    | `resolveAndMigrate`, `CURRENT_ATLAS_SCHEMA_VERSION`                                                                        |
| `scripts/atlas/calendarDate.ts`        | `YYYY-MM-DD` → sortable int via world calendar                                                                                         | `parseAtlasDate`                                                                                                           |
| `scripts/atlas/build/campaignStore.ts` | v2 player store per campaign (R-17): `.atlas-campaigns/<id>/atlas/` with copied assets, and `must-not-ship.json` beside it             | `writeCampaignStore`, `planMapImages`, `campaignStoreDir`, `mustNotShipPath`, `readMustNotShip`                            |
| `src/atlas/profiles/profileBuild.ts`   | Strip `profile.dm`, filter relationships by visibility + detect leaks                                                                  | `stripDmProfile`, `filterRelationshipsForPlayer`, `compactProfile`                                                         |

**Entry:** `runBuild(flags, root)` (programmatic, used by the save endpoint — never calls
`process.exit`, returns `{ ok, exitCode }`); CLI via `npm run atlas:build` (+`--player --strict`).
`buildAtlas(root, flags)` returns `{ project, searchIndex, report, assets }` and touches no file;
`writeBuildOutput` writes the fog masks, hashed audio, audio manifest, then the two JSON files.

**Traps:** wikilink _display text_ is the main leak vector — a public note linking a
secret entity is redacted to `…`; unbalanced `%%`/`:::dm` delimiters are a hard build
error; invalid `visibility` values coerce to `dm` (fail-safe); player mode writes to
`.atlas-campaigns/<id>/atlas/` (DM builds go to `.local-atlas/`; both are gitignored).

**Tests:** `src/test/atlas-build.test.ts`, `build-atlas-programmatic.test.ts`,
`build-full-world-yaml.test.ts`, `atlas-parser*.test.ts`, `atlas-region-route-strict.test.ts`,
`src/test/content/*-parity.test.ts`, `content/dmMarkup.test.ts`, `build-failure-writes-nothing.test.ts`,
`content/preview-matches-build.test.ts`, `build-atlas-cli.test.ts` (the one test that spawns the CLI).

---

### 2. Safety scans — `scripts/check-*.ts` + `scripts/atlas/publish-*`

The gate between "built" and "shipped." Eight scanners + an asset audit, run in parallel
by the orchestrator; a fault-injection smoke test proves each scan still catches its
target fault.

| File                                       | Role                                                                                    | Exit codes                   |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ---------------------------- |
| `scripts/check-no-secrets.ts`              | Sentinel-string + editor-fingerprint leak scan of artifacts                             | 8 / 9 / 10                   |
| `scripts/check-derived-secrets.ts`         | Derives secret names from DM/hidden vault entities, scans artifacts for them            | 12                           |
| `scripts/check-image-privacy.ts`           | EXIF/IPTC/XMP metadata + secret-name-in-filename scan (sharp)                           | 13                           |
| `scripts/check-fog-safety.ts`              | Re-verifies player fog vs source geometry; refuses to certify when source unverifiable  | 13–16, **17 = unverifiable** |
| `scripts/check-artifact-shape.ts`          | Structural gate on `atlas.json` (no `sourcePath`/`profile.dm`/unstripped `%%`)          | 11                           |
| `scripts/check-vault-content.ts`           | Public hosting: vault notes (marker, map, vault hash) or symlinks in `content/`         | 19                           |
| `scripts/atlas/publish-orchestrator.ts`    | Runs all scans in parallel; fails if any non-zero                                       | 0 / 1                        |
| `scripts/atlas/publish-integrity-smoke.ts` | Clean/dirty variant pairs prove each scan still rejects faults                          | 0 / 1                        |
| `scripts/atlas/snapshot-baseline.ts`       | Copies `atlas.json` → `.last-published.json` for the editor's "since last publish" diff | never fails                  |
| `scripts/atlas/audit-assets.ts`            | Size/orphan/broken-ref asset inventory                                                  | 13 on size errors            |
| `scripts/atlas/backup.ts`                  | Portable vault snapshot zip                                                             | —                            |

**Entry:** `npm run atlas:publish` (snapshot → player build → vite build → orchestrator).
Individual scans take a build-output dir arg.

**Traps:** exit codes encode fault class (code `1` is reserved for bad invocation);
scans are read-only so parallel reads are safe, but the vite build must be fully
complete first; the smoke test pins to committed fixtures, so removing fixture secrets
breaks it by design.

**Tests:** `src/test/sentinel-scan.test.ts`, `derived-secret-scan.test.ts`,
`scanner-unreadable-skips.test.ts`, plus the smoke harness itself.

---

### 3. Dev save endpoint + editor gating — `scripts/vite-plugin-atlas-save.ts`

Persists editor changes to disk in dev, with access control, conflict detection,
atomic writes, backups, and optional in-process rebuild.

| File                                    | Role                                                                                                                                                                                                                                                                   | Key exports                                                                                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/vite-plugin-atlas-save.ts`     | The plugin: one route table (`DEV_ROUTES`) for every dev endpoint and the DM-atlas overlay; `createDevRouter` applies the loopback gate, build lock, body cap and JSON parsing once                                                                                    | `atlasSavePlugin`, `DEV_ROUTES`, `createDevRouter`, `handleSaveRequest`, `handleCleanAssetRequest`, `isAllowedDevRequest`, `rejectNonLoopback` |
| `scripts/atlas/devRoutes.ts`            | The `/__atlas/*` path list, shared by the route table and the player-bundle fingerprints in `check-no-secrets.ts`                                                                                                                                                      | `DEV_API_PATHS`, `DEV_API_PREFIX`                                                                                                              |
| `src/atlas/save/sourcePathAllowlist.ts` | Single source of truth for writable paths (shared client+server)                                                                                                                                                                                                       | `isWritableSourcePath`, `isWritableAssetPath`                                                                                                  |
| `src/atlas/save/localFsSave.ts`         | Browser client: validate → POST → typed errors                                                                                                                                                                                                                         | `saveAtlasPatchToLocalFs`, `ConflictError`, `SaveBusyError`, `hashContent`                                                                     |
| `src/atlas/save/planUnifiedSave.ts`     | Unified Save batch: file changes, or a refusal (e.g. an upload with no bytes). Pure apart from the injected entity reader (`fetchFn`) and the `buildContent` callback                                                                                                  | `planUnifiedSave`                                                                                                                              |
| `src/atlas/save/buildSaveBatch.ts`      | Pure world.yaml and asset-binary builders for the Save batch                                                                                                                                                                                                           | `buildWorldYamlContent`, `buildAssetBinaryChanges`, `uploadsMissingBytes`                                                                      |
| `src/atlas/assets/mapLayerTarget.ts`    | Old editor (v1): one owner of map file naming under `public/atlas/assets/maps/`, for editor uploads, the Save batch and the Map Import Wizard; keeps the extension (maps stay lossless, so not `imageEncoding.ts`); typed paths outside maps/ fall back to the default | `mapLayerTargetPath`, `defaultMapLayerTargetPath`, `isMapAssetPath`, `safeFilename`, `defaultTargetPath`                                       |
| `vite.config.ts`                        | Defines `__INCLUDE_EDITOR__`; registers the plugin `apply: "serve"`                                                                                                                                                                                                    | —                                                                                                                                              |
| `src/App.tsx`                           | Conditionally lazy-mounts the editor route behind `__INCLUDE_EDITOR__` + `isDmToolsEnabled()`                                                                                                                                                                          | —                                                                                                                                              |
| `src/atlas/dmTools.ts`                  | Runtime DM-tools gate (`VITE_ENABLE_DM_TOOLS`, defaults ON in dev)                                                                                                                                                                                                     | `isDmToolsEnabled`                                                                                                                             |

**Access control (defense in depth):** `rejectNonLoopback` 403s any request whose
`Host` isn't loopback or whose peer isn't loopback; writes additionally require a
present loopback `Origin`. The router runs it for every `/__atlas/*` request. The
DM overlays of `/atlas/atlas.json` and `/atlas/search-index.json` build the DM atlas
again when the content is newer (`scripts/atlas/dmAtlas.ts`). On v2 content another
computer gets 403 for every address, `--host` or not: players on the network get
`npm run preview -- --host`. On v1 content a refused overlay falls through to the
player file in `public/atlas/`.

**Conflict model:** `baseHash` = `sha256:` of content-at-load. `null` = create-only,
`sha256:…` = update-only-if-match. It prevents silent overwrites but is not a lock
(a single `saveInFlight` boolean serializes saves; overlapping → 423).

**Traps:** `runBuild()` runs in the dev server's event loop (timeout via `Promise.race`,
doesn't abort); `__INCLUDE_EDITOR__` checks must be static for tree-shaking; asset
create-only skips 409 when bytes are identical (survives the localStorage replay loop).

**Tests:** `src/test/atlas-save-plugin.test.ts`, `atlas-dev-request-guard.test.ts`,
`local-fs-save.test.ts`, `atlas-dm-tools-gate.test.tsx`.

---

### 4. Viewer (player-facing) — `src/pages/AtlasViewer.tsx`

Leaflet map + searchable entities + detail panels + deep-linkable viewport.

| File                                 | Role                                                                                                                                       | Key exports                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/pages/AtlasViewer.tsx`          | Orchestrates map, search, panels, URL sync                                                                                                 | `AtlasViewer`, `MapController`, `ViewSyncController`                                     |
| `src/atlas/map/WrappedWorld.tsx`     | One memoised copy of the world (layers, regions, routes, grid, pins), shifted for wrapping maps; player-safe                               | `WrappedWorld`                                                                           |
| `src/atlas/map/PlacementMarkers.tsx` | Pin markers (one memoised `PinMarker` each) and the label decisions, cached per placement list and zoom; player-safe                       | `PlacementMarkers`                                                                       |
| `src/atlas/map/pinIcon.ts`           | Pin `L.DivIcon`, cached by style and state so unchanged pins never get `setIcon`; player-safe                                              | `pinIcon`                                                                                |
| `src/atlas/search/SearchPalette.tsx` | Cmd/Ctrl-K modal search (filters, ranking, keyboard nav) — **no Leaflet dep, unit-tested in isolation**                                    | `SearchPalette`, `useRecentlyRevealedIds`                                                |
| `src/atlas/search/search.ts`         | The one search: query parsing (quoted phrases), matching and ranking for the palette, Browse and Timeline; body text shared with the build | `compileQuery`, `searchMatches`, `searchEntries`, `entityMatchesQuery`, `searchBodyText` |
| `src/atlas/search/snippet.ts`        | Pure 140-char match snippet with `<mark>`                                                                                                  | `snippet`                                                                                |
| `src/atlas/map/geometry.ts`          | Pure map-space geometry (route distance, travel time, grid lines) — type-only Leaflet import                                               | `routeDistancePx`, `formatTravelTime`, `gridLines`                                       |
| `src/atlas/map/featureShapes.tsx`    | Region and route drawing (style, fill, tooltip) shared by the viewer and the editor layers; player-safe                                    | `RegionShape`, `RouteShape`                                                              |
| `src/atlas/map/featureStyle.ts`      | Region/route Leaflet path options, default colours and opacity, route tooltip text; player-safe                                            | `regionPathOptions`, `routePathOptions`, `DEFAULT_REGION_COLOR`                          |
| `src/atlas/map/whenMapHasSize.ts`    | Runs a fly/setView/fitBounds once the map has a size (a hidden map projects to NaN); player-safe                                           | `whenMapHasSize`                                                                         |
| `src/atlas/entity/EntityPanel.tsx`   | Entity detail (desktop aside / mobile sheet), notes, handout export                                                                        | `EntityPanel`, `NotesPanel`                                                              |
| `src/atlas/pins/presets.ts`          | Entity-type → pin visual preset registry                                                                                                   | `PIN_PRESETS`, `PinPreset`                                                               |
| `src/atlas/pins/labelLayout.ts`      | Which pin names stand on the map: they give way to each other, the most important first                                                    | `placeLabels`                                                                            |

**Entry:** page load fetches `atlas.json` + `search-index.json`, parses the deep-link
URL; `MapContainer` (react-leaflet) with flat CRS; Cmd/Ctrl-K opens search.

**Traps:** the `lat = mapHeight − y` flip is everywhere a coordinate crosses into
Leaflet; the pin layer only stays cheap while the page's props to
`WrappedWorld` stay the same objects (memoised data, `useCallback` handlers);
a new handler or `placements` array per render re-renders every pin. Label
collision is decided once per zoom from projected pixels (pan-invariant).
react-leaflet fixes a Tooltip's `permanent` option at creation, so a label
mounted as hover-only stays that way when a zoom would make it permanent; `SearchPalette` is controlled (query state lives in the page) and
`useRecentlyRevealedIds` reads the ids-only `atlas/revealed.json` (written and committed by
publish, `scripts/atlas/revealed.ts`) and silently no-ops if it is absent or malformed.

**Tests:** `src/test/search/SearchPalette.test.tsx`, `search/one-search-across-pages.test.tsx`,
`search/entityMatchesQuery.test.ts`, `content/loader.test.ts`, `phrase-search.test.ts`,
`atlas-viewer-snippet.test.ts`, `atlas/map-geometry.test.ts`, `entity/EntityPanel.test.tsx`,
`map/pinLayer.test.tsx`, `map/pinLabels.test.tsx`; bench: `PIN_BENCH=1 vitest run src/test/map/pinLayer.bench`.

---

### 5. Editor (DM-facing) — `src/pages/AtlasPlacementEditor.tsx`

Place entities on maps; author regions/routes/fog/layers; undo everything. The page is
large (~2.7k lines) but delegates to focused, testable modules.

| File                                                                    | Role                                                                           | Key exports                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `src/pages/AtlasPlacementEditor.tsx`                                    | Orchestrator: overrides, draft hooks, layer editor, save gate, tab render      | `AtlasPlacementEditor`                                                      |
| `src/atlas/editor/placementOverrides.ts`                                | Pure localStorage override store (v1→v3 migration), key `${mapId}:${entityId}` | `loadOverrides`, `persistOverrides`, `finishLegacyMigration`, `overrideKey` |
| `src/atlas/useMapLayers.ts`                                             | Layer CRUD hook + **durable per-layer lock** (`stripLockedGeometry`)           | `useMapLayers`, `LocalLayer`                                                |
| `src/atlas/layerGeometry.ts`                                            | Pure corner-resize math (default / center-anchored / aspect-locked)            | `resizeFromCornerDrag`, `clampLayerToCanvas`                                |
| `src/atlas/MapLayerEditableOverlay.tsx`                                 | Draggable/resizable image overlay (body drag, corner handles, Esc cancel)      | `MapLayerEditableOverlay`                                                   |
| `src/atlas/fog/useFogDraft.ts`                                          | Fog draft state (reveals/conceals as polygons)                                 | `useFogDraft`, `FogDraftAPI`                                                |
| `src/atlas/regions/useRegionDraft.ts`                                   | Region draft state (canon + edits merged)                                      | `useRegionDraft`, `RegionDraftAPI`                                          |
| `src/atlas/routes/useRouteDraft.ts`                                     | Route draft state + waypoint resolution (coords or entity refs)                | `useRouteDraft`, `RouteDraftAPI`                                            |
| `src/atlas/{fog,regions,routes}/*Layer.tsx`                             | react-leaflet visual layers (z-ordered base→regions→routes→fog→pins)           | `FogLayer`, `RegionLayer`, `RouteLayer`                                     |
| `src/atlas/tabs/{FogTab,RegionsTab,RoutesTab}.tsx`, `MapLayerPanel.tsx` | Tab UIs                                                                        | —                                                                           |
| `src/atlas/editor/saveGate.ts` + `dirtyPlacements.ts`                   | Pure save pre-flight (dirty filter, empty gate)                                | `buildSavePlan`, `filterDirtyPlacements`                                    |
| `src/atlas/editor/{pinClickIntent,entityCloseIntent}.ts`                | Pure click/intent resolvers                                                    | `resolvePinClickIntent`, `resolveEntityCloseIntent`                         |
| `src/atlas/map/mapClickCoord.ts`                                        | Pure map-click resolver (shared with the viewer's ruler)                       | `mapClickToAtlasCoord`                                                      |
| `src/atlas/useUndoStack.ts` + `session/useEditorSession.ts`             | Central snapshot undo/redo + session status                                    | `useUndoStack`, `useEditorSession`                                          |

**Entry:** router mounts the page (behind the editor gate); map/layer/draw clicks
funnel through the pure resolvers → mutate override/draft → push undo; Save →
`buildSavePlan` → diff preview → `/__atlas/save`.

**Traps:** v1 overrides (no mapId) park under `__legacy__:` until the default map is
known, then `finishLegacyMigration` rewrites keys; `mutateOverride` needs a baseline for
nudge/label/pin and no-ops without one; locked layers still allow rename but reject
geometry edits; undo captures full-state snapshots so it works _across_ a save.

**Tests:** `src/test/editor/placementOverrides.test.ts`, `placement-save-integration.test.tsx`,
`atlas/resize-from-corner-drag.test.ts`, `atlas/map-layer-panel-lock.test.tsx`,
`use-map-layers-undo.test.tsx`, `save-boundary-undo.test.tsx`, `use-draft-undo.test.tsx`.

---

### 6. Data model + load boundary — `src/atlas/content/`

The schema every layer agrees on, plus runtime validation at the fetch boundary and the
player projection that the build and the editor preview share.

| File                                                                      | Role                                                                                                                                                     | Key exports                                                                                                                          |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `src/atlas/content/schema.ts`                                             | All atlas types                                                                                                                                          | `AtlasProject`, `Entity`, `MapDocument`, `MapPlacement`, `Region`, `Route`, `FogOverlay`, `Point`, `EntityVisibility`                |
| `src/atlas/content/visibility.ts`                                         | **Single source** for visibility vocab + guards                                                                                                          | `ALL_VISIBILITY`, `VISIBILITY_MENU_ORDER`, `PLAYER_VISIBLE_VISIBILITY`, `isPlayerVisible`, `isSecretVisibility`, `isValidVisibility` |
| `src/atlas/content/readNote.ts`                                           | **One note reader** (browser-safe): title, id, type, aliases, visibility (ADR-0001), secret flag. Build, Staging, merge and the derived scan all call it | `readNote`, `Note`                                                                                                                   |
| `src/atlas/content/frontmatter.ts`                                        | YAML frontmatter parse/serialize (js-yaml, browser-safe); a malformed closing fence throws. `src/atlas/import/frontmatter.ts` re-exports it              | `parseFrontmatter`, `stringifyFrontmatter`                                                                                           |
| `src/atlas/content/scanContentFolder.ts`                                  | The build's include/exclude scan over read files; returns read and excluded notes (build + derived scan)                                                 | `scanContentFolder`, `ContentFile`, `ContentScan`                                                                                    |
| `src/atlas/content/loader.ts`                                             | Fetch `atlas.json` / `search-index.json`                                                                                                                 | `loadAtlasContent`, `loadSearchIndex`, `SearchIndexEntry`                                                                            |
| `src/atlas/content/atlasGuard.ts`                                         | Validate artifacts at the boundary; actionable errors                                                                                                    | `parseAtlasProject`, `parseSearchIndex`                                                                                              |
| `src/atlas/content/slugify.ts`                                            | Stable entity IDs + disambiguation                                                                                                                       | `slugify`, `uniqueId`                                                                                                                |
| `src/atlas/content/projectEntityForPlayer.ts`                             | The one player projection: build and editor preview                                                                                                      | `projectEntityForPlayer`, `projectEntityWithReport`, `createProjectionContext` (build), `buildProjectionContext` (preview)           |
| `src/atlas/content/projectMapForPlayer.ts`                                | Filter placements/regions/routes by visibility + fog                                                                                                     | `projectMapForPlayer`                                                                                                                |
| `src/atlas/content/{parseWikilinks,renderEntityMarkdown,markdownCore}.ts` | Content transforms (shared with build)                                                                                                                   | `tokenizeWikilinks`, `renderEntityMarkdown`, `markdownToHtml`                                                                        |
| `src/atlas/content/dmMarkup.ts`                                           | DM markup: the one owner of `%%`, `:::dm` and `{{secret:`, for the build, the scans and the editor                                                       | `stripDmBlocks`, `stripDmFromShippingString`, `findDmMarkup`, `secretMarkerIds`                                                      |
| `src/atlas/schemas/imports.ts`                                            | Zod schemas at editor boundaries (localStorage overrides, legacy import)                                                                                 | `overridesSchema`, `safeParseInput`                                                                                                  |

**Traps:** visibility is declared/consumed in ~6 places — all import from
`visibility.ts`, the shim only re-exports; `slugify` parity with the build copy is
test-locked; `CURRENT_ATLAS_SCHEMA_VERSION` mismatch blocks load at the guard (clear
error, not a deep crash); asset URLs resolve against `import.meta.env.BASE_URL`
(differs between `/atlas/edit` and a published `/campaign-name/`).

**Tests:** `src/test/atlas-world-loader.test.ts`, `atlas-schema-version.test.ts`,
`atlas-input-schemas.test.ts`, `content/projectEntityForPlayer*.test.ts`,
`content/slugify-parity.test.ts`.

---

### 7. Shared UI + cross-cutting seams — `src/components/`, `src/hooks/`, `src/lib/`

| File                                  | Role                                                                          | Key exports                                      |
| ------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------ |
| `src/lib/logger.ts`                   | Leveled logger seam — the single point all diagnostics route through          | `logger`, `shouldEmit`                           |
| `src/lib/download.ts`                 | Browser file download (viewer handouts and editor reports share it)           | `downloadText`, `downloadBlob`                   |
| `src/components/ui/sonner.tsx`        | Toast mount; call `toast()` from `sonner` directly for user feedback          | `Toaster`, `toast`                               |
| `src/hooks/use-has-desktop-aside.tsx` | Responsive gate (≥1024px → aside, else sheet; never both/neither)             | `useHasDesktopAside`, `DESKTOP_ASIDE_BREAKPOINT` |
| `src/atlas/tabs/ValidationChips.tsx`  | Shared validation-issue chips (RegionsTab/RoutesTab/FogTab)                   | `ValidationChips`                                |
| `src/components/ErrorBoundary.tsx`    | Class boundary; logs via `logger.error`, recovery UI                          | `ErrorBoundary`                                  |
| `src/components/ui/*`                 | shadcn/Radix wrappers — styling + prop-forwarding only, **no business logic** | `Button`, `Dialog`, `Sheet`, `Select`, `Tabs`, … |

**Traps:** diagnostics go through `logger.*`, never raw `console.*`; `toast` is
user-facing and separate from logging; `ErrorBoundary` catches render/lifecycle errors
only — async/handler errors must be `try/catch` + `logger.error`; `TooltipProvider`
must wrap the tree (it's mounted at `App.tsx` root).

**Tests:** `src/test/logger.test.ts`, `use-has-desktop-aside.test.tsx`,
`tabs/validation-chips.test.tsx`, `accessibility-labels.test.tsx`.

---

### 8. Tests + tooling — `src/test/`, config files

~151 test files in feature-mirrored subdirs (`atlas/`, `content/`, `editor/`, `entity/`,
`fog/`, `categories/`, …). Full suite ≈ **1555 tests**.

| File                                             | Role                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `vitest.config.ts`                               | jsdom for `.test.tsx` (a `.test.ts` asks for it on line 1), `setupFiles`, globals, coverage scope, `__INCLUDE_EDITOR__` define |
| `src/test/setup.ts`                              | jsdom shims: `ResizeObserver`, `scrollIntoView`, `matchMedia`                                                                  |
| `tsconfig.app.json`                              | src typecheck config (`strict`, `@/*` alias) — `typecheck` must use `-p` on this                                               |
| `tsconfig.scripts.json`                          | `scripts/**` typecheck config (`strict`, `@/*` alias, DOM lib for Web Crypto types) — `typecheck:scripts` uses `-p` on this    |
| `tsconfig.json` / `tsconfig.node.json`           | solution root (refs) / vite.config config                                                                                      |
| `eslint.config.js`                               | flat config; bans `require()` in ESM                                                                                           |
| `.prettierrc.json`                               | 100 cols, double quotes, trailing commas                                                                                       |
| `scripts/pre-commit.sh`                          | `typecheck:all` + lint + format + `npm run test:changed` (same runner and retry rule as `test:ci`)                             |
| `.github/workflows/atlas-pr-check.yml`           | By hand only: `typecheck:all`, lint, format:check, player build, `atlas:scan`, `test:shard`                                    |
| `src/test/fixtures/{atlas-build,sentinel-vault}` | integration test vaults                                                                                                        |

**Traps (the ones that cost time):**

- **Always shard.** `npm run test:ci` runs `--shard=N/4` for N=1..4 (`scripts/dev/run-sharded-tests.ts`).
  `scripts/dev/testWeights.ts` deals the files by how long they take, starts the slow ones first and
  names a file far over its time at the end of a run.
  Bisect to the offending _file_ before blaming memory. A shard can exit 1 on a
  `Timeout calling "onTaskUpdate"` RPC flake with all tests green — re-run it alone.
- `typecheck` **must** pass `-p tsconfig.app.json`; bare `tsc` resolves the solution root
  and checks nothing. Same rule for `scripts/**`: use `npm run typecheck:scripts` (`-p tsconfig.scripts.json`),
  or `npm run typecheck:all` for both in one shot.
- `require()` is ESLint-banned (vite.config is esbuild-bundled) — use `import` / `await import()`.
- A `.test.ts` runs without a DOM; put `// @vitest-environment jsdom` on its first line if it
  needs one. Start a script with `src/test/helpers/runScript.ts`, not `npx`.
- jsdom lacks `ResizeObserver`/`scrollIntoView`/`matchMedia`; add shims to `setup.ts`,
  not per-test.

---

## Command reference

| Command                                                                               | Does                                                                                  | Writes to                         |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------- |
| `npm run dev`                                                                         | The editor on `content/`, at `/atlas/edit`                                            | —                                 |
| `npm run dev:test-world`                                                              | The same, with the new editor on the invented test world                              | —                                 |
| `npm run build`                                                                       | The app alone, player mode, on the old `public/atlas/`; not your site                 | `dist/`                           |
| `npm run atlas:build`                                                                 | Build DM atlas                                                                        | `.local-atlas/` (gitignored)      |
| `npm run atlas:build:player`                                                          | Strict player atlas, one per campaign                                                 | `.atlas-campaigns/`               |
| `npm run atlas:publish`                                                               | Player build and site per campaign, all scans, then the Pages site                    | those, `dist-campaigns/`, `dist/` |
| `npm run atlas:sync`                                                                  | What Sync would do, by the editor's rules; `-- --write <vault>` writes the notes      | `content/` with `--write`         |
| `npm run atlas:check-secrets <dir>` / `:check-derived <dir>`                          | Leak scans against an output dir                                                      | —                                 |
| `npm run typecheck` / `typecheck:scripts` / `typecheck:all` / `lint` / `format:check` | Static gates                                                                          | —                                 |
| `npm test`                                                                            | Vitest (**shard it — see above**)                                                     | —                                 |
| `npm run test:ci`                                                                     | Sharded vitest runner (all 4 shards, aggregated)                                      | —                                 |
| `npm run verify`                                                                      | The whole merge gate in one command: `typecheck:all` → `lint` → `test:ci`, fails fast | —                                 |

> `atlas:publish` can bring `content/_atlas/revealed.json` up to date; commit it with the rest. The
> other output is gitignored. For a pure code-change QA gate,
> prefer `npm run verify` (typecheck + lint + sharded tests, no atlas rebuild — writes nothing).
