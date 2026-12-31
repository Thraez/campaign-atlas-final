# R-123 part 5: the table window. Build plan

Written from reading the code only. Nothing was built or measured. Times marked (ticket) come from
older tickets on a busy machine.

**Goal.** A second window for the big screen at the table. It shows only what the players of one
campaign may see, follows the DM's view, and shows a reveal soon after the DM makes it.

**Start from** `main`, after the work now open on `one-mark` is merged (it changes `AtlasCanvas.tsx`,
`CanvasCamera.tsx` and `campaignStore.ts`). One branch, one PR.

## 1. The choice

| Way                                                                              | Hidden things                                                                                        | Speed                                                                  | Verdict    |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------- |
| **A. Scanned player build + a small channel with the camera and the open place** | Never reach the window: it only gets files that passed every scan                                    | Moves, openings, blank: at once. A reveal: build + scans, some seconds | **Chosen** |
| B. Quick partial rebuild, without the scans                                      | Shows what no scan has passed, and adds a second place that decides who sees what (against ADR-0004) | About a second                                                         | No         |
| C. The table draws from the DM's page, with a filter or a cover                  | Hidden data is in the page or in messages                                                            | At once                                                                | No         |
| D. Send everything, lift covers in the browser                                   | Hidden pictures are already in the page                                                              | At once                                                                | No         |

**What this means for "within about a second".** Way A keeps the promise for moves, openings, blank,
and for a reveal prepared during Hold still (it is already built, only the swap remains). An
unprepared reveal takes: save (0.4 s) + build + scans + load. The preview's build and scans take
9 to 12 s (ticket R-64); step 6 makes this shorter. On a very big world the scans alone took 46 s
(ticket R-68). Do not promise one second for that case, and do not skip a scan to reach it.

**Known facts that shape it**

- No live reveal exists today. `revealed.json` is only the "recently revealed" list that Publish writes.
- The preview (`scripts/atlas/editor-publish/preview.ts`) already does build, app, scans, stamp and
  serve. But there is one preview at a time, each build deletes the last, and leaving its screen
  stops it. So the table reuses its parts, not its server.
- Preview, check and push share one job slot and a build lock (`jobs.ts`). The table uses neither, so
  it never blocks a save, a preview or a publish.

## 2. How it works

```
editor  --POST view/mode-->  dev server  --(filtered)-->  table host page  --postMessage-->  player page
                             keeps the state,             127.0.0.1:4290     (iframe)        a passed build
                             builds and scans             live event stream                  on its own port
```

**Generation.** One passed build: number `n`, folder `.local-atlas/player-preview/table/<n>/`, own
free port, served by `siteHandler` + `stampGuard`. Vite's watcher already ignores that parent folder.

**Host page.** A small HTML page the server writes itself (not part of the player app). It holds the
`EventSource`, a cover, and one or two iframes. A new generation loads in a second iframe, full size
but invisible (not `display:none`, or the map gets no size). When that page says "ready" for the
current view, the host fades it in (0.3 s, none under reduced motion) and removes the old one. If it
isn't ready within 15 s the host keeps the old one, or the cover if there is one, and the DM is told.

Two generations never mix. Each has its own origin, so its storage is empty, also between campaigns.
The old server closes 10 s after the new one is announced, and at once when the table is covered.

**Separate from the DM's page.** Another origin, opened with `noopener`. The editor never talks to it.

**Messages.** The server always sends the whole state, never a change to it:

```ts
type TableState = {
  run: string; // new for each server start
  covered: boolean;
  site: { n: number; url: string } | null;
  view: {
    map: string | null; // null = the ocean
    center: [number, number];
    span: [number, number]; // that view's own pixels
    place: string | null;
  } | null; // a note id
};
```

Names, texts, failures and "players don't have this" never go to the table. They go to the DM's bar.

## 3. Decisions

1. **What passes.** One pure function, `whatTableGets(view, atlas)`, reads the `atlas.json` of the
   generation on screen. A map or note that isn't in it is not sent. No reason is sent either.
   Anything unknown counts as hidden.
2. **A place the players don't have.**
   - Hidden map: the table stays where it was. It does not go to the parent map, as that would hint
     where the hidden place is. The bar says: "Players don't have Thornhold. The table stays where it was."
   - Hidden note: the camera still follows, no card opens, and the bar says so.
   - The server keeps the DM's last view and tries it again when a new generation is up. So
     "reveal, then go there" works without a second click.
   - Panning over fogged ground on a map players have just shows the fog. Accepted.
3. **Camera.** The editor shows a map upright, the table shows it as players do. So send the centre
   and the visible width and height, and let the table pick the zoom at which that rectangle, turned
   as the map lies, fits whole. Send it when the camera comes to rest (`onCameraChange`), at most one
   request open, the latest wins.
4. **Motion.** The canvas glides between views only on the way up. For any other change of view:
   first set the new view at the camera that shows the same ground (nothing moves on screen), then
   glide inside it. Without shared ground, jump. Under reduced motion always jump.
5. **Open place.** The note of the picked pin or area, or the note open in the editor. The card shows
   name, first picture and summary. Not the whole text. Closing it in the editor closes it here.
6. **Modes.** _Follow me_ (at the start). _Hold still_: the table keeps its picture; changes are built
   but not announced; the bar says "Ready to show" and **Show now** puts them up without leaving Hold.
   _Blank_: plain dark, at once, done by the cover. Leaving Blank goes back to the mode before.
7. **Opening.** Button **Table** in the top bar. It uses the campaign chosen in "Seen by"; with none
   chosen it asks. The window starts covered and shows only a hint: "Click for full screen" (a browser
   wants a click in that window; F11 works too). After that the window has no words of its own.
   The bar always has a real link, "Open the window", for a blocked pop-up or a closed window.
8. **Look.** Map edge to edge. No buttons, search, legend, minimap, address changes, sounds or
   pointer. Mouse and keys do nothing except the full-screen click. Names and card 1.6 times larger.
9. **Something gets hidden.** A build takes seconds, so the cover comes first. After each change the
   server compares what players get now with the generation on screen, using the existing resolver.
   It covers the table at once if:
   - a map, note, pin, area or route no longer ships;
   - a map's fog changed in any way other than added reveals, or its picture changed;
   - the check itself fails.

   While this check runs no view is sent. If only the text of the open note changed, its card closes
   until the new generation is up. The cover also works during Hold still. It lifts by itself when a
   generation without the hidden thing is up, except in Blank.

10. **Changes.** Look after each v2 route that writes content, and watch the content folder for edits
    from outside, together after 150 ms of quiet. One build at a time. A newer change stops the
    running build and starts again.
11. **A half-written save.** A save replaces several files one by one. Take a digest of the content
    folder before and after the build and the scans. If they differ, throw the build away and start again.
12. **The build fails.** The last passed generation stays, or the cover if something was hidden since.
    The bar shows the same explanation as the preview (`explainBuild`, `explainScan`): "The table still
    shows the version from 20:14. Two places share a name. Show in editor". The table shows nothing of it.
13. **Two campaigns.** One table, one campaign at a time. Changing "Seen by" does not change the
    table; the bar names its campaign and has "Change". Changing covers first, drops the iframe and the
    server, then builds the other one.
14. **Restart.** The host port is fixed, so the window reconnects by itself.
    - While the connection is gone it keeps the last picture, which was allowed.
    - When `run` is a new one it covers until a new generation has passed, as something may have been
      hidden meanwhile.
    - `.local-atlas/player-preview/table.json` holds the campaign and mode. At start the server only
      opens the host from it, and builds when a window connects. So an old file costs nothing.
    - After a restart in Follow me, the editor sends its view again.
15. **Port taken.** The bar says "Port 4290 is in use by another program." No other port is tried, as
    an open window would never find it. 4290 lies below the local site picker's
    ports (4300 and up, `serveCampaigns.ts`).

## 4. Steps

Each step is one commit. While developing run only the named tests and `typecheck:all`. Run the whole
gate once at the end. **First useful version: steps 1 to 4.** Steps 1 to 5 must merge together: without
step 5 a hide is not covered.

### Step 1. Share the preview's site builder

- New `scripts/atlas/editor-publish/playerSite.ts`: move `appHash`, `playerApp` and the build, copy,
  brand, scan and stamp code out of `preview.ts`, plus the small handler that sets `Server-Timing`
  and answers `revealed.json`. Shape: `buildPlayerSite(c, { root, campaign, appDir, own })` returning
  `{ site, store, name, scans }`, and `servePlayerSite(site, campaign)` returning server and address.
- Keep one shared promise for the app build, so table and preview never build it at the same time.
- Test: `src/test/editor/editor-preview.test.ts`, unchanged.
- Done when: that test passes and `preview.ts` only plans, calls and reports.

### Step 2. The player page for the table

- New `src/atlas/table/TablePage.tsx`, lazy route `/atlas/table` in `src/App.tsx`. Without the preview
  mark it shows `NotFound`, so the public site has no such page. The check is private in
  `src/pwa.ts` (`isPreview`): export it.
- Built from `loadAtlasContent`, `buildMapTree`, `AtlasCanvas`, `pinsToMaps`, `MapShapes`,
  `AtlasImage`. Not from `AtlasViewer.tsx`.
- New `src/atlas/table/tableView.ts`, pure: `zoomForSpan(span, turn, screen)` and
  `sameGround(tree, from, camera, to)` (use `placeInView`/`viewToScreen` in `canvas/scene.ts`).
- New `src/atlas/table/messages.ts`: the types above and `readTableMessage(unknown)`. Accept a message
  only from `window.parent` with origin `http://127.0.0.1:<port>`, the port given in the address
  (`?host=4290`). Answer `{ ready: n }` to that origin once the map's pictures are in.
- Large names: a class `atlas-table` round the canvas, with sizes in `src/index.css`. `PinLayer.tsx`
  reserves room through `measureLabels(…, PIN_LABEL_CLASS | MAP_LABEL_CLASS)`. First check that it
  measures inside that class, or names will overlap.
- No editor import, and no `/__atlas/` address in it (the secret scan refuses those in player code).
- Tests: `src/test/table/table-view.test.ts` (upright and turned map, wide and tall screen, the whole
  rectangle always fits; same ground before and after), `src/test/table/table-page.test.tsx` (no
  button or link; a message from another origin does nothing; no mark, no page; a card for a known note).
- Done when: in a preview, `/atlas/table?host=4290` draws the map and follows a hand-sent message.

### Step 3. The server

- New `scripts/atlas/table/`:
  - `whatTableGets.ts`: decision 1. Returns `{ send, blocked?: { kind, name } }`; `blocked` is for the
    DM only.
  - `state.ts`: campaign, mode, last DM view, generation; gives the `TableState`. No I/O.
  - `host.ts`: port 4290 on `BIND_HOST`: `GET /` (page) and `GET /events` (stream). Same Host check as
    `serveCampaigns.ts`, refuse `Sec-Fetch-Site: cross-site`, `no-store`, a comment line every 15 s.
  - `generations.ts`: build through step 1, digest check (decision 11), swap, close and delete the old.
    Empty the `table/` folder at start.
  - `index.ts`: ties them together, one table per dev server, closed with it.
- New `scripts/atlas/editor-routes/table.ts`, following `publish.ts` there; paths in
  `scripts/atlas/devRoutes.ts` (which adds them to the secret scan) and `editor-routes/index.ts`:
  `GET /__atlas/v2/table` (state for the bar), `POST …/table/open {campaign}`, `…/view`,
  `…/mode {mode}`, `…/show`, `…/close`.
- Tests: `src/test/table/what-table-gets.test.ts` (hidden map, hidden note, unknown id, another
  campaign's map, ocean), `src/test/table/table-server.test.ts` (node, the invented world and mocked
  content as in `editor-preview.test.ts`):
  - every byte the stream sends and every file served, searched for the names and ids of all hidden
    things: none;
  - nothing served before all scans passed; a scan that fails gives no generation;
  - Hold sends no view, Blank covers, a second connection gets the whole state;
  - a foreign Host is refused.
- Done when: those pass and `editor-v2-routes.test.ts` knows the routes.

### Step 4. The DM's side

- New `src/editor/table/`: `api.ts`, `useTable.ts` (reads the state every second while the table is
  open; sends the view), `TableBar.tsx`. Button in `src/editor/shell/TopBar.tsx`; wiring in `EditorPage.tsx`.
- The bar: campaign, **Follow me / Hold still / Blank**, **Show now** when something is ready, "Open the
  window", **Close**, one status line. Status texts: "Getting the table ready", "On the table",
  "Ready to show", "The table is dark until the change is in", "No table window is open", decisions 2 and 12.
- View from `view`, `camera`, stage size, `picked` and an open note. Opening saves first (`flush`), as
  the preview does.
- Test: `src/test/editor/table-bar.test.tsx` (campaign asked when none is chosen; one request at a
  time, latest wins; hidden place text; view sent again on a new `run`; failure has "Show in editor").
- Done when: on the invented world the DM can open, move, hold, blank and close, and a change shows
  after "Change" or opening again.

### Step 5. Changes show by themselves, hides cover at once

- New `scripts/atlas/table/changes.ts` (decision 10; wrap the content-writing v2 routes once in
  `editor-routes/index.ts`, plus `fs.watch(contentRoot, { recursive: true })`) and
  `scripts/atlas/table/hidSomething.ts` (decision 9, pure, on two `CampaignResolution`s and the
  campaign files' fog).
- Tests: `src/test/table/hid-something.test.ts` (reveal: no; new map: no; hidden map, note, pin,
  area, route, fog back, new map picture: yes; error: yes), and in `table-server.test.ts`: a hide covers
  before any build; a failed build keeps the old, or the cover after a hide; content changed during a
  build is never served; a reveal on Hold waits for Show now; a restart covers until a build passes.
- Done when: those pass, and by hand a fog reveal appears without touching the table.

### Step 6. Faster reveals

- First measure on the invented world: save to visible, split into build, scans and load. Five runs,
  write down all five and the middle one.
- New `scripts/atlas/table/worker.ts`: one long-lived child with the build (`runBuild`) and the scans
  (`runScans` list) loaded, answering through `runChild`'s message channel or a sibling of it. The same
  gates and scans as before. Restart it when `scripts/` or `src/` changes, after a crash, and after 50 builds.
  Check first that the build and scan modules keep nothing between runs; if one does, run that part in
  a fresh child.
- Test: two different campaigns and a failed build in a row give byte for byte the files a fresh
  process gives.
- Done when: that passes and before/after are in the ticket. If it saves less than a third, drop this
  commit and say so.

### Step 7. Words, review, playtest

- `R-123-endless-canvas.md` (part 5), `docs/adr/0010-*` ("Decided while building part 5"),
  `docs/DM_GUIDE.md` ("At the table"), `docs/TODO.md`, `GLOSSARY.md` ("table window", "generation").
- Opus review with one reader only on player safety. Playtest with two windows (`house-rules:playtester`):
  readable from three metres, reveal, hide, Hold and Show now, hidden map, two campaigns, server
  restart, full screen, one hour open (memory).
- Then `npm run gate`.

## 5. Not in it

Players clicking on the table, several tables at once with different views, a cursor or drawing on the table,
another device over the network (it stays on 127.0.0.1), sounds, keeping the screen awake,
remembering scan results between builds (possible later for big worlds, needs its own safety review).

## 6. Risks

- **An unprepared reveal is slower than a second.** Hold still + Show now is the answer at the table;
  step 6 helps.
- **Two pages in memory during a swap.** Watch it on a weak laptop with big maps.
- **A name collision over fogged ground can stop a build mid-game** (R-110). The table keeps the last
  version and the bar says why.
- **The app itself is rebuilt after its code changes** (24 s, ticket). Does not happen during a game.
- **Large names** may push others off the map. Look at it in the playtest.

## 7. Isak's choices (go on with the default)

1. How much of a place shows: **name, picture, summary** / the whole text.
2. How the table starts: **Follow me** / Hold still (safer against wandering, one more click).
3. An unprepared reveal may take some seconds, with every scan run: **yes** / no, then this plan needs
   a different safety rule.
