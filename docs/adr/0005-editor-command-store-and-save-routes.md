# 0005. The new editor: one command store over the source files, and its own save routes

Status: accepted (2026-12-23); Isak accepted it with every recommended answer under "Open for Isak"

## Context

ADR-0002 rebuilds the editor: a new shell and one command store over the source data, and a save
endpoint split into a router with one module per route. Phase 4 of the plan
(`docs/rebuild-2026-11/plan.md` section 5) builds the core of it: "Router, command store, E0-E5,
Place pin, E9, Draw route", on the v2 test world only. The screens are ADR-0006; this ADR is the
data and save layer under them.

What exists today:

- The old editor (`src/pages/AtlasPlacementEditor.tsx`) reads the compiled DM atlas
  (`.local-atlas/atlas.json`), keeps drafts per page, and saves by compiling the atlas back into
  source files through `POST /__atlas/save` (`handleSaveRequest`). That is the bug family ADR-0002
  ends. Its undo (`src/atlas/useUndoStack.ts`) is a stack of closures, capped at 50.
- `scripts/vite-plugin-atlas-save.ts` already has one route table: `DEV_ROUTES`, run by
  `createDevRouter`, which applies the loopback gate, the build lock, the body cap and JSON parsing
  once for every route. Paths live in `scripts/atlas/devRoutes.ts`, and `check-no-secrets.ts`
  turns them into fingerprints, so a player build that carries them fails. The save route already
  checks a `baseHash` (`sha256:`) per file and answers 409 on a stale base.
- The writable-path allowlist (`src/atlas/save/sourcePathAllowlist.ts`) covers `content/` and
  `public/atlas/assets/`. It does not cover `content-next/` or `<world>/_atlas/images/`, where v2
  map images live (ADR-0003).
- Pure v2 code the editor can run in the browser: the shape validators
  (`src/atlas/content/schemaV2.ts`), the cross-file checks and model (`assembleV2Model` in
  `v2Model.ts`), the resolver (`resolveCampaign.ts`), the map tree and its geometry
  (`src/atlas/ocean/mapTree.ts`). The shared canvas (`src/atlas/canvas/AtlasCanvas.tsx`) takes a
  `MapTree`, today built from a compiled `AtlasProject` read from a campaign store.
- The world file serializer (`src/atlas/yaml/worldYamlSerialize.ts`) keeps a file's leading comment
  block byte for byte and dumps the rest with js-yaml; other comments are lost.

## Decision

**Where it lives.** A new page at `/atlas/edit-next`, behind the same `__INCLUDE_EDITOR__` gate and
DM-tools check as `/atlas/edit`, with its code in its own folder (`src/editor/`), importing nothing
from the old editor's page, drafts, session or save code. The pure helpers ADR-0002 keeps
(`layerGeometry`, `mapClickCoord`, `pinClickIntent`, `map/geometry`, `ruler/`) are imported. At
cutover the page moves to `/atlas/edit`.

**It edits source, never compiled output.** On open the editor reads every v2 source file of the
configured content root (`atlas.yaml`, each `world.yaml`, each campaign file) as text plus its hash,
parses and validates them in the browser with the same validators the build uses, and draws the
canvas from that model. A small pure adapter turns the source model into the `MapTree` the canvas
takes. No build runs on save; the canvas shows the store's state.

**One command store.** One store, a plain TypeScript module with no React in it (a hook reads it
through `useSyncExternalStore`), so it is tested without a browser:

- **State:** the parsed source files by path, each with the hash it was read at, plus the current
  selection and the open task panel (these two are not saved and not undone).
- **A command** is a named, pure function from state to new state ("Add map", "Move pin",
  "Nest map"). An image is uploaded before its command runs, and the command holds only the
  uploaded path and hash, never the bytes. Every edit in every screen is a command; no screen
  writes files or keeps its own draft of source data.
- **Checked before it lands.** The new state must pass the shape validators and the cross-file
  checks (unknown parent, cycles, duplicate ids, `onOcean` coverage, campaign keys). A command
  that would break them is refused with a message and changes nothing.
- **Undo** is one stack for the session: Ctrl+Z, Ctrl+Shift+Z. Each entry keeps the files the
  command touched (YAML text only), before and after; undo and redo are themselves writes. The
  stack lives in memory and is cleared on reload; git is the long-term undo (`ux-flows.md`). It is
  capped at 200 entries (this ADR's call; the plan names no cap, and today's editor uses 50).
  Image bytes never enter the stack: undoing "Add map" moves the uploaded image to a gitignored
  trash folder and redo moves it back (question 4).
- **Autosave** after every command. One save is in flight at a time; commands that land meanwhile
  are written together in the next save. Drags make one command at drag end, not one per frame.
  This replaces `ux-flows.md`'s "autosave writes through `/__atlas/save`": the new editor saves
  through the v2 routes below, never through `/__atlas/save`.
- **One save chip**, with the states `ux-flows.md` names: Saved, Saving…, Failed: reason [Retry],
  Changed on disk [Reload] [Keep mine]. "Changed on disk" comes from a 409 on save, and from
  comparing hashes when the window regains focus.

**The router: new routes, one module each.** New paths under `/__atlas/v2/`, in a new
`DEV_EDITOR_V2_PATHS` object in `devRoutes.ts`. Fingerprinting is not automatic for a new object:
`check-no-secrets.ts` spreads only `DEV_API_PATHS` and `DEV_CANVAS_PATHS` into
`EDITOR_CODE_FINGERPRINTS`, so the first route ticket adds a third spread, with a test that every
path in it is fingerprinted. Each route is its own module in `scripts/atlas/editor-routes/`,
registered in `DEV_ROUTES`, so the loopback gate, build lock and body cap apply as today:

| Route                          | Does                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `GET /__atlas/v2/source`       | Every v2 source file of the content root: path, text, hash                                                       |
| `GET /__atlas/v2/notes`        | The note index for Place pin and the map tree: id, title, type, world, frontmatter visibility                    |
| `GET /__atlas/v2/image?path=`  | One source map image from `<world>/_atlas/images/` (outside `public/`, so Vite doesn't serve it)                 |
| `POST /__atlas/v2/write`       | The YAML files one save touches, each `{ path, text, baseHash }`                                                 |
| `POST /__atlas/v2/image`       | Upload a map image (transport, cap and clean-up below); a clashing name gets a suffix; returns the path and hash |
| `POST /__atlas/v2/image-trash` | Move an uploaded image to the trash folder, or back (`{ path, hash, restore }`): undo and redo of Add map        |

**Map image uploads.**

- **Clean-up.** Today's `cleanImageBytes` is not lossless for v2 paths: it picks its branch by
  `isTargetIn`, which only knows `/assets/images/` and `/assets/maps/`, so a target under
  `<world>/_atlas/images/` falls to the generic lossy re-encode. The image route needs a new v2
  map branch: JPEG keeps its pixels and only loses its metadata (as the maps branch does today),
  PNG and WebP are re-encoded lossless, checked pixel for pixel, with its own test (a v2 target
  comes out pixel-identical and without EXIF).
- **Transport and cap.** `DevRoute` reads JSON bodies only, and today's asset caps are 6 MB of
  bytes (`MAX_ASSET_BINARY_BYTES`) and 8 MB of data URL. A 16000 × 12000 lossless map is far
  larger, and E3 must warn, never downscale. Recommended: the router learns a binary body
  (`body: { kind: "binary", maxBytes }`) streamed to a temp file, with the image route's cap at
  256 MB; above it the upload is refused with the size named, and tiles (phase T) are the answer.
  See question 5.
- **Undo without bytes.** The trash folder is `.local-atlas/editor-trash/` (gitignored), emptied
  when the editor opens. Undo of Add map moves the image there; redo moves it back. Nothing holds
  image bytes in memory after the upload.

**Server rules for every write.**

- The routes read the v2 config (`atlas.next.config.json`, as `vite-plugin-campaign-stores.ts`
  does) and refuse to start if its content root isn't schema v2, so before cutover the new editor
  can't write `content/`.
- Writable paths are only inside that content root: `_atlas/atlas.yaml`,
  `_atlas/campaigns/<id>.yaml`, `<world>/_atlas/world.yaml` and `<world>/_atlas/images/<file>`.
  The only other path is the trash folder, `.local-atlas/editor-trash/`, which only the trash
  route touches. Notes (`.md`) are not writable in phase 4; note editing (E8) comes with phase 6.
  The allowlist gets its own v2 branch beside today's, shared by the client and the server as now.
- Every file's `baseHash` is checked before any file is written; one stale hash gives a 409 naming
  the file, and nothing is written. Each text must parse and pass the shape validator, and the full
  set after the write must pass `assembleV2Model` with no issues; otherwise a 422 with the issues,
  and nothing written. Files are written to a temp file and renamed.
- The old routes (`/__atlas/save` and the rest) stay as they are for the old editor until retire.

**Writing YAML.** World files are written through `serializeWorldYaml` (the leading comment block
kept, the rest dumped by js-yaml in a fixed key order); `atlas.yaml` and campaign files the same
way. See question 1.

## Addendum: Notes are writable

Status: proposed (2026-12-23), made provisionally by R-63.

- `POST /__atlas/v2/write` takes notes (`<world>/<folder>/<id>.md`) beside the YAML files, with the
  same base hash, build lock and all-or-nothing rule. The server refuses what the build's own note
  parser refuses. A note Sync brought from the vault is never written.
- `GET /__atlas/v2/note` reads one note, and `GET /__atlas/v2/images` lists a world's pictures.
- The store keeps an opened note as text beside the source set, and an undo step holds both. Typing is
  saved after a pause; leaving the box ends the step.
- A note that can't be saved yet, such as one with an open `%%`, is held back. The rest is saved.
- A deleted note moves to its world's `archive/` folder. A new note that is undone goes to the
  editor's trash.

## Addendum: Comments are kept

Status: accepted (2026-12-31). Isak answered question 1 the other way: a save keeps the comments.

- `src/editor/keepComments.ts` writes every source file the editor saves. It cuts the old text into
  keys and list items with the places the `yaml` package finds, and writes anew only what changed;
  the rest stays letter for letter. A comment follows its item by id and goes when it is deleted.
- The data is never up to it: the text is read back with js-yaml and must hold exactly what
  `sourceText` would write. If not, `sourceText`'s own text is saved, without the comments.
- Undo and "Earlier versions" bring the comments of what they bring back.
- **Keep mine** over a file that can't be read takes over the comments typed in it
  (`src/editor/typedComments.ts`, R-129), by the lines they stand at. An entry only that file had
  goes, and its comment with it.
- A save follows its changes one after the other where two pins of one note could be mixed up, so each keeps its comment.
- `yaml` is a dev dependency, for the editor only. No player page may import it.

## Open for Isak

1. **Comments in YAML files.** Recommended: today's way, keep only the leading comment block; other
   comments are lost on the first save (no new dependency, and the old editor already does this).
   Alternative: the `yaml` package's document API, which keeps every comment and the key order (a
   new dependency and more code in every write).
2. **A save that touches several files** (Add map on the ocean writes `world.yaml`, `atlas.yaml`
   and the image). Recommended: one write route for all YAML files of a save, every hash checked
   before any write, as above; the image uploads first, and if the YAML write then fails the chip
   says Failed and Retry sends it again. Alternative: one route per file kind, written one by one
   (simpler routes, but a half-saved Add map is possible).
3. **Undo after "Changed on disk".** Recommended: Reload re-reads the files and clears the undo
   stack, since its entries were made against the old files. Alternative: keep the stack and let
   each undo fail with a conflict when its file has changed.
4. **Undo of Add map, without keeping the image in memory.** Recommended: move the image to a
   gitignored trash folder and back, as above. Alternatives: undo leaves the image file on disk and
   removes only the YAML entry (simpler, but leaves unused images to commit), or undo deletes it
   and redo is not offered for Add map.
5. **How big map images reach the server.** Recommended: a binary body streamed to a temp file
   (a small router change), capped at 256 MB, refused above it with the size named. Alternative:
   base64 inside JSON, as today, with the caps raised: no router change, but a third more bytes
   and the whole image held in memory several times over.

## Options rejected

- **Keep `POST /__atlas/save` and add v2 to it.** It is the reverse-compile save of the compiled
  atlas, where the bug family lives (ADR-0002).
- **A store library** (zustand, immer). Not in the dependencies; the store is small, and a plain
  module with pure commands is easier to test.
- **Undo as stored closures** (today's `useUndoStack`). Closures capture screen state; before and
  after file snapshots undo any command the same way.
- **Rebuild the atlas on every save and draw from the build.** Slow, and it puts the compiled
  output back between the editor and its data.

## Consequences

- New: the store, the source-to-tree adapter, six route modules, a binary body in the router, a v2
  map branch in the image clean-up, a v2 allowlist branch, and the new paths object in
  `devRoutes.ts` with its spread in `check-no-secrets.ts`. Tests at the module seams:
  commands as pure functions, and the routes as pure handlers (stale hash, invalid set, path
  outside the root, image clean-up).
- **`content-next/` is committed to a public repo.** ADR-0003 says it must stay invented until the
  repo goes private (phase H). Phase 4 makes it easy to drop a real map into it, and a real map or
  name there would be published in git history. Guard: while `hosting` is `public`, E3 shows a
  plain warning above the drop zone ("This test world is public: use invented maps only"), and
  until cutover the routes write only the v2 test world (Server rules, first point). The R-01 check
  (the gate fails if `content/` holds vault files) does not cover `content-next/`; a later
  ticket may widen it.
- Two save paths coexist until retire: `/__atlas/save` for the old editor on `content/`, the v2
  routes for the new editor on `content-next/`. Cutover points the v2 routes at `content/`.
- Phase 4's first tickets are this ADR: the routes, then the store; ADR-0006's screens build on them.
