# R-130 What a playtest of the editor found

Status: done (2026-12-31, #228)
Blocked by: none
Size: S
Model: Opus

From a playtest of `/atlas/edit` on main 26b9d211.

## What is wrong

1. **"Players now see what was hidden before"** stays up for good, over other changes and other maps, and doesn't say which change it means.
2. **"Changed in another window"** pushes the top bar onto two rows at 1440 px and covers "Saved".
3. **Fog** leaves the view on "Seen by" its campaign after it is closed.
4. **Drawing by keyboard:** Enter does nothing. Space already puts a point (R-87), but no panel says so.
5. **On a phone, after "Go on anyway",** the panel hides the map and can't be put away.
6. Small: the date `700-13-40` is taken; a new Location note goes to `settlements/`; **Ocean** leaves a note's panel up; each arrow press on a
   fade slider is an undo step; the table bar talks of a pin when it is the note that is hidden; a broken `[` is reported a line low.
7. The DM guide doesn't say when **Reveal at once** is there, or how long the first preview takes.

## Done when

1. The warning names its change, stays while nothing else is done, and goes at the next change, map, Undo or Redo.
2. The top bar keeps its one row. When it asks and when it reloads by itself is as before.
3. The view from before Fog comes back, unless the DM chose another at the top bar meanwhile.
4. Area, route, fog shape, sound shape and left-out shape all say how to draw by keyboard, and Enter says what is missing.
5. The panel can be put away and brought back.
6. Each small point is fixed, or found right as it is.

## What was built

1. `warnNewlyShown.ts`: 'After "Hide the fog", players see ...'. It listens to the store and goes once its change is no longer the last one,
   or the map changes, but never before 10 seconds. Undo or Redo of that change takes it away at once.
   In the editor each message stands in full (`Messages.tsx`): a pile hid all but the newest, so a warning could go unread.
2. `TopBar.tsx`: the question has a line of its own under the bar.
3. `EditorPage.tsx`: a campaign chosen in Fog's panel is for Fog only, and isn't remembered for the next visit.
4. `DrawByKeyboard` in `fields.tsx`, and a message on Enter with too few points in `ToolLayers.tsx`.
5. **Show the map** above the panel and **Show the panel** on the map, on a narrow window only. Opening or picking something shows it again.
6. New notes go to the folder `world.yaml` names for their type (`import.folders`), as Sync does (R-65), else as before,
   also when no note may be in that folder. Arrow presses on a
   fade slider are one step, saved after a short pause or at once before any other key or click, or when the slider goes. The table bar says the note is hidden.
7. `docs/DM_GUIDE.md`, points 1 and 4 too.

## Decisions

- **Space adds, Enter finishes**, as built in R-87. Enter for both would leave no key to finish with.
- **10 seconds at least:** a quick next change must not take the warning away unread.
- **The date is left as it is.** The field does check months and days against the world's calendar; Astrath Deeprealm has none in its
  `world.yaml`, so there is nothing to check against.
- **Ocean is left as it is.** Every change of map keeps an open note, so its text can be written while looking around.
- **The line of a broken `[` is left as it is.** The YAML parser only notices on the next line, or later.

## Open

- There is no limit to how many messages stand at once in the editor. More than about eight would run off the top of the screen.
- Other sliders (loudness, area strength, a picture's solidness, waves, grid lines) still make an undo step for each arrow press.
- The fog brush has no keyboard way. **Shape** and **Reveal at once** have one.
- For Isak: a calendar for Astrath Deeprealm, if dates should be checked there.
