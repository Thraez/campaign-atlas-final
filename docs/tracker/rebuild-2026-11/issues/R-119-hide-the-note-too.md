# R-119 "Hide the note too" in the Fog panel

Status: done
Blocked by: none
Size: S
Branch: `owner-decisions`

Isak chose this on 2026-12-25 (R-117, question 6). Fog over a map hides the maps inside it. When players have a note with the
same name as such a map, publishing stops (ADR-0004, rule 8), and the Fog panel says so (R-110). That rule stays.

## What to build

- A button **Hide the note too** next to that message. It sets the note to DM only, in one step that Undo takes back.
- When several notes are named, each has its own button.
- When the note can't be changed that way, no button: the message says what to do instead.
- Nothing is shown to players by this button, ever. The publish check doesn't change.

## Done when

After one click the message is gone, a player build passes, and neither the note nor its name is in it. Undo brings back both
the note and the message.

## How it was built

- `src/editor/model/hideToo.ts` decides; `panels/HideNoteToo.tsx` shows the button or the advice. The button runs
  `setNoteSeen` for the campaign in the panel, so other campaigns keep their choice and Undo is one step.
- It is a button only when a trial of the change ends the clash and starts no other, and no map or note these
  players get still says the clashing name, the note's names, or any id, name or pin label that the change newly
  keeps from them (the difference in the build's own must-not-ship list). For that the notes are read when a clash
  is shown.
- An area linked to the note is hidden with it, and so is what lies inside that area. Under the button the panel names
  every area, map, route, sound, pin and note that goes too.
- A note's summary and other short texts are read as the build ships them: only links to hidden notes are taken out.

## Provisional calls

- "DM only" means for the campaign in the Fog panel, not the note's own setting. So it works for a synced note.
- When more than the note would be hidden, the button stays and the panel says what else goes. Undo brings all back.
- The search for the name is stricter than the build's: it also stops at names the build finds too general.

## Known limits

- A name of a map that fog hides, written in a player note, still only shows at Publish. The button answers for
  the note it hides, not for the rest of the atlas.
- The Obsidian file name of a synced note, when it differs from the title, isn't looked for: the editor doesn't
  have it. Publish still finds it.

## Checked

Cases in `src/test/editor/editor-hide-note-too.test.tsx`. In headless Chrome on a changed copy of the test
world: with the name in another note there was no button and that note was named; without it, one click cleared
the message, and a player build of that campaign passed with neither the note nor its name in it.
