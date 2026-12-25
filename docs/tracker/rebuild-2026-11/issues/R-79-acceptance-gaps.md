# R-79: gaps from the acceptance check

Status: open

`phase6-all` at bf8aaba3 was checked against every criterion in `docs/GOALS.md` and every flow in
`docs/rebuild-2026-11/ux-flows.md` (2026-12-23). A second reader tried to disprove each gap; these are the ones
that stood. "Team" means one of R-71 to R-78 has it in its brief: check its branch before you build it.
`world-1` repeats `story-region-covers-frame`.

Decision (Isak, 2026-12-23), for `safety-hidden-link-blocks-publish` and `notes-synced-links-stop-publish`:
a link to a hidden note warns instead of stopping the publish, but only where the hidden name was already
removed from what players get. Links to unknown targets are handled as before, and the final search for
hidden names (exit 12) still stops a publish.

## Blocks release

### story-region-covers-frame: A region drawn over a city's frame blocks clicking into the city

State: fixed in 2b1f9e80; `world-1` too.

What is wrong: Reproduced with real Leaflet in jsdom, using ChildFrames then WrappedWorld in AtlasCanvas's order. The SVG paths came out as city frame, small region, big region, all filled and interactive, so the region is on top and takes the click, and a big region covers a small one listed before it. Nothing in the player code restacks vectors: the only bringToBack is for image paper, and stackBySize is used only in src/editor/canvas/Area.tsx. The test world has no shipped region over a shipped frame, so earlier walks could not see it. Ways round it exist: zooming in, the keyboard, and the Maps list in the region's story when the region has a note. I still rate it blocking: cities inside kingdoms are the normal layout, the map's own legend tells players to click a map, and GOALS promises entry by clicking the frame.

Fix: Move src/editor/canvas/stackBySize.ts to a player-safe module such as src/atlas/map/ and call it in the region `add` handler at src/atlas/map/WrappedWorld.tsx:71. Keep src/editor/canvas/Area.tsx importing the shared copy. Add a real-Leaflet test with a region over a frame and a small region inside a big one.

### safety-vault-dm-link-name: The title of a DM-only vault note ships when a player note links to it

State: fixed: every sync that writes puts the file names, titles and aliases of all hidden vault notes (the skipped DM folders, and unticked or unpicked notes that are not for players) in `.local-atlas/vault-names.json`, which git ignores. The build redacts links to those names, Publish lists them as hidden, and the derived-names search looks for them. Not covered: without that file (another computer, CI, or before the first sync that writes) the build works as before, so a link to such a note ships its name as plain text and only the Publish warning "there is no such note. Players will read the name" says so; publish from the computer that syncs. A DM note made in the vault since the last check or sync is not known yet. Provisional: a damaged file stops the build; a name that a note for players, or anything in the atlas, also has is left out; template folders are skipped; the search reads what the atlas says, not the site's code or JSON keys, but a DM note named with a common word ("Factions") that player text uses does stop a publish, until it is renamed and Sync checked again; v1 player builds use the list too, and there a link to such a name stops a strict build (exit 8). The Sync check itself does not flag these links.

What is wrong: Could not disprove. IGNORED_FOLDERS in src/atlas/import/inferType.ts keeps those notes out of the atlas, so a link to one counts as 'not created yet' (scripts/build-atlas.ts:1113). I reproduced it on a scratch copy of content-next with an invented name linked from saltmeadow.md: the strict build exits 0, the name is in atlas.json and search-index.json of both main and sandbox, and the derived-names search finds nothing. The only signal is the Publish warning 'there is no such note. Players see plain text' (scripts/atlas/editor-publish/warnings.ts:45), which never says the name may be a DM secret. No ADR or ticket accepts this. docs/GOALS.md:154 promises DM-only vault material never appears in a player build. The uncommitted ux-sync work has no fix for it. It can't bite until real vault notes are synced, so it blocks the release with real content, not the test site.

Fix: The files belong to the Sync/Publish team, but their branch doesn't cover this, so hand it to them explicitly. In the Sync check (scripts/atlas/editor-routes/importPlan.ts, planning in src/atlas/sync/sync.ts), collect only file names, titles and aliases from the skipped vault folders and flag any player note linking to one. Keep the names in a git-ignored local list that the build's link redaction (createProjectionContext) and scripts/check-derived-secrets.ts deriveSecretsFromVault (line 129) also read. Minimum: reword scripts/atlas/editor-publish/warnings.ts:45 to 'Players will read the name <target>' and require a confirmation before publishing.

### safety-hidden-link-blocks-publish: One link to a note hidden from a campaign stops preview and publish for every campaign

State: fixed: v2 builds warn, and Publish lists each link with the campaigns it is hidden from. A link that names a hidden map or area is treated the same, since the build redacts it the same way (provisional).

State: fixed: reviewed 2026-12-24. The relaxed gate let two things through. The file name of a hidden note, or any name of a note in a DM-only folder such as `_dm/`, could stay in plain text beside its removed link; a v2 player build now stops with exit 12 when a name of a note behind a removed link is left in the atlas or its search index (provisional: without `--strict` too, and a file name counts with spaces for its dashes). Only the build looks for these names; `must-not-ship.json` still equals the resolver's set, or the isolation scan would refuse the site. And each removed link left an empty entry in the shipped `links` list and in the count of unresolved links; both are gone.

What is wrong: The behaviour is deliberate but contradicts the spec, and no ADR settles it. I reproduced the link case: a player note linking to a dm note fails the strict build with exit 8. campaign-stores.test.ts also pins that a sandbox-only hidden target fails the all-campaign build and writes nothing for any campaign. checkBuildGates (scripts/build-atlas.ts:2160) has the matching relationship and region exits, 5 and 6; I read those but did not run them. Against it: GOALS.md:80 (a link to an unpublished note is plain text), and ux-flows.md flows (f) and (i), 'Warnings only: player wikilinks to unpublished notes'. R-64 provisional call 6 records the block and leaves it for Isak. The note panel explains it clearly (NotePanel.tsx:287-299), so it is not a silent trap, and nothing leaks. It still hits normal use: synced player lore will link to 03/04 notes, which arrive as dm, and those links can only be removed in Obsidian.

Fix: Ask Isak first, since this relaxes a safety gate (R-64 call 6). If yes: in checkBuildGates (scripts/build-atlas.ts:2195, 2203 and 2219) make exits 5, 6 and 8 warnings for v2 player builds only where the target was already redacted or dropped. Keep them hard for unknown targets, and keep the must-not-ship search (exit 12, line 1874) and all scans. List them per campaign in scripts/atlas/editor-publish/warnings.ts. Update the NotePanel.tsx:287 and delete-dialog texts, and the exit 8 test in campaign-stores.test.ts.

### notes-hidden-file-name-leak: Sync forgets a note's Obsidian file name, so a hidden note's name can reach players

State: fixed: Sync writes the Obsidian file name to `atlas.vaultName` when the title doesn't say it (an id equal to it no longer counts, see "Review of the merged work"). A link by that name is redacted when the note is hidden and opens the note when it is not, and a hidden one is in must-not-ship and the derived-names search. Links to notes Sync never wrote are covered by `safety-vault-dm-link-name`, on the computer that syncs. Provisional: when two notes have one file name and one is hidden, the link is redacted; a title or alias wins over a file name. Left: a note only renamed in Obsidian, its text unchanged, keeps the old file name in the atlas until its next update (if it is hidden, the local list has the new one); pasted or dropped notes record no file name.

What is wrong: Reproduced with an invented vault through planImport/planWrites/applyImport. A 03_Entities note whose file name differs from its title was written to lore/master-orlo.md as dm, both notes ticked, no warning. The strict player build for campaign main then exited 0, and atlas.json and search-index.json both held the old file name. After the sync that name existed in content only inside the linking note, and it was absent from must-not-ship.json. check-no-secrets, check-derived-secrets and check-player-secrets came back clean on the player folder. bf8aaba3 only uses the atlas file's base name (build-atlas.ts hiddenFileLinkTargets), so it can't help. Control: with file name equal to title the build stops with exit 8. If the target is visible, the link ships as unlinked text. The one mitigation: the Publish check warns that the note links to a name with no such note (editor-publish/warnings.ts:45), which reads as harmless and doesn't stop anything. The same reasoning, not run, applies to links to notes Sync never writes: unticked ones and the DM-only vault folders. Not checked: whether real vault notes have titles that differ from their file names.

Fix: In src/atlas/import/buildImportChanges.ts (create and update branches), write the vault file name to a DM-only frontmatter field when it differs from title and id. In scripts/build-atlas.ts, use it in hiddenFileLinkTargets (:261) for hidden notes and in createProjectionContext (:945) so links to visible notes resolve. Add it to the resolver's must-not-ship names and to check-derived-secrets. Also have importPlan.ts finishPlan report links that match a vault note which is unticked or in a skipped folder. Add a test that syncs, builds strictly and scans. It must be in before the first real sync.

### publish-map-4mb-cap: A map image over 4 MB can't be previewed or published

State: fixed in 2b1f9e80: a map may be 25 MB, with a warning over 4 MB; all maps together have their own budget (warning at 200 MB, stop at 800 MB: provisional).

What is wrong: Could not disprove. auditAssets has no exception for maps, and no caller in the scan registry raises the limit; run() returned exit 13 for a 5.62 MB PNG I put under assets/maps. Exit 13 fails the scan, so Publish stops, and Preview runs the same scans. It is closer than claimed: I ran the repo's redactLayer on the six maps now in public/atlas (1448x1086, 2.1 to 2.4 MB) with only a 5% strip fogged, and got PNGs of 3.55 to 3.96 million bytes, against a limit of 4.19 million. A slightly larger map of that kind would fail once fogged. maps:optimize exists but works on public/atlas/assets and cannot touch the baked fog PNG. ux-flows flow a asks for a warning on a very large image; the editor's upload only refuses above 256 MB. No ADR or ticket keeps the 4 MB limit for maps on purpose, and no team worktree has changed these files. Caveat: I did not test the 80 MB total; it is in the code and applies per campaign store.

Fix: scripts/atlas/audit-assets.ts:399-406: for files under assets/maps, warn above 4 MB and fail only above the host limit (25 MB); keep 4 MB for other images. Leave maps out of the 80 MB total or give them their own (src/atlas/assets/assetSize.ts:14,19). Reword scripts/atlas/publishScan.ts:44 and name the map through locate/explainScan in scripts/atlas/editor-publish/explain.ts:80-98. Test with a fogged map over 4 MB.

## Should fix

### fog-map-edge: Areas and child maps at a map's right or bottom edge, or past any edge, stay under fog at 100% revealed

State: fixed: only the part on the map counts, and on the map's border the fog just inside it decides. The build and the fog scan use the same tests. Provisional: on a fogged map, a pin off the map or a shape with no part on it is hidden, even where a reveal runs past the border.

What is wrong: Reproduced with the editor's own paint() and the resolver's functions on a 100x100 map, revealed with a shape larger than the map. The share is 1 and the reveal is clipped to exactly the map rectangle. Frames and areas inside the map, or flush with the left or top edge, are lit. Flush with the right or bottom edge, or 4 px past the left edge, they are still fogged. A route ending on the right edge, and a pin exactly on it, are also unlit. Causes: paint/litTree clip to the map (src/editor/model/fog.ts), and pointInPolygon treats the right and bottom edges as outside. Nothing found keeps frames or area corners inside the map (cleanFrame only checks size). No ADR or ticket accepts this. It fails closed, so nothing leaks, and the migrated real content has no fog, regions or routes yet, so it does not block release. The DM has no way to reveal such an item by painting.

Fix: src/atlas/content/resolveCampaign.ts, pathUnderFog / areaUnderFog / frameUnderFog (about lines 335-480): pass in the map size, cut the shape to the map rectangle, and treat the map border as lit when the inside next to it is lit. The fog scan (scripts/check-fog-safety.ts, checks 15 and 21) must use the same rule or it will fail correct builds. A shape wholly outside the map must stay hidden. Do not simply let reveals run past the map: paint (src/editor/model/fog.ts) re-clips on every stroke. Test all four edges, flush and past, for area, frame, route and pin.

### fog-scan-false-alarm: The fog scan reads the wrong pixel when a picture's size differs from its map size, and can fail a correct build

State: fixed: check 16 places every pixel of the redacted picture on the map as the bake does, at the picture's own size, so fog away from the corners is checked too. Provisional: a pixel under fog must have alpha 0 (up to 8 was let through before), which is what the bake writes.

What is wrong: Reproduced with the real redactLayer and the real scan. With the left 70% revealed and the right side fogged, a correctly baked picture gives exit 0 at 1x, but exit 16 (alpha 255 at corner 99,0) at 2x and 4x. With all four corners fogged it passes at every size, because the probe is then the top left corner. So it needs top left lit and another corner fogged. The scan uses map coordinates directly as picture pixels, while redactLayer scales. replaceLayerImage keeps the layer's size and swaps in the bigger picture, so the editor makes this state in normal use. By reading the code, a picture smaller than its map can also make the index miss the picture or hit a wrong spot, so the check may silently prove nothing. The real content has no fog yet, so nothing is blocked today.

Fix: scripts/check-fog-safety.ts, check 16 (the lx/ly/idx lines, about 570-580): convert with px = min(info.width-1, floor((lx+0.5)*info.width/layer.width)), and the same for y with height. Better, test every pixel centre against isLit, so maps with no fogged corner are covered too. Add 0.5x, 2x and 4x cases, each with a correct bake and a leaking one, to src/test/fog/check-fog-safety.test.ts.

### fog-notes-still-readable: The DM isn't told which notes players can still read after hiding or fogging a place

State: fixed in R-73, on the Publish screen, in Hide area and in Fog.

What is wrong: Partly disproved. That the notes still ship is a decision (ADR-0004 rules 6 and 9), the Hide area list says in general that notes stay findable by search, and the ADR promises only a build warning, which exists. What remains: hiddenPinNotes reaches only the build's warnings (scripts/build-atlas.ts about 895-908). publishWarnings, which fills the Publish screen's warning list, never uses it, and no file in src/editor does. The Fog panel says nothing about notes. Flow (d) step 2 also asks for the notes placed only there to be listed. The uncommitted warnings.ts changes in the review and ux-notes worktrees add secret warnings only. A DM can hide a place and miss that its page is still public.

Fix: scripts/atlas/editor-publish/warnings.ts, publishWarnings: add one finding per campaign and note from resolveCampaign(...).hiddenPinNotes, with the note as target. src/editor/panels/AreaPanels.tsx, InsideList (about lines 35-60): name the notes whose only pins are inside. src/editor/panels/FogPanel.tsx, 'Still under fog' group: add the same sentence about notes. Two other worktrees are editing warnings.ts, so expect a merge.

### story-search-stays-on-map: Picking a search result on another map does not go to that map (team)

State: fixed (R-78): a story picked in search opens on its own map when it has no spot on the map in view, as one Back step. With a spot here, the map stays.

What is wrong: Reproduced: resolveDeepLink with active map city and a note pinned only on land returns mapId city and fly null. openEntity in src/pages/AtlasViewer.tsx always passes the active map, and SearchPalette passes fly=false when the pin is not on the current map. ux-flows p5 says a pick opens the note's own map. From the ocean it works, and Show on map is one more press, so the note is still reachable. The player team's uncommitted work changes SearchPalette but not yet AtlasViewer's pick handling.

Fix: In the SearchPalette onPick at about src/pages/AtlasViewer.tsx:1435, when spotsOf has no spot for the id on the active map but has one elsewhere, open the entity with that map (link mapId null or the spot's map). Leave wikilink and pin clicks as they are. Add a viewer test.

### story-search-no-maps: Search cannot find a map by name, and results do not say which map they are on (team)

State: fixed (R-78): every map a player can open is a result of its own, with the maps around it, and every result says where it is. Better than the fix below: maps with a note stay in the list too, since the note's row opens the story and the map's row opens the map.

What is wrong: SearchIndexEntry (scripts/build-atlas.ts:349) has only note fields, and SearchPalette lists only index entries, so a map without its own note cannot be found. GOALS says search opens any map, and plan.md and ux-flows p5 say results are grouped by map. The second half is being built: the player worktree has an uncommitted src/atlas/story/whereIs.ts and shows a place line in each result. I saw no map entries as results there.

Fix: In src/atlas/search/SearchPalette.tsx take the loaded atlas's maps as extra results whose pick calls enterMap (src/pages/AtlasViewer.tsx, enterMap). Leave out maps that already have a note through noteOfMap. Finish the whereIs label for the note results.

### story-region-no-highlight: A region does not light up on hover

State: fixed: regions in the player view get a stronger line and fill under a mouse, never less than their own fill, and not while the ruler is on. Touch screens have no hover style.

What is wrong: regionPathOptions (src/atlas/map/featureStyle.ts:39) has only a selected state, WrappedWorld's mouseover only opens the peek, and src/index.css has only a keyboard focus-visible style for paths, no hover rule for regions. ux-flows p3 step 1 says the region lights up. Frames do have a hover style.

Fix: Give player regions a class in RegionShape (src/atlas/map/featureShapes.tsx) and add a :hover rule in src/index.css near line 398 with a stronger stroke and fill, limited to hover-capable pointers and off while the ruler is on.

### story-region-without-note: A region with no note hides the places and maps inside it

State: fixed: the popup lists monuments, people, places, maps and the rest, and a map there can be entered. Provisional: it lists everything and scrolls when long, since such a region has no story panel for the rest; the hover card stays short. The popup's buttons are no longer red.

What is wrong: Reproduced: for a region holding one town pin and one child map, insideOfRegion returned both, but InsideBrief rendered nothing, so the popup shows only the name. R-61 chose a popup with monuments and people for a region without a note, but never says places and maps were left out on purpose. GOALS says clicking a region lists its places, people, monuments and child maps.

Fix: In regionStory (src/pages/AtlasViewer.tsx:694) render places and maps too, either with InsideLists and onEnterMap={enterMap} or by adding both rows to InsideBrief (src/atlas/story/InsideLists.tsx). Keep the hover card short.

### story-person-no-place: A person filed under a map does not show where they belong

State: fixed (R-78): "Found in" in the story, and the same place in search, Browse, the phone sheet and the handout. A map that did not ship is never named.

What is wrong: In the app inMapIds is read only at src/atlas/story/inside.ts:93, to fill the map's list. EntityPanel never reads it, so a person with no pin and no belonging relationship shows no place. A person linked by a relationship does show it under connections. The player team's unfinished whereIs.ts covers pins and relationships for search and Browse, but not inMapIds and not the story panel. GOALS says people show where they are.

Fix: In src/atlas/entity/EntityPanel.tsx, beside the Show on map buttons (about 583), add a 'Found in' row of the shipped maps in entity.inMapIds, each calling onEnterMap. Pass the map names from src/pages/AtlasViewer.tsx. Ask the player team to add inMapIds to whereIs as well.

### story-distance-rounding: Short distances on city and dungeon maps read as 0.0

State: fixed: the player's route label and ruler and the editor use one formatter, `formatDistance` in `src/atlas/map/geometry.ts`: three digits that count, whole numbers from 100 up ("0.04 mi", "4.92 mi", "1577 mi"). Provisional: a round distance loses its ".0".

What is wrong: Reproduced. At 0.0001 mi per pixel, a 400 px route reads '0.0 mi' to the player and '0.04 mi' in the editor. At 0.005 mi per pixel, a 10 px ruler line reads '0.1 mi' where the true value is 0.05. The test world's own city and cellar maps use 0.01 and 0.005 mi per pixel, so this is a normal case. A map scaled in feet or metres is not affected.

Fix: Move `tidy` and a distance formatter from src/editor/model/scale.ts:11 into player-safe src/atlas/map/geometry.ts. Use it in src/atlas/map/featureStyle.ts:68, src/atlas/ruler/measureDistance.ts:11 and the editor. Update src/test/ruler/measureDistance.test.ts, which pins the one-decimal text.

### story-two-scale-test: The promised test of distance and time on two scales does not exist

State: fixed (R-76): `src/test/build/two-scales.test.ts` builds the test world with a speed on both routes and checks the player's hover text, the ruler and the editor's texts on both maps.

What is wrong: GOALS names this test as what 'working' means for Travel. I found none: measureDistance.test.ts checks the ruler only, map-geometry.test.ts checks the time format, and sharedDrawing.test.tsx draws one map with one scale. The last does give a player route a speed, so 'never checked' is a little too strong, but not on a built atlas. No route in content-next has a speed. The code itself reads each map's own scale, so this is a missing check, not a known fault.

Fix: Give gull-road (quessaly-world, 5 mi per pixel) and a route on oskmark (1 mi per pixel) a speed in content-next/quessaly/_atlas/world.yaml. Add a test beside src/test/build/ that builds the campaign and checks routeTooltipLines, measureDistance and the editor's distanceText and travelText on both. Do it with story-distance-rounding.

### story-phone-sheet: On a phone a tap covers the map at once: no preview strip, no peek or half height (team)

State: fixed (R-78): a sheet that leaves the map usable, as a strip, at half and at full height.

What is wrong: src/pages/AtlasViewer.tsx (about 1396) opens one modal Sheet at h-[80vh], and openEntity opens it directly below 1024 px. There is no preview strip or stepped height anywhere in src. ux-flows p7 promises both. R-48 and R-69 polished the simple sheet, but neither records dropping the peek and half heights. Reading works and the sheet closes with one tap, so it is a comfort gap, not a dead end.

Fix: Player team: at src/pages/AtlasViewer.tsx:1390 add a non-modal peek state (title, summary, picture) that expands to half and full. Or get Isak's yes to the simple sheet and change p7 in docs/rebuild-2026-11/ux-flows.md.

### story-phone-minimap: The minimap and legend still sit on the phone map (team)

State: fixed (R-78): no minimap on phones, and the legend is in the menu. An old (v1) site keeps both, since it has no phone menu for them.

What is wrong: src/pages/AtlasViewer.tsx:955 and about 1254 render AtlasMinimap and PinLegend with no width check, although phoneBar is available there. AtlasMinimap has a fixed 180 px width and no hiding class. ux-flows p7 says no minimap and the legend in the menu. R-39 and later fixes moved other controls around the minimap on phones, but no ticket decided to keep it.

Fix: In src/pages/AtlasViewer.tsx:955 skip AtlasMinimap when phoneBar, and pass null as minimapHeight to MapNoticeDock and no clearance to MapCreditOverlay. Render PinLegend through the AtlasNavMenu phone tools instead. Then remove the phone spacing for the minimap near src/index.css:1013.

### world-1: On the player site, an area drawn over a city's frame blocks clicking into the city

State: fixed in 2b1f9e80, with `story-region-covers-frame`.

What is wrong: Confirmed. I rendered the real AtlasCanvas and WrappedWorld with real Leaflet in jsdom. All shapes share one overlay pane, in this paint order: the city frame, then the small area, then the country area. The area on top has a clickable fill, so it takes the click and hover. No pane, bringToFront, CSS rule or other branch corrects this. stackBySize is used only by the editor's Area.tsx. It is not a release blocker: nothing leaks or crashes, zooming in and pressing Enter on a focused frame still enter the city, and the content prepared for the switchover has only one map, so it has no frames yet. It will show as soon as a city is nested inside a drawn province, which is a normal setup. I did not click it in a real browser.

Fix: Move src/editor/canvas/stackBySize.ts to player-safe code such as src/atlas/map/, and call it from the region `add` handler in src/atlas/map/WrappedWorld.tsx:75. Keep the import in src/editor/canvas/Area.tsx:14 working. Test with a region covering a frame, and a small region listed before a larger one.

### world-2: Where two maps overlap, zooming enters the one underneath, and the order can't be changed

State: fixed in R-71: the map drawn on top at the middle of the screen is the one a zoom enters, on the ocean and inside a map, and one under it is not entered in its place. Place map has "Bring to front" and "Send to back".

What is wrong: Confirmed by running nextView. With ocean maps a then b overlapping, zooming in at a shared point entered a, although b is drawn later and so sits on top. Two overlapping child frames c1 and c2 gave c1. No command or panel reorders maps here or in the other team worktrees I searched. The only workaround is to nest a map and move it back to the ocean, which appends it last (src/editor/model/commands.ts:343). Flow (b) in docs/rebuild-2026-11/ux-flows.md asks for a z-order control, and I found no decision dropping it. It only matters where map rectangles overlap at the screen centre.

Fix: In src/atlas/ocean/zoomHandoff.ts:224 and :243, loop over roots and children from last to first, so the map drawn on top wins. Add 'Bring to front' and 'Send to back' beside the overlap hint at src/editor/panels/AlignPanel.tsx:102, backed by a command in src/editor/model/commands.ts that reorders atlas.onOcean, or sibling maps for frames.

### world-3: The 'Closest in' zoom setting does nothing

State: fixed: `ViewZoomCeiling` limits each map to its own `zoom.max`; the ocean keeps 4. The limit is raised where needed so the whole map fits the screen and every map inside it can be entered by zooming, also when the player is already at the limit (see "Scale and closest zoom" below). Provisional: the editor's canvas has the same limit as the player's, so a new map now stops at 2 in both; a number over 4 works, but a map inside is still entered at 4 at the latest.

What is wrong: Confirmed. In src and scripts, zoom.max is only edited (src/editor/panels/Inspector.tsx:291), checked against min (commands.ts:301), compared in the migration and shipped (scripts/atlas/build/worldSources.ts:227). The canvas uses a fixed maxZoom={4} (src/atlas/canvas/AtlasCanvas.tsx:278), and the handoff reads only zoom.min. GOALS.md and ADR-0003 both say each map keeps its own zoom range. The effect is mild, because players can only zoom closer than the DM meant, but the editor shows a control that has no effect.

Fix: Set the Leaflet max zoom per view from resolved.node.map.zoom.max in src/atlas/canvas/AtlasCanvas.tsx, next to OceanZoomLimit, and keep 4 for the ocean. Raise it to the highest enter zoom among the map's children. zoomHandoff.ts:152 clamps every ancestor's enter zoom with the single opts.maxZoom, so pass per-map limits there or keep 4 for that calculation. The cheaper option is to remove the field from Inspector.tsx:289-295.

### world-4: Player search can't find a map that has no note (team)

State: fixed (R-78), see `story-search-no-maps`.

What is wrong: Confirmed. The search palette searches index entries for notes only and picks by entity id. The player team's uncommitted search changes add where a note is, but no map results. GOALS.md says 'Search and deep links open any map, at any depth, directly'. Deep links do this and search does not. A map whose note has the same id or title is reachable in two steps through 'Open the map'.

Fix: In src/atlas/search/SearchPalette.tsx, add rows for the loaded project.maps, labelled 'Map' with their parent trail. In src/pages/AtlasViewer.tsx, have picking one call the existing enter-map handler. The loaded maps are already limited to what ships to that campaign.

### campaigns-name-blocks-publish: A campaign named like a world, a place or another campaign stops publishing for everyone, and the error points at the wrong thing

State: fixed in R-77. A name that another campaign has, or that holds or is part of one, is refused. Campaigns warns when something in the atlas has the name, and when the name gives away something its players don't know yet. The publish check says to rename the campaign. The migrated `main` keeps the world's name: it does no harm alone, the panel warns once there is a second campaign, and R-67 says so.

What is wrong: Reproduced on throwaway copies of content-next. An untouched copy builds with exit 0. With main renamed to its world's name, the strict player build ends with exit 12 for campaign sandbox and 'Nothing written'. With both campaigns given the same name, it ends with exit 12 for main. Feeding the first log to explainBuild returns 'The name of something hidden would reach players', aimed at map quessaly-world in world.yaml, which is the wrong thing to change. For two equal names it gives no target at all. addCampaign and updateCampaign only refuse an empty name, and CampaignsPanel shows no warning. The migration names main after the first world (migrateV2.ts:388; R-67 provisional call 1). So on the real atlas this fails as soon as a second campaign ships that world's name. It fails closed, nothing leaks, and renaming the campaign fixes it. While the atlas has only the campaign main it does no harm, so it does not block release. Correction to the claim: a preview builds only the chosen campaign, so campaigns that do not contain the clashing name should still preview (read from code, not run).

Fix: src/editor/model/commands.ts:755 (needName, used by addCampaign and updateCampaign): refuse a name that equals another campaign's name. For a name that matches or is contained as whole words in a world, map, area, route or note name, warn in src/editor/panels/CampaignsPanel.tsx. scripts/atlas/editor-publish/explain.ts:46: for exit 12, if the quoted title is another campaign's name (c.campaigns), say that the campaign's name clashes and must be changed, and skip locate(). scripts/atlas/migrate/migrateV2.ts:388: use a name that is not the world's, or add 'rename main before adding a second campaign' to the R-67 steps.

### campaigns-link-opens-landing: A campaign's link opens a menu page, not the ocean

State: fixed: a campaign site's `/` replaces itself with `/atlas`, query and hash kept; v1 and editor builds keep the menu page. The compass there shows the ocean as one Back step, and the not-found and load-error pages drop their link to `/`. Provisional: the build decides (`__CAMPAIGN_SITE__`, set when a campaign public dir is staged), not the loaded content.

What is wrong: src/App.tsx:57 routes / to Landing in every build, and Landing shows the 'Where to?' tiles in player builds. I found no redirect in the app. No ADR or ticket decided to keep a menu in front of the map: R-61 and R-69 only polished that page. Several documents expect the map instead. ux-flows p1 step 1 says the campaign's link opens the ocean. R-67 lists 'The site opens on the ocean' as a wanted difference, and its provisional call 2 says 'The home page is the ocean'. PRIVATE-HOSTING.md step 8 says the player sees 'a code by email, then the map'. One part of the claim is weak: 'no index page' in GOALS.md is about moving between worlds, and the link does open the right campaign's site. The cost is one extra click on a working page, and links to a map or note go straight there.

Fix: src/App.tsx:57: when **INCLUDE_EDITOR** is false and the content is v2, render a replace-redirect from / to /atlas that keeps the query string and hash. Browse and Timeline are already reachable from the map (src/pages/AtlasViewer.tsx:1097 and :1104, src/atlas/AtlasNavMenu.tsx:90-91). Remove or retarget the links to / at AtlasViewer.tsx:892 and :999 and NotFound.tsx:27 in player builds, or they will loop back to the map.

### editor-ocean-jobs-disabled: Hide area, Fog and Draw route are dead buttons on the first screen

State: fixed in R-74: each job asks "On which map?" on the ocean.

What is wrong: Confirmed by rendering EditorPage in a throwaway test: on the ocean, Draw route, Hide area, Fog and Sound are disabled. pickTask also returns early with no map. Place pin is enabled, but its panel only says 'Open a map first'. ADR-0006 hides unfinished buttons so nothing in the shell is a dead end; it does not drop the one-click goal in docs/GOALS.md:103, and I found no ADR or ticket that does. No test clicks each job. Partly softened: hiding a whole map needs no task button (click the map, then 'Who sees it'), and every job is reachable in two clicks. The phase6-ux-look branch reworks this bar but keeps the buttons disabled and writes 'Open a map first' above them, so the look team is not closing it.

Fix: src/editor/shell/TaskBar.tsx:45,63-69: stop disabling the buttons on the ocean. src/editor/EditorPage.tsx:511-539 (pickTask): when `here` is null, open a small 'On which map?' panel (map list, or click a map), then open that map with the tool on. Do the same in src/editor/panels/PlacePinPanel.tsx. Add a test to src/test/editor/editor-page.test.tsx that clicks every task from the ocean. Build it on top of the ux-look TaskBar to avoid a conflict. The cheaper route is for Isak to accept two clicks and have GOALS.md:103 say so.

### editor-undo-after-dropdown: Ctrl+Z does nothing right after changing a dropdown or a colour

State: fixed in R-74.

What is wrong: Reproduced for a dropdown in a throwaway page test. I changed 'who sees it' from player to dm with the select focused. Ctrl+Z on the select left it at dm; the same key sent to the window put it back to player. type=color falls under the same selector (read in the code, not exercised). The edit fails silently in the control that decides what players see. The Undo button works and nothing ships until publish. The selector is unchanged in the review, product, player, safetytests, ux-look, ux-map, ux-notes and ux-sync worktrees.

Fix: src/editor/EditorPage.tsx:548-558: add a narrower `textEntry` check for the Ctrl+Z branch only: textarea, contenteditable, and inputs other than range, checkbox, radio, color, file and button; no select. Keep `typing` as it is for Enter (572) and Delete (576). Add a test to src/test/editor/editor-page.test.tsx: change a 'who sees it' select, press Ctrl+Z on it, expect the old value.

### safety-audit-red: The dependency audit fails with 3 high findings

What is wrong: I reran npm audit --omit=dev --audit-level=high: 3 high (dompurify, react-router, parse5 under isomorphic-dompurify) and 1 moderate (postcss-selector-parser). GOALS.md:159 says the weekly audit is green, and .github/workflows/npm-audit.yml runs this same command. Real exposure looks low: the DOMPurify advisories need SAFE_FOR_TEMPLATES, which src and scripts never use; the React Router ones concern server rendering and its turbo-stream decoder; parse5 is a denial of service. No checked branch changes the lockfile for this.

Fix: On its own branch run npm audit fix, which changes package-lock.json (npm reports a fix for all four). Then run the sanitizer tests around src/atlas/sanitizeHtml.ts and the full gate, and compare a player build before and after for unchanged bodyHtml.

### safety-hidden-area-picture: 'Hide area' leaves the map picture as it is, and the editor doesn't say so

State: fixed in R-71: Hide area and the area's settings say so whenever the area hides, also when nothing is in it. A "cover with fog" button is not built.

What is wrong: planMapImages (scripts/atlas/build/campaignStore.ts:122-180) bakes only fog into images; a hidden area never reaches it. Leaving the picture alone fits the design: ADR-0004 rule 9 lists only pins, routes, sound, areas and child maps, and fog is the separate tool for covering a picture. The missing part is telling the DM. DrawAreaPanel and InsideList (src/editor/panels/AreaPanels.tsx:53-57) warn only that notes can still be found, the inspector reuses that list, and InsideList shows nothing at all when the area is empty. Neither safety doc says it, and the uncommitted ux-map changes add no such hint.

Fix: Add a hint in src/editor/panels/AreaPanels.tsx DrawAreaPanel (near line 110) and in the area inspector (src/editor/panels/Inspector.tsx:525) whenever the area is hidden, outside InsideList's empty-list return: 'The map picture still shows this place. Use Fog to cover it.' Add the same sentence at the hidden-region paragraph, docs/VISIBILITY_AND_PLAYER_SAFETY.md:89. A 'cover with fog' button can come later.

### safety-archived-name-blocks: Deleting a note and writing a new one with the same name blocks publishing

State: fixed: per v2 campaign, the name scans let an archived note's name through only where a note that ships to that campaign has the same title or id. Provisional: an alias passes only when that shipping note has it too; every other name of the archived note, `_dm/`, `_drafts/`, and v1 or legacy output stay as strict as before. Deleting an archived copy for good from the editor is still to do.

What is wrong: Reproduced: with an archived copy of saltmeadow the strict build exits 0, but the derived-names search then hits its title in atlas.json and search-index.json of both campaigns, so the scan step would refuse. archived-note-twin.test.ts states this 'must not stop publishing' but runs only runBuild. Partly known: R-65 'Known limits' says the name trips the scans until the archived copy is removed, and the delete dialog warns that the name counts as secret (NotePanel.tsx:541). For a plain mention, blocking is therefore intended and fails safe. For a new note reusing the name it contradicts the project's own test. I found no editor control that removes an archived copy except undoing the delete.

Fix: In scripts/check-derived-secrets.ts deriveSecretsFromVault (lines 129-160), skip a name from an archive/ note when a shipping note has the same title or id. Limit it to archive/, never _dm or drafts, and decide per campaign so a note hidden from one campaign still counts there. Extend src/test/build/archived-note-twin.test.ts to run the scan on the output. Later: an editor action to delete an archived copy for good, with confirmation.

### safety-hidden-pin-note-warning: Publish doesn't warn that a note is still readable when a hidden area hides all its pins

State: fixed in R-73.

What is wrong: ADR-0004 rule 9 asks for a build warning, and the resolver computes it (resolveCampaign.ts hiddenPinNotes), but it is used only by playerResolution.ts:116 and build-atlas.ts:901 and 1835. publishWarnings doesn't include it, and runCheck (scripts/atlas/editor-publish/check.ts) drops the build's output when the build passes. The ux-sync branch's new tips.ts and check.ts don't add it either. The ADR's letter (a build warning) is met, and the Hide area panel gives a general hint while drawing, so this is a missing reminder at publish time, not a leak: a note marked for players ships by rule. I did not check the claimed live case, mossbeck-well.

Fix: In scripts/atlas/editor-publish/warnings.ts publishWarnings, loop over each campaign's resolution (the Content object's resolved list, as ux-sync's tips.ts uses it) and add one finding per hiddenPinNotes entry: 'Players of <campaign> can still find <note> by search or a link, though its pins are hidden', with the note as target. Best added after ux-sync lands, since that branch edits the same screen.

### notes-synced-links-stop-publish: A synced lore note that links to a DM-only person stops every publish, and can't be fixed in the editor

State: fixed in R-73.

What is wrong: Reproduced: a visible 01_Lore note linking a dm 03_Entities note, both ticked with no warning, gives exit 8 and nothing written. The stop is deliberate: checkBuildGates in build-atlas.ts, R-17, and R-64 provisional call 6, which is marked for Isak's look. The old build has the same gate, so it is not a regression, and it fails safe. But no ADR drops the promise in GOALS.md:80 and ux-flows (f), which both say plain text for players. 'Can't be fixed in the editor' is slightly too strong: the lore note can be hidden there, and the note panel names the problem. The link itself can only be fixed in Obsidian. I rate it below release-blocking because nothing leaks and there are ways round it, but it should be settled before the first real sync, since the folder defaults make it common.

Fix: Isak decides. Either let an already redacted link pass with a warning (scripts/build-atlas.ts:2219, exit 8, and scripts/atlas/editor-publish/warnings.ts:35), or keep the stop and change GOALS.md:80 and ux-flows (f). In both cases have finishPlan in scripts/atlas/editor-routes/importPlan.ts list such links on the line in Sync's Check, before anything is written.

### notes-sync-lets-in-build-breakers: Sync ticks notes that the build then refuses, without saying so (team)

State: fixed in R-73.

What is wrong: Reproduced both cases: a visible note with an unclosed %% and one with a local picture link were each listed as new, ticked, with no hold and no warning, then written. The strict build then exited 1 with validation errors. noteProblem (src/atlas/content/noteSource.ts:113) covers both but isn't called from importPlan.ts, and the Sync team's uncommitted work doesn't call it there either. The build fails closed and the sync can be undone, so it isn't a safety problem. docs/TODO.md:109 lists four real notes with an unclosed DM block.

Fix: In scripts/atlas/editor-routes/importPlan.ts finishPlan (the block() chain), run noteProblem on the text the line would write and hold the line with that sentence, not tickable. Add the hold reason in src/atlas/sync/importLine.ts and src/editor/panels/importWords.ts. Repeat the check in checkResult.

### notes-synced-people-are-lore: Synced notes lose the type their vault folder gives them, so people arrive as Lore (team)

State: fixed in R-73.

What is wrong: Reproduced: untagged notes in 03_Entities/NPCs and 02_Regions/Settlements both came as type lore into quessaly/lore/. stagingState.ts:256 passes only input.filename, so inferTypeFromPath never sees a folder. R-65 records it as a known limit that 'needs its own call', so it was postponed rather than dropped. Its reason (changing types of notes already synced) hardly applies while no real sync has run. The note panel offers no type field for a synced note. The list does show the type, but not that it was guessed. The Sync team's uncommitted type choice per new note eases it but leaves the default wrong.

Fix: In src/atlas/import/stagingState.ts:256 pass input.vaultRelPath ?? input.filename for v2 syncs, and check that ids and titles still come out the same. Carry typeWasGuessed through finishPlan in importPlan.ts to ImportLine and say it in importWords.ts. Do it before the first real sync.

### notes-second-computer: Sync's memory stays on one computer, so the other one misreads the vault (team)

State: fixed in R-73.

What is wrong: Reproduced: after a sync with .local-atlas removed, all three unchanged notes were listed as ticked updates. After also renaming one vault note and deleting another, the renamed one came as a ticked new note with no rename line, and the deleted one gave no line. .gitignore:35 ignores .local-atlas, and docs/IMPORT_EXPORT.md calls the map machine-local, but nothing says a second computer is unsupported. The false updates only rewrite the same text, and one full sync there rebuilds the map. The lasting harm is duplicate or orphan notes when a rename or delete happens before that. Edits made on the atlas file outside the editor would also lose their 'edited here' hold.

Fix: Write the vault path and vault hash beside atlas.source in each synced note (src/atlas/import/buildImportChanges.ts) and rebuild missing map entries from them in readAtlasSide / scripts/atlas/syncMapFile.ts; make sure the build never ships those fields. Smaller first step: in importPlan.ts, warn when the atlas holds notes marked as from the vault that have no map entry.

### notes-area-notes-unplaced: No Locations list, and notes attached to an area count as having no place (team)

State: fixed in R-72: one list of notes, and a note attached to an area counts as placed.

What is wrong: On phase6-all, EditorPage.tsx:274-280 builds 'placed' from map pins only, and that set feeds both the map tree's list and Sync's 'no place yet'. So a note attached to an area through region.entityId is wrongly listed. No Locations list exists under src/editor, though GOALS asks for one that counts every placed note. The notes team has it in progress: ux-notes adds NotesList.tsx and notesOnMaps (pins and areas), staged but not merged. I didn't confirm the claim about a map's own story note.

Fix: Merge the notes list from phase6-ux-notes, and make sure src/editor/EditorPage.tsx:274 uses notesOnMaps (src/editor/model/noteList.ts) for both the tree and Sync's unplaced list. Add a test with a note attached only to an area.

### publish-host-25mb-late: A map too big for the private host is found only when the site is sent

State: fixed in R-82: named when the picture is added, and by the publish check before it builds. Not in the upload route, as the fix below says: by then the picture is kept.

What is wrong: MAX_FILE_BYTES is used only in private-hosting/upload.ts:18,126 and its test; nothing in the editor, the publish check or the scan list looks at 25 MB. ADR-0007 only says such files are refused before the upload, which is after the merge. Today the 4 MB rule hides it, so it starts to matter once that rule is relaxed. It fails safely: nothing wrong is sent. The proposed WebP fix does not work as written: encodeMapWebp refused all six fogged real maps I tried, because the result was not pixel-identical.

Fix: Do it together with publish-map-4mb-cap: use one shared 25 MB constant from scripts/atlas/private-hosting/upload.ts:18 as the hard limit in scripts/atlas/audit-assets.ts, and name the map. Warn on upload in scripts/atlas/editor-routes/image.ts (handleUpload). Smaller fog files are a separate step: scripts/atlas/build/campaignStore.ts:174 could write WebP only if the pixel check allows for fully transparent pixels, and scripts/check-fog-safety.ts:400,417 now demands the .fog.png name.

### publish-private-merge-text: After the move to private hosting, Publish says merging is enough, but it isn't (team)

State: fixed in R-73.

What is wrong: The text in PublishScreen.tsx is fixed and the screen is not given the hosting setting. deploy-private.yml starts only by hand, and docs/PRIVATE-HOSTING.md step 10 says merging alone no longer changes what players see. The comparison is always with origin/main, so a change that was merged but not sent shows as no change. ADR-0007 chose the manual start on purpose, so only the screen and GOALS.md are out of step. It bites only after H-04, and the owner's guide does state it. The Publish team's branch (phase6-ux-sync) edits this screen but has nothing about hosting in it yet.

Fix: Pass state.hosting from src/editor/EditorPage.tsx (screenProps, about line 974) to src/editor/publish/PublishScreen.tsx and change the hint above the push result and the text in Sent: after merging, run 'Send a private site' with 'send' for each campaign, with a link. Say the list compares with main. Update docs/GOALS.md 'Publish'. Have this done before H-04.

### publish-stale-checkout-gone: On a copy that is behind main, Publish lists other changes as 'Gone' (team)

State: fixed in R-73. Publish compares with the version this copy started from and says first that it is behind; it does not stop.

What is wrong: Confirmed by reading; I did not run it against a stale checkout. published.ts builds the content of the freshly fetched origin/main, and check.ts compares it with the working folder, so anything only on main comes out as 'gone' in campaignChanges. push.ts computes the merge base only to refuse changes outside the content folder. The word 'behind' appears only as a failed-push message for the publish branch. Git's merge keeps both sides, so nothing is lost, but the list is wrong, and it is the DM's main check before sending. No team branch has changed this.

Fix: In scripts/atlas/editor-publish/published.ts, after fetchPublished (line 33), compare merge-base HEAD origin/main with origin/main for the content folder. If main has content changes this copy lacks, return that to scripts/atlas/editor-publish/check.ts (changesSince) and say it first on PublishScreen, or stop with 'update this copy first'. Test in src/test/editor/editor-publish.test.ts with its bare remote.

### publish-no-show-for-unpinned-notes: No 'Show in editor' for a problem in a note without a pin (team)

State: fixed in R-73.

What is wrong: selectionFor returns null for a note with no pin, and Findings then hides the button. R-64 provisional call 7 did this on purpose, but it is marked provisional for Isak's look. The note editor now exists (tool kind 'note' in EditorPage.tsx:90,316), so the reason no longer holds, and flow i promises the button for each failure. File and, where known, line are shown, so the DM can still find the note by hand. No team branch has changed selection.ts or this wiring.

Fix: src/editor/EditorPage.tsx:981-990: when selectionFor gives null for a note target, let canShow be true if the note exists and let onShow close the screen and call setTool({ kind: 'note', path }) for that note. Keep src/editor/publish/selection.ts for things on a map. Test in src/test/editor/publish-screens.test.tsx.

## Later

### fog-list-misses-sounds: 'Hidden together with it' leaves out sound areas

State: fixed in R-71: sounds with a shape of their own, and sounds that follow the area or an area hidden with it.

What is wrong: areaContents returns only pins, maps, routes and regions, and InsideList names only those. The resolver drops sound-only areas by the same rule (resolveCampaign.ts, the sound loop, areaHiddenBy gives in-hidden-region). The file's own comment says the list can't disagree with what players get. No ticket drops it: R-62 built the list and R-66 added sound areas to the editor afterwards. The effect is small, because nothing leaks and the sound is correctly silenced.

Fix: src/editor/model/areas.ts, areaContents: add sounds, meaning map.soundscape areas with their own points and no regionId, tested with the same touches(). Name them in names() in src/editor/panels/AreaPanels.tsx, and extend the list-against-resolver test in src/test/editor/editor-campaigns-areas-fog.test.ts.

### fog-under-fog-list-incomplete: 'Still under fog' leaves out routes and areas

State: fixed in R-71: routes, areas and sounds are listed, and a route that waits for a pin under fog. What a hidden area takes with it is left out, since clearing the fog would not show it.

What is wrong: underFog in src/editor/EditorPage.tsx (about line 960) collects only pins with reason 'fogged' and child maps with 'frame-fogged'. Routes and areas with any part under fog are dropped whole (ADR-0004 rule 3). There is a partial substitute: with the campaign chosen, a hidden route is drawn faded (MapItems.tsx:118), and its inspector says 'Still hidden: It is under fog.' The panel's list is still incomplete, and Verdicts.why accepts only maps and pins.

Fix: src/editor/model/verdicts.ts: let why() also take 'route' and 'region' (and 'sound'). src/editor/EditorPage.tsx, underFog: add those with reason 'fogged', worded like 'shown once all of it is clear'. Do it together with fog-map-edge, or items at the edge will be listed forever.

### fog-last-published: The Fog panel doesn't say when this campaign's reveals were last published (team)

State: fixed in R-73.

What is wrong: Flow (e) step 4 promises 'last published reveal' (docs/rebuild-2026-11/ux-flows.md:132). FogPanel shows only the share revealed on this map, and a search of src/editor, the editor-publish scripts and src/atlas/publish found no last-published date outside the old editor's PublishedDiffPanel. The Publish check does compare with origin/main and lists changed maps (R-64, campaignChanges), so the DM can find out, but only by running it. ux-flows.md is marked as a proposal, and no decision dropped this.

Fix: Once the Publish / revealed.json team records publishes, show the date or 'changes not published yet' for the chosen campaign under the share line in src/editor/panels/FogPanel.tsx (about line 130). A cheap version: compare the campaign file with its copy on origin/main, plus that commit's date.

### fog-no-hidden-badge: No 'hidden from players' badge on the map being worked on (team)

State: fixed in R-74: "Hidden from ..." beside the map's name in the top bar.

What is wrong: Flow (d) edge cases ask for it (ux-flows.md:121-122). EditorPage.tsx:270 leaves the open map unmarked on purpose so it stays clear to work on, but that explains only the missing fading, not the missing badge. The breadcrumb in TopBar.tsx gets no hidden state. Substitutes: with nothing picked and no tool on, the map's inspector shows who sees it, and the map tree shows an eye-off icon when a campaign is chosen. Neither is visible while a pin or a tool is open. The look-and-feel worktree has uncommitted TopBar changes, but none adds this.

Fix: src/editor/EditorPage.tsx: pass TopBar the open map's hidden reason (verdicts.map(viewId), or the names of campaigns that don't get it when none is chosen). src/editor/shell/TopBar.tsx: show an eye-off 'Hidden from <campaign>' chip after the last breadcrumb, with the reason as its title. Give it to the look-and-feel team, which is already editing that file.

### story-ocean-hover-card: Hovering a map on the ocean shows no card

State: fixed (R-83): pointing at a map with a story shows its name and one line, on the ocean and on a map that holds other maps.

What is wrong: The viewer's AtlasCanvas call (src/pages/AtlasViewer.tsx, about 1174) passes no onFrameHover; only the canvas harness does. ux-flows p1 step 2 promises a one-line card, and no ADR or ticket dropped it. The impact is small: map names float over the maps, hover outlines them, and one click enters. GOALS does not ask for this card.

Fix: Pass onFrameHover at src/pages/AtlasViewer.tsx:1174. When noteOfMap (src/atlas/story/inside.ts) finds a shipped note with a summary, show it in the existing peek card, for a fine pointer only.

### story-show-on-map-unnamed: Several identical Show on map buttons

State: fixed (R-78): with several spots each button names its map, and "(1 of 2)" when two are on one map.

What is wrong: src/atlas/entity/EntityPanel.tsx (about 585) maps every placement to a button with the same text and no title or aria-label that tells them apart. openPlacements holds all of the note's spots across maps. It happens only for notes with more than one pin, and each button does work.

Fix: At src/atlas/entity/EntityPanel.tsx:585, when placements.length > 1, label the button 'Show on <map name>'. The panel needs a map-name lookup from src/pages/AtlasViewer.tsx.

### story-unscaled-pixels: Players see pixels as distances on a map with no scale

State: fixed: on a map with no scale, players get no route distance or travel time and no scale bar, and the ruler is off with the reason in its tooltip. Provisional: an old (v1) map without a scale is treated the same; before, its ruler counted pixels.

What is wrong: Reproduced: with the NO_SCALE value the player's route label reads '400.0 px · 6 days on foot' and the ruler '10.0 px'. With a speed set it even invents a travel time, which the editor suppresses. ADR-0006 question 5 only covers what the editor says about a px map, not the player site. The DM is warned at Publish ('has no scale'), so it takes a knowing choice.

Fix: Share hasScale from src/editor/model/scale.ts through a player-safe module. In src/atlas/map/featureStyle.ts:61 leave out distance and time, in src/atlas/scale/ScaleBar.tsx:33 return null, and disable the ruler in src/pages/AtlasViewer.tsx as it already is on the ocean. Do it with story-distance-rounding.

### world-5: A pin can't be linked to a map

State: fixed (R-83): **Opens a map** in the pin's settings (`opensMap`, ADR-0003 addendum). A campaign that doesn't get the map gets a plain pin.

What is wrong: Confirmed as missing: there is no linksTo or similar field in schemaV2, the build or the editor, here or in the other branches and worktrees I searched. The nearest thing is mapsOfNote (src/atlas/story/inside.ts:228), which offers 'Open the map' when a note has the map's id or name. ADR-0003 says such a pin 'can later be' added, so it was knowingly deferred, but GOALS.md still lists 'a pin that links to a map' as a way in. Frames, zoom, breadcrumbs and deep links already enter every map.

Fix: Add an optional map link to PinV2 in src/atlas/content/schemaV2.ts and an 'Opens a map' field in the pin part of src/editor/panels/Inspector.tsx (about line 340). Ship it only when the target map ships to that campaign, and cover it in the isolation scan. Until then, mark it as later in docs/GOALS.md.

### world-6: A world can't be deleted in the editor

State: fixed in R-71: a world without maps has a delete button in its settings, with undo.

What is wrong: Confirmed. deleteMap (src/editor/model/commands.ts:347) leaves the world in place, and no delete or remove world command exists here or in the team worktrees I searched. MapTreePanel.tsx:128 shows the empty world with 'No maps yet.' Players are not affected, because ADR-0003 leaves out a world with no shipped map. It is only clutter for the DM after creating a world by mistake.

Fix: Add a deleteWorld command in src/editor/model/commands.ts that refuses while the world has maps or notes. Add a button for it in src/editor/panels/WorldPanel.tsx. The save route must also move the removed world.yaml to the trash and support undo.

### world-7: The check against 'first world' code misses the viewer and the editor

What is wrong: The check does scan only scripts, src/atlas/sync and src/atlas/import (src/test/build/default-world-allowlist.test.ts:21), so the claim holds. Most of it is planned, though: R-13 left the src/ hits for later phases on purpose, and R-70 step 4 removes worlds[0] from atlasName.ts, viewCredits.ts and AtlasViewer.tsx at retire. I saw no wrong v2 behaviour: AtlasViewer.tsx:501 is not used for the v2 title, and viewCredits.ts:25 applies only when there is no ocean. What no ticket I found covers is widening the scan afterwards.

Fix: Add one line to R-70 step 4: once those hits are gone, set SCANNED in src/test/build/default-world-allowlist.test.ts:21 to all of src. Allow only the form defaults in src/editor/EditorPage.tsx:770, AddMapPanel.tsx:53, PasteNotesPanel.tsx:50 and SyncPanel.tsx:52.

### world-8: No test checks pins, clicks and fog on every map in the tree

State: fixed (R-76, R-83): `atlas-canvas.test.tsx` checks the pins, areas, routes, frames and clicks of every map of the tree, for both campaigns; `campaign-fog.test.ts` bakes fog on every map of the tree.

What is wrong: Partly covered, but the claim holds. src/test/canvas/atlas-canvas.test.tsx checks frames on several maps in the tree, including rotated ones. src/test/ocean/mapTree.test.ts checks point maths through a map in a rotated frame in a rotated ocean placement. campaign-fog.test.ts covers fog on oskmark and a child city hidden by its frame. I found no test that goes through every map checking drawn pins and regions, or that bakes fog on a deeper map. GOALS.md asks for coordinate tests per map. The code uses the same formula for every map, so the risk is low.

Fix: Extend src/test/canvas/atlas-canvas.test.tsx, which already builds content-next, with a loop over every map in the tree. Render WrappedWorld and compare pin, region and frame positions with the source. In src/test/build/campaign-fog.test.ts, add a fogged map one level deeper, such as brindlecross, and sample pixels inside and outside its reveal.

### campaigns-delete-leaves-site-unsaid: Deleting a campaign says nothing about its players' site

State: fixed in R-77. The question before the delete, and the publish check as long as the campaign is in what is published, both say that its site stays online. The campaign `pagesCampaign` names can't be deleted, and the check says in plain words when it is missing anyway. PRIVATE-HOSTING.md, part 10, says how to take a site down.

What is wrong: Confirmed. changesSince in scripts/atlas/editor-publish/check.ts:135-146 goes through content.campaigns only, so a published campaign that is gone is never listed. The delete question in src/editor/EditorPage.tsx speaks only of fog and choices. I ran publishPlan with a pagesCampaign that is not a campaign: it throws 'the campaign list can't be loaded ... pagesCampaign "gone" is not a campaign'. jobs.ts then shows that under 'It stopped with an error'. Two points soften it. PRIVATE-HOSTING.md section 10 does explain removing a project, its two applications and its line in atlas.sites.json, but only for the sandbox test project. And the failure is safe: no wrong site is published, and the delete can be undone. Deleting a campaign is rare, the last one cannot be deleted, and the old site stays behind its sign-in on private hosting.

Fix: scripts/atlas/editor-publish/check.ts:135: also list campaigns found in the previously published stores but missing from content, with a line that their site stays online until its project is deleted. src/editor/EditorPage.tsx, delete campaign dialog: add the same sentence. Block the delete, with a reason, when the id is the config's pagesCampaign; the editor needs that value from the server. docs/PRIVATE-HOSTING.md section 10: turn the 'Test project no longer needed' line into 'A campaign you deleted'.

### editor-job-save-tests: No test saves a hidden area or fog and reads the file back (team)

State: fixed in R-75: `editor-saves-each-job.test.ts` saves each job through the real routes and reads it back as a second window and as the build; `editor-random-edits.test.ts` does it for random edits.

What is wrong: True on phase6-all: addRegion and paintFog are only tested in memory, and editor-store.test.ts uses an in-memory server. But a team has already written most of it. The phase6-review worktree has an uncommitted src/test/editor/editor-random-edits.test.ts that runs EditorStore on the real v2 routes over a temporary copy of content-next. It makes random edits including areas, fog, campaigns, pins, routes and notes, flushes, checks the save state is 'saved', reloads the files with the build's own loader, and compares what ships per campaign with what the editor says. That covers the dangerous case (a wrong save showing players something). I read that test but did not run it. It does not cover adding a map, and it compares what ships, not the exact data.

Fix: Make sure phase6-review's src/test/editor/editor-random-edits.test.ts is committed and merged. Then add one short per-job test using src/test/helpers/editorServer.ts: run the command (add map, hide area and fog at least), flush, load a second EditorStore, and expect the same `set`.

### editor-ocean-stacking: The DM can't choose which of two overlapping ocean maps is on top

State: fixed in R-71, with `world-2`. The ocean now also redraws its maps in the new order.

What is wrong: No command reorders atlas.onOcean: src/editor/model/commands.ts only appends, filters or edits in place, and moveLayer is for a map's pictures. No worktree has one either. AlignPanel tells the DM that list order decides but gives no way to change it. The z-order control is promised in ux-flows.md:82, while ADR-0006 E4 says only 'allowed, with a warning', so the accepted decision asks for less. Overlapping world maps is a rare layout and moving one avoids it.

Fix: Add a command in src/editor/model/commands.ts, near setPlacement (about line 255), that moves a map to the end or start of atlas.onOcean. Add 'Bring to front' and 'Send to back' beside the overlap hint at src/editor/panels/AlignPanel.tsx:102-107. The shared map tree (src/atlas/ocean/mapTree.ts:111) already takes its roots in that order.

### editor-align-done-selects-nothing: After placing a map, Done drops it instead of selecting it

State: fixed in R-74.

What is wrong: Confirmed by reading: startAlign clears the selection (EditorPage.tsx:338) and Done only does setTool(null) (702), so the inspector falls back to the map on screen or the ocean. ux-flows.md (b) step 4 says the map ends up selected; ADR-0006 E4 does not mention or drop it. finishRoute does select what it made, so this is also inconsistent. The cost is small: the inspector shown then lists the ocean's (or the parent's) maps, so the new one is a click away.

Fix: src/editor/EditorPage.tsx:702: `onDone={() => { setTool(null); setPicked({ kind: 'map', mapId: align.mapId }); }}`. The Inspector already accepts that selection (line 938 passes the same shape); check it offers 'open this map' when the map isn't the one on screen.

### editor-world-cannot-be-removed: A world can be added but never removed

State: fixed in R-71: "Delete world" in the world's settings, only while it has no maps and no notes. Undo brings it back; files in its folder stay.

What is wrong: commands.ts:237-241 adds to atlas.worlds, deleteMap keeps the world, WorldPanel has no delete, and no worktree has a deleteWorld. An empty world stays listed in the ocean panel (Inspector.tsx) and the map tree (MapTreePanel.tsx:123). Partly softened: undoing 'Add map' does remove a world just added by mistake (tested at editor-store.test.ts:316), so only a world abandoned later is stuck. It is clutter for the DM, no ADR or flow promises removal, and hand-editing two files clears it.

Fix: Add deleteWorld(id) to src/editor/model/commands.ts, refused while the world has maps or notes: drop it from atlas.worlds and set.worlds (the store already deletes the file when undo removes a world). Add the button to src/editor/panels/WorldPanel.tsx, disabled with the reason when not empty.

### notes-vault-picture-update: A picture redrawn in the vault under the same name never arrives (team)

State: fixed in R-73.

What is wrong: Reproduced, not only read: a note embedding p.png was synced, the vault picture was replaced with a different one, and the next Check gave no lines and unchanged=1. planSync hashes note text only (src/atlas/sync/sync.ts), and copyVaultImage runs only for notes being written. No document lists this as a limit. The way round is to change the note's text a little or set the picture in the editor.

Fix: In src/atlas/sync/sync.ts planSync, record a hash of each embedded vault picture in the sync-map entry and list the note as changed when one differs. Until then, say in the user docs and docs/IMPORT_EXPORT.md that the note must be touched too.

### publish-stripped-not-reported: Things left out because their area or parent map is hidden are not mentioned in Publish (team)

State: fixed in R-73.

What is wrong: ux-flows flow i says a player item whose parent is hidden is 'reported as a warning and stripped'. warnings.ts has only four kinds: monument without picture, link to a missing note, map without scale, note that reaches no campaign. The build's hiddenPinNotes output is not read by check.ts when the build passes. The Publish team's unmerged tips.ts adds this only for sounds, not pins, areas, routes or child maps. It fails safe, the inspector shows the reason per campaign, and an item that disappears since the last publish is listed as 'Gone'.

Fix: scripts/atlas/editor-publish/warnings.ts: per campaign, take resolveCampaign verdicts with reason parent-hidden, in-hidden-region or frame-in-hidden-region and emit a finding with its target. phase6-ux-sync already adds 'resolved' to Content in scripts/atlas/editor-publish/content.ts, so build on that.

### publish-list-misses-world-settings: Publish says 'Nothing changes' for calendar, name and ocean changes (team)

State: fixed in R-73.

What is wrong: Exercised: campaignChanges on two atlases that differ in calendar, campaign name, world name and ocean width returned an empty list, and PublishScreen then prints 'Nothing changes.' A map's own place on the ocean is compared, so only the settings around it are missed. The change still ships; only the list is incomplete.

Fix: src/atlas/publish/campaignChanges.ts:15-73: add worlds, campaign, calendar and ocean (without onOcean) as entries, with new ChangedKind values in src/editor/publish/types.ts and in ORDER. Extend src/test/editor/campaign-changes.test.ts.

## Review of the merged work

A review of the merged `phase6-all` (2026-12-24) found five faults. Each was reproduced with an invented
case first; all are fixed, with tests in `src/test/build/hidden-link-names.test.ts`, `vault-names.test.ts`
and `editor-page.test.tsx`.

1. **Leak: a hidden note's id was taken for a name links know.** After a retitle, `[[Old Bram]]` shipped the
   old name of the hidden note `old-bram`, and every scan passed. Now Sync records the file name whenever the
   title differs, and a hidden note answers to its id too, in the build and in the editor's preview, so also
   without a record. A folder link to a name that a player note and a hidden note share is redacted as well.
2. **Leak: a hidden pin's label switched off a DM-only vault name.** A vault name is now left out only when a
   note of the atlas has it, or players of that campaign get it (map, area, route, pin label, world, calendar,
   campaign). An id alone no longer counts; an id that ships is only left out of the search.
3. **Bug: a folder link to a hidden note's Obsidian file name stopped the publish.** The name was registered
   twice. It now belongs to the note alone, short names included, and the note's names left beside a removed
   link are searched for whichever of its names the link used.
4. **Bug: a new note still could not reuse an archived note's name** when the ids differ or the name was an
   alias. The build and the scan now share one rule (`scripts/atlas/archivedNames.ts`), per campaign, and the
   links lead to the new note. The archived note's other names stay secret.
5. **Bug: Find started Place pin for a note that has a place.** It now goes to the note's first pin or area,
   or opens the map whose story it is, and starts Place pin only for a note with no place.

A second review, of these fixes, found four more. Each was reproduced first and has a test in
`hidden-link-names.test.ts`:

1. **Leak: a new note's id opened an archived note's title to links.** With the archived "Skarnhold" and a
   player note with the id `skarnhold` but another title, `[[Skarnhold|the traitor]]` shipped. No link leads to
   a note by its id. A link to an archived name is now let through only when a note that ships has it as its
   title, alias or recorded file name. The text search still skips an id that ships.
2. **Leak: an archived note with the same id as the new note was not known to links at all.** This is the usual
   case: delete a note, then write it again. `[[Vex]]`, an alias only the old note had, shipped. The names the
   new note lacks are now redacted, for `_dm/` and `_drafts/` too, and both names count when two notes that are
   never read share an id.
3. **False stop: a hidden note whose id or file name is also the name of a public area.** Publishing stopped,
   though players get that name from the area. Names from maps, areas, routes, pins and the like now count as
   shown, per campaign, in the build and in the scan.
4. **False stop: a link to a hidden area that is also a player note's Obsidian file name.** It is redacted
   again: the hidden area wins.

Provisional calls:

- A link to a hidden pin's label is redacted, unless something players get has that name. The label is not in
  must-not-ship: labels are often plain words ("Camp"), and the search would stop publishes for them.
- An id with spaces for its dashes ("old manor") is searched for only when a link to that note was taken out.
  Searched for always, common words would stop publishes.
- A hidden pin's label does not win over a player note's Obsidian file name: labels are often plain words, and
  the link means the note.
- A link by the bare file name of an archived note (`[[mira]]`) is redacted, also when the new note's file has
  that name. It led nowhere before.
- Publish no longer says "there is no such note" about a name the build takes out for all of its players.

Known limits:

- The name rule of the scan is unchanged: when the new note has the archived name only as an alias, under
  another title and id, publishing still stops. So does an archived note named "Mira" beside a new "Mira Vale".
- Plain text that names a retitled hidden note by its old name, with no link, is found only once Sync has
  recorded the file name (at the note's next update) or put it in the local list.
- The vault names are still only on the computer that syncs (another ticket part).
- The editor's own reading view of a note does not know hidden pin labels or the vault's names. Preview does.

## Scale and closest zoom (branch `phase6-scale-zoom`)

Closes `story-distance-rounding`, `world-3` and `story-unscaled-pixels`; their State lines say what changed.

**The fault that was left open.** "Zoom in" stayed off after a map inside another one, if the outer map had a
low closest zoom. There were two causes:

- The test clicked faster than any player: all in one step, so the canvas never got to report its camera. The
  map itself had zoomed on. The test now waits between clicks, as a browser does.
- A real fault beside it. A map's limit is raised to exactly the zoom where the map inside is entered. A player
  who first zoomed all the way in, and then moved over to the map inside, could not zoom into it: button, wheel,
  keys and pinch all did nothing. With low limits this happened all the time. Now one more zoom in is allowed when
  a map inside is under the middle of the screen, the pointer (wheel) or the fingers (pinch). It enters that map.

**Found in review, fixed.** A zoom could use that extra step and land just beside the map inside, for example by
a double-click next to it. After moving onto the map, the player could then still not zoom in. The extra step is
now counted from the current zoom, so the map inside can always be entered.

Also: the ruler that is off no longer lights up under the mouse.

**Checked in headless Chrome** on the test world, with low limits put in: from the ocean three maps deep and back
by wheel, button and keys, pinch on a phone-sized window, Back, the breadcrumb, a shared link with a too close zoom, closing the side
panel at the limit, and the ruler, route labels and scale bar with a small scale and with none.
After the review, with the low limits built from a copy of the test world: into a map inside with the keys, the
double-click fault above, the wheel in calm mode, and the phone menu on a map without a scale ("Measure distance"
is off). In the editor, "Closest in" on Brindlecross moves the DM's own view back to the new limit at once, and
undo gives the old limit back.

**Provisional calls**

- A zoom into the edge of a map inside that just misses it can end up to one step past the limit. The map stays
  there and does not jump back. The next zoom out brings the limit back. Moving onto the map inside and missing
  again can add one more step.
- On a map with others inside it, the limit is often higher than the DM typed, since those maps must stay
  reachable by zooming. The editor does not say so.

**Known limits**

- The browser checks used the dev server, not a built campaign site.
