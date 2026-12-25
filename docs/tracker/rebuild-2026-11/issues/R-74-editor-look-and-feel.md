# R-74 The new editor's look and feel

Status: done (merged 2026-12-25)
Blocked by: none (built on `phase6-all`)
Size: L
Branch: `phase6-ux-look`
Model: Opus

The new editor at `/atlas/edit-next`, used on `content-next/` as a game master would on the first evening, and
put right where that person had to stop and think.

## What was built

- **Task bar.** Three groups: Add, On a map, The atlas. The open task is lit more quietly than a panel's main
  button. Closing a task gives the keyboard back to its button.
- **Every job starts on the ocean.** Draw route, Hide area, Fog and Sound are never off. On the ocean they ask
  "On which map?" and start as soon as a map is open: from the list, by a click on the ocean, by zooming in or
  with Find. Place pin asks the same way. Closes `editor-ocean-jobs-disabled`.
- **Top bar.** Find is a button with its shortcut on it. The campaign menu says "Show". Publish is outlined, so
  a panel's own button is the main one. A long path goes on a line of its own, so names stay readable.
- **"Hidden from ..." beside the name of the map on screen**, with any panel or tool open, and the reason on
  hover and for screen readers. It names the campaigns, or says "players" when no campaign sees the map. Closes
  `fog-no-hidden-badge`.
- **A key on the map.** With a campaign chosen: whose eyes this is, and "Show everything". Without one: what the
  dashed ring and the stripes mean.
- **Marks that are true.** With no campaign chosen, a pin has a ring, a route is dimmer and an area is striped
  only when no campaign sees it. An area hidden from some campaigns has a dashed edge, and its label says so. With
  a campaign chosen, an area is striped whenever that campaign doesn't get it. All of it follows what the build
  decides: the area's own setting, its note, fog, and a hidden area it reaches into. A map no campaign sees has
  "(hidden)" by its name on the map around it, and in the path at the top.
- **Delete, undo and redo say what they did.** A delete has an Undo in its message (pin, route, area, sound, map,
  note, campaign). That Undo does nothing if something else was done since. "Undone" then stays long enough to read.
- **Ctrl+Z works right after a dropdown, a colour or a tick box.** Text fields keep their own undo. Closes
  `editor-undo-after-dropdown`.
- **Done, after placing a map, picks that map**, with "Open this map" at the top. Esc does the same. Closes
  `editor-align-done-selects-nothing`.
- **The keyboard's place is kept.** It comes back after Find, the questions before a delete, Preview and Publish.
  When the button that had it is gone, it goes to the panel on the right.
- **Panels.** Who sees it comes before looks and numbers, which are folded. Same headings and spacing
  everywhere. Another thing picked starts at the top of its panel. First steps on the ocean, until folded.
- **Wording and colour.** Short sentences, the same word for the same thing, field borders with enough contrast,
  messages beside the panel and not over it. Technical details in Publish's tips are folded.

New files: `shell/MapKey.tsx`, `shell/ConfirmDelete.tsx`, `shell/focusBack.ts`, `panels/FirstSteps.tsx`,
`panels/WhichMapPanel.tsx`. `Fold` and `Choice` are new in `panels/fields.tsx`.

## Provisional calls (for Isak's look)

1. On the ocean the list of maps is always shown, even when there is one map.
2. With no campaign chosen, stripes on an area mean "no campaign sees it". R-62 striped an area that any campaign
   missed. That didn't fit the key, which says "hidden from players", nor the pins. With a campaign chosen, stripes
   mean "they don't get it". They no longer mean "it hides what is inside it": an area that is only under fog is
   striped too. What an area hides is listed in its panel.
3. Hidden pins, routes and inner maps are marked, not faded, while everything is shown: the DM works on them.
4. The first steps stay folded on this computer once folded (browser storage).
5. "Character Keys", shared with the old editor, has new wording. How it works is the same.
6. ESLint skips `.local-atlas/`, as it does `dist/`: Preview puts a built player app there, and git ignores it.

## Known limits

- Two note types mean nearly the same: "Location" and "Place". Both come from the notes, and players see them.
- With text at 200% on a small window the top bar takes three lines.
- The Undo in the warning "Players now see what was hidden before" (R-62) can take back a note edit made after
  it. Same cause as was fixed here for deletes; `shell/warnNewlyShown.ts` was left alone.
- Deleting a campaign and undoing it writes its file anew: comments typed into the file by hand are gone. Its
  settings and fog come back.

## Checked

Automated: `editor-page.test.tsx` (every job from the ocean, the badge, undo after a dropdown, placing a map, the
keyboard's place, delete messages, undo after a tick box and a colour, a hidden map's name on the map around it),
`editor-hidden-marks.test.tsx` (the marks, against the build's own resolver, with fog and hidden areas),
`editor-shell.test.tsx`.

In headless Chrome (2026-12-23, Windows), by screenshot, at 1400x850, 1024x768, 1920x1080 and 700x425 (as 200%):
every task and panel, adding and placing a map, writing and placing a note, an area, a route, fog, each kind of
delete but sound and route, with undo, a failed save, Preview, and Publish up to its commit button, which was not
pressed. Not checked: a screen reader, another browser, a real vault in Sync.

After the review (2026-12-24, headless Chrome, 1400x850): the marks on Oskmark for everything and for Sandbox;
adding and deleting a sound; deleting a route and its undo; adding and saving a player key; pasting and importing
a note. The contrast of the text in the top bar, the task bar and most task panels was measured on the page: all
of it at least 4.5 to 1. Not measured: Write note, Map tree, Sync, Paste notes, and the text on the map itself.

`phase6-all` at 35ad8ee3 is merged in, without conflicts. `Area.tsx` was changed by both sides: `stackBySize` now
comes from `src/atlas/map/`, and the marks are this branch's.
