# R-87 What two testers found in the browser

Status: done (merged 2026-12-25)
Blocked by: nothing
Size: L
Branch: `phase6-browser-round`
Model: Opus

Two testers used the editor and the player site of `content-next/` in Chrome, as a DM and as a player,
and wrote 19 reports. All 19 were real. Nothing hidden reached a player in any of them.

## Found and fixed: the editor

1. **A campaign or a world brought back from Earlier versions had no maps.** The note about it was
   small print. The panel now shows it in a box with one button that ticks what is missing, and says it
   again after bringing back.
2. **"Done. ... press Undo." stayed after Undo.** It goes as soon as it isn't the last step any more.
3. **"See what differs" showed the raw file.** It says it in sentences ("Harbour was found. Now it is not
   found."), with the lines of the file under "In the file itself".
4. **Unsaved player keys were thrown away.** They stay until the page is closed, the panel and a message
   say they aren't saved, and closing the page asks first. When the panel opens again they are put back
   over what the file holds by then.
5. **A pin or a line couldn't be placed with the keyboard.** While the map has the focus a cross marks its
   middle. The arrows move the map, Enter places the pin, Space adds a point to a line.
6. **A note couldn't get a date.** "When it happened", checked against the world's calendar.
7. **A name shared with something hidden only said "rename".** The message names both things, says why
   the one is hidden (fog, a hidden area, a map not found) and that showing it is a way out too.
8. **"Give the route a name." never went away.** A refusal goes after 8 seconds, or once it is put right.
9. **Enter in the Name of an area or route** finishes the drawing.
10. **A half-drawn line was dropped without a word.** A message with "Go back to it"; closing the page
    asks first.
11. **The Sync list** can show what changes in a note's text before it is ticked, calls types what the
    editor calls them, and no longer says "written here" of a note nobody touched.

## Found and fixed: the player site

12. **The browser's own Print gave a blank page.** An open story prints alone, dark on white, with its
    summary, pictures and their credits, from the side panel and from the phone's sheet. Browse, the
    timeline and the other pages print too.
13. **The offline menu on the ocean** stayed on "Checking" without "Save the whole atlas". It now looks
    at the maps that lie on the ocean.
14. **Text at 200%:** the story's header scrolls away on a low screen; on a phone on its side the bar
    is the phone's one row and the map's buttons don't overlap; "Your character's secrets" doesn't break
    inside a word.
15. **The offline message covered the map's hint.** Below the desktop width it has a row of its own.
16. **An orange focus box on a touch phone.** The ring shows only when a key was pressed last.

## Provisional calls (for Isak's look)

- What is missing for a returned campaign is offered, not ticked by itself: it changes more than was asked.
- Player keys aren't saved by themselves: a half-typed key would lock a player out.
- "My notes" (a player's own) and the buttons under a story don't print.

## Left

- A map without a story prints as it is on screen, cut off at the edge of the paper.
- Areas of fog and frames of maps are still placed with the mouse only.
- In the editor, saving and undoing one pin rewrote the layout of a world file (177 lines added, 82
  removed in git) with no change seen on screen. Not looked into.
- Not tried by the testers: applying a Sync (off while the atlas is public), sound areas, Paste notes, a
  full copy, password secrets, opening a secret with a key, Publish at 1024 wide and its commit button,
  a real phone, Safari, Firefox, a real print dialog, installing as an app, the update notice, "Get the
  latest atlas", "Remove the saved copy", Calm mode, exporting notes, a screen reader, and being offline
  in any campaign but the main one.

## Checked

Automated: tests in the files this branch changes under `src/test/`, and `editor-map-by-keyboard.test.tsx`
and `touch-input.test.tsx`, which are new. The print rules and the large-text rules are only held as
rules there: jsdom has no paper and no layout.

By hand (2026-12-24, Windows, headless Chrome, a build of `content-next/` that passed every scan): the
story printed to PDF on A4, Letter on its side and from phone width, Browse and a map to PDF; the offline
menu on the ocean; the offline message, focus and 200% text at phone sizes; a pin placed by keyboard; a
half-drawn route left and taken back; a note dated. Reports 1, 2, 3, 4, 7 and 11 above were checked by
tests only.
