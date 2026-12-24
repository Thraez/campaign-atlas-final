# 0006. Editor screens for phase 4: the shell, the ocean, the map tree, Add map, Align, Nest

Status: accepted (2026-12-23); Isak accepted it with every recommended answer under "Open for Isak"

## Context

Phase 4 of the plan (`docs/rebuild-2026-11/plan.md` section 5) builds the editor core on the v2
test world (`content-next/`): E0-E5, Place pin, E9 and Draw route with distance and time. Its goal
check is "Add a map inside a map, pin it, draw a route, reload". The screens are described in
`docs/rebuild-2026-11/ux-flows.md` ("Editor", flows a-c, and "Editor information architecture");
this ADR fixes what phase 4 builds of them and the choices those flows leave open. The data and save
layer under every screen is ADR-0005: every edit is one command on one store, autosaved, with one
undo.

Phase 3 built what the screens stand on: the shared canvas `AtlasCanvas` with the zoom handoff
(R-31, R-32; a child with no `enterZoom` is entered by the fill rule), the breadcrumb
(`src/atlas/map/MapBreadcrumb.tsx`, `mapTree.ts` `breadcrumb`) and the frame geometry
(`childToParent`, `parentToChild`, `mapToOcean`, `frameOutline`).

## Decision

**What phase 4 builds:** E0, E1, E2, E3, E4, E5, Place pin, E9 and Draw route. Not in phase 4: E6
Hide area, E7 Fog, E8 note editor, E10 Sync, E11 Preview, E12 Publish, E13 Campaigns (phase 6).
Their buttons are not shown until they work, so nothing in the shell is a dead end (this ADR's
call; `ux-flows.md` draws the full task bar).

**E0 shell.** The layout in `ux-flows.md`: top bar, labelled task bar on the left, canvas,
inspector on the right.

- Top bar: breadcrumb (click any level; a caret opens E2), campaign selector, save chip, undo and
  redo. Preview and Publish join it in phase 6. No hamburger menu; nothing renders under the map.
- Task bar in phase 4: Add map, Place pin, Draw route, Map tree. One task panel open at a time, in
  the inspector column; Esc closes it and returns to selection.
- Keys: Ctrl+Z and Ctrl+Shift+Z undo and redo; Esc closes the panel or ends a drawing; Delete
  removes the selected pin, route or map (one command, with a confirm for a map that has children
  or items; the confirm is this ADR's call, since undo already covers a slip).

**The campaign selector in phase 4** shows what the chosen campaign can't see: maps and items
hidden in it are drawn faded, with a hidden badge, on the canvas and in E2. The editor always shows
everything (it is the DM's tool) and draws no fog until E7.

**E1 ocean home.** The first screen: `AtlasCanvas` on the ocean with every world map, fitted, fed
from the store through ADR-0005's adapter. Zooming and clicking enter maps exactly as in the player
viewer (same canvas, same handoff), so the DM sees the handoff the players get.

**E2 map tree.** A panel: ocean, then worlds, then their maps nested by parent, with hidden badges
for the selected campaign, and at the bottom the notes with no pin ("12 notes with no place"),
from the note index. Clicking a map flies there. Dragging a map onto another map nests it (opens E5
to draw the frame); dragging it onto the ocean makes it top-level (opens E4).

**E3 Add map.** Drop zone or file picker (PNG, JPEG, WebP); "Where does it go?": On the ocean, or
Inside a map (prefilled with the map on screen); name, world (existing, or new on the ocean only),
visibility (default `dm`), scale. While `hosting` is `public`, a plain warning sits above the drop
zone: "This test world is public: use invented maps only" (ADR-0005, Consequences). The image
uploads first (ADR-0005, "Map image uploads"); then one command, "Add map", writes the map entry
and, for an ocean map, its `onOcean` placement. Then E4 opens for an ocean map, E5 for a child.

The fields schema v2 requires but E3 doesn't ask for are filled from the image (this ADR's call;
all can be changed later in E9):

- `width` and `height`: the uploaded image's pixel size.
- `layers`: one layer, `{ id: base, src: images/<file>, x: 0, y: 0, width, height }`.
- `zoom`: `max` 2 (pixels shown at four times their area), and `min` the zoom at which the whole
  map fits a 1024 px screen, `-ceil(log2(max(width, height) / 1024))`, never above 0.
- `id`: from the name, slugified, with a suffix if taken in any world.

Edge cases as in flow (a): refuse an unsupported format or a new world clashing with a folder;
an image over the upload cap (ADR-0005 question 5) is refused with its size named, never
downscaled.

**E4 Align.** The map at 60 % opacity over its context (the ocean and neighbours, or the parent
around the frame); drag to move, corners to scale (Shift keeps the ratio), top handle to rotate
(snaps to 15°, Alt frees it); side fields for x, y, scale, rotation and opacity. One command per
drag end or field change. An ocean map writes its `onOcean` placement; a child map writes its
`frame`. The map's own coordinates never change, so its pins and routes stay put. Overlapping ocean
maps are allowed, with a warning.

**E5 Frame and nest.** Draw the frame on the parent (drag a rectangle, rotate with the handle);
the child previews inside. Field: enter zoom (the frame shows the child's name; schema v2 has no
frame label). `ux-flows.md` (c) also gives the frame its own visibility, "inherits the child's";
E5 drops that field, because schema v2 has no frame visibility: the resolver draws a frame only
where its child map ships, so the child's visibility is the frame's. A new frame writes `enterZoom`
as the fill rule's value at the time (schema v2 requires it for a child); the DM can change it. Double-click a
frame, or Enter in E9, goes into the child and the breadcrumb grows. Nesting a map under its own
descendant is refused (the store's cycle check). One command for "Nest", one per frame edit.

**Place pin.** Task bar Place pin: pick a note (search over the note index, or one from E2's "no
place" list), then click the map. One command writes `{ note, x, y, visibility }` into that map's
`pins` in `world.yaml`. A pin is dragged to move it (one command at drag end). See questions 1
and 2.

**E9 inspector.** Shows what is selected: a map (name, scale, zoom range, layers read-only,
Align, Enter), a frame (enter zoom, Align), a pin (note, position) or a route (name, mode,
speed, colour, dashed, distance and time). Regions and sound areas show read-only until E6 and the
sound port. See question 3.

**Draw route.** Task bar Draw route: click points on the current map, double-click or Enter to
finish, Esc to cancel. While drawing, the panel shows the distance from the map's scale (the
existing `ruler/measureDistance.ts`) and the travel time from the route's speed. One command,
"Add route", writes it into the map's `routes`; moving a point is one command at drag end. A map
whose scale is not set shows the distance in pixels, with a note to set the scale.

**Done in phase 4 means** the goal check, run by the `playtester` agent on the local test world:
add a map inside a map, pin a note on it, draw a route, reload, and everything is where it was,
in the files on disk.

## Open for Isak

1. **Place pin for a note that doesn't exist yet.** Recommended: phase 4 pins existing notes only;
   writing a new note comes with E8 in phase 6. Alternative: a small "New note" in Place pin (title
   and type) that writes a stub `.md` in `content-next/`, which makes notes writable in phase 4.
2. **Default visibility of a new pin or route.** Recommended: `dm` for every campaign, like a new
   map (fail closed; the DM shows it per campaign in E9). Alternative: copy the note's frontmatter
   value into the per-campaign form for every campaign, which saves clicks for player notes.
3. **Visibility editing in E9 in phase 4.** Recommended: yes, a per-campaign control on maps, pins
   and routes that always writes the per-campaign form (`{ main: player }`, as plan.md section 4
   asks of the editor). Alternative: leave visibility to phase 6 with E13; until then new things stay `dm`.
4. **Two-point align in E4.** Recommended: the last ticket of phase 4, after move, scale and rotate
   work. Alternative: move it to phase 6.
5. **"Set scale later" in E3.** Schema v2 requires a scale. Recommended: E3 asks for units per
   pixel and a unit; "set later" writes `unitsPerPixel: 1`, `unitLabel: px`, and E9 and Draw route
   say "scale not set" for a `px` map. Alternative: make `scale` optional in schema v2 (an
   addendum to ADR-0003 and a loader change).
6. **Moving a map to another world.** Recommended: refused in phase 4 (a parent must be in the same
   world, ADR-0003); a "move to world" job waits until it is needed. Alternative: allow it on the
   ocean only, moving the map entry between world files (its notes stay in their world).

## Options rejected

- **Port the old rail panels** (Pins, Routes and so on) onto the new store. They are tool-first;
  the shell is task-first (ADR-0002).
- **A separate canvas for the editor.** The DM should see the zoom handoff the players get; the
  shared canvas was built for both (R-31).
- **Fog drawn in the editor in phase 4.** Fog editing is E7, phase 6; drawing campaign fog
  without the tools to change it would only hide things from the DM.

## Consequences

- Phase 4's tickets (12-14 sessions, plan section 5), after ADR-0005's routes and store: E0 shell
  with E1; E2; E3; E4; E5; Place pin; E9; Draw route; two-point align (if question 4 stays as
  recommended); the phase 4 check.
- Editor UI is checked in the preview pane and by the `playtester` agent (`docs/agents/workflow.md`),
  and each screen is listed in `State.md` for Isak's look.
- The parity list (plan section 5) gains its first lines in the new editor: place and move pins,
  add map images, routes. Fog, regions, sound, notes, world settings, Sync and Publish wait for
  phase 6.
