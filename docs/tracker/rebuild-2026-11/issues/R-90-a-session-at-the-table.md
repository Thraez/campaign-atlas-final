# R-90 A session at the table

Status: done (merged 2026-12-25)
Blocked by: nothing
Size: M
Branch: `phase6-untried`
Model: Sonnet

The atlas used in Chrome as three people, on the invented content of `content-next/`: a DM preparing
a session, a DM in the middle of one on a 1366 by 768 laptop, and a player on a phone. What was small
and clear is fixed. The rest is listed with a proposal.

## Fixed

1. **Enter in the name of a route started a new route.** The route was made, then the same key press
   pushed the "Draw route" button. The DM saw an empty tool and no sign of the route. It now ends on
   the new route. (The same guard covers every field where Enter finishes something.)
2. **Fog could be revealed on a map the players never get.** The panel said "5% revealed" for a map
   that was DM only, or sat in a hidden area. It now says players don't get this map, and why.
3. **Find needed one unbroken piece of a name.** "ferry quo" found nothing. Every typed word now
   counts, in any order, and accents don't matter.
4. **"Earlier versions" was below the edge at 768 high.** The task bar has tighter rows on low screens.
5. **After opening a secret the keyboard was nowhere.** It goes to the text that opened.
6. **The password box said "Speak the words…".** It says "Password", as the DM's editor does.
7. **The printer button said "Download handout as PDF"** and opened the print window. It says
   "Print or save as PDF".
8. **"Export" and "Import" under a player's notes** work on all their notes, not on this one. They say
   "Save all notes" and "Load notes".
9. **"Calm mode" said nothing about itself on a phone.** It says "No map flights, waves or sound".

## Left, most annoying first

1. **Showing five prepared people takes about 30 clicks.** Each needs its pin and its note set to
   players, in each campaign. Proposal: in "On this map", tick several and "Show to Lantern Road",
   which sets pins and notes in one undo step and warns as showing one does.
2. **The chosen campaign is forgotten** when the page is opened again, so Fog asks "Choose one" in the
   middle of a session. Proposal: remember it in this browser.
3. **Looking up a secret** means finding the person, opening the note and scrolling past the whole
   text. There is no list of secrets. Proposal: Find lists each secret by its teaser and person, and
   opens the note at it.
4. **Preview as players starts at the ocean**, not on the map being worked on. Proposal: open it on
   that map when those players get it.
5. **Five new people is about 30 clicks and the typing.** The pin tool closes after each pin, and "New
   note" starts as "Place" every time. Proposal: keep the kind last picked, and add "Place another".
6. **Pasted notes land below the screen** at 768 high, and nothing moves. Proposal: scroll to the list
   when something is added.
7. **The top bar breaks into two rows** at 1440 wide on a map four deep that is hidden. Proposal:
   shorten the middle of the trail.

Nothing in the list was tried as a change. 1 and 2 touch saving or need a design.

## Clicks, as walked

- A map inside a place: 7. Five people with a note and a pin each: about 30, plus typing.
- Find someone in a session: Ctrl+K, type, Enter. Show a found map: 2 more. A piece of fog: 4.
- Look up a secret: Ctrl+K, type, Enter, "Open the note", a long scroll.
- Publish check: 1 click, about three minutes on this computer. The commit button was not pressed.
- Player: the friend's link opens the story (0). Search: 3. Note: 1 and typing. Password secret: 2.
  Character key: 4. Save for offline: 3. After an update: "Refresh" (1), the note was still there.

## Tried that R-87 had not

Headless Chrome on Windows, a build of `content-next/` that passed every scan: paste notes (up to the
list, not imported), a full copy, a sound in a hidden area, a password secret and a character key,
Publish at 1024 wide, the update notice, "Get the latest atlas", "Remove the saved copy", Calm mode,
saving a player's notes to a file, and the whole atlas offline in Sandbox.

Not tried: applying a Sync, the commit button, a real phone, Safari, Firefox, a real print dialog,
installing as an app (the button shows; headless Chrome shows no prompt), and a screen reader.

## After the review (2026-12-24)

Both points of the reviewer were real. Each has a test that fails without the fix.

1. **Opening a secret took the keyboard from a player who had moved on**, to their notes for example.
   The focus now goes to the opened text only when it is still in the secret or nowhere.
2. **Fog said two opposite things about a map without fog that players don't get.** Under "Players
   don't get this map yet" it also said "The players see the whole map." It now says "Once they get
   this map, they see all of it."

R-89 was merged in without conflicts. It changes no file that this branch changes.

Checked again on a phone view of the site built from the merged tree, with invented secrets added to
a copy: the password box says "Password", a wrong and a right password, typing in "My notes" while a
secret opens, "Save all notes" and "Load notes", and search. The build passed every scan. Not checked
in the browser after the merge: the editor, so the new fog sentence is held by its test only.

## Provisional calls

- "Speak the words…" looked like deliberate flavour. It is changed because a DM tells players "the
  password is ...". "Unseal" and "The seal holds firm." stay.
- The focus also moves to the opened text when nothing has it: a player who only waits is still there.
- The fog warning says to close Fog and look at the map's settings. It has no button of its own.

## Checked

New or changed tests: `editor-finder.test.tsx`, `editor-fog-around.test.tsx`,
`editor-text-field.test.tsx`, `editor-task-bar.test.tsx` (new), `phone-bar-tools.test.tsx` (new),
`secretBlockView.test.ts`, `EntityPanel.test.tsx`. The task bar's rule is only held as a class there:
jsdom has no layout. Only the new and changed tests were run, by name.

By hand (2026-12-24): fixes 1 to 4 in the editor at 1366 by 768; 5, 7, 8 and 9 on a phone view of the
built site. Fix 6 by its test and the changed placeholder in the build.
