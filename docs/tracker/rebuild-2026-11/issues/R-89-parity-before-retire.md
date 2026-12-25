# R-89 The new editor against the old one, before the old one goes

Status: done (merged 2026-12-25)
Blocked by: R-71, R-72, R-73, R-82
Size: S
Branch: `phase6-parity`
Model: Opus

[R-70](R-70-retire-old-editor.md), section 1, lists 36 things a DM would lose with the old editor. Each
was looked up in the code, and all but the ones marked "tests" were used in a browser. **All 36 are there
now**, built in R-71, R-72, R-73 and R-82. None of them was dropped. Two small faults were found and fixed
here. The old editor and `content/` were not touched.

## The 36, one by one

"Tests" means not seen in a browser this time: earlier tickets built and tested it.

| #   | What                               | Now                                                                                         |
| --- | ---------------------------------- | ------------------------------------------------------------------------------------------- |
| 1   | Secrets, by character or password  | There (R-72): under a note's text. Both opened in the preview, a wrong password didn't      |
| 2   | Command-line Sync                  | There (R-73): `npm run atlas:sync` uses the panel's own rules on the new format             |
| 3   | Filter pins                        | There (R-71): On this map, by kind, who sees it, kind of note and tag; "Notes with no pin"  |
| 4   | List of pins with a jump           | There (R-71): On this map                                                                   |
| 5   | Lists of areas and routes          | There (R-71): On this map; a click brings the whole shape into view                         |
| 6   | One list per kind of note          | There (R-72): Write note, with search, order by date and "On a map"                         |
| 7   | Note in the wrong place, "File as" | There (R-72): on top of the notes list. It sets the type, the file stays                    |
| 8   | A point in the middle of a route   | There (R-71): drag a small dot, or + in the list; right-click takes one away                |
| 9   | A stop at a pin                    | There (R-71): drop the point on the pin, or pick the stop in the list                       |
| 10  | A route's description              | There (R-71): "Your own notes about it". Never built for players                            |
| 11  | Move a whole area                  | There (R-71): the middle handle, or two numbers. Sound areas have the handle too            |
| 12  | Copy an area or a route            | There (R-71): the copy starts DM only                                                       |
| 13  | List of fog shapes                 | There (R-71): "Shapes in the fog", with a bin for each                                      |
| 14  | Exact reach of a round reveal      | There (R-71): a number under Brush size                                                     |
| 15  | Hide pictures or areas             | There (R-71): View, on the canvas. Also routes and pins                                     |
| 16  | Ruler and small map                | There (R-71): on the canvas, and in View                                                    |
| 17  | Many maps at once, SVG             | There (R-71): Add map. The zip file stays dropped (R-70, section 2)                         |
| 18  | Fitting a map's pictures           | There (R-71): Pictures of a map                                                             |
| 19  | Pictures in a note's text          | There (R-72): `![[` or the picture button                                                   |
| 20  | Delete a picture                   | There (R-72): World settings, Pictures and their credits. Only one nothing uses; Undo works |
| 21  | Previews, size, what uses it       | There (R-72): the same list                                                                 |
| 22  | All credits on or off              | There (R-72): the same list                                                                 |
| 23  | Highlight, footnote, table, ...    | There (R-72): More, over the text                                                           |
| 24  | Templates                          | There (R-72): More, Template                                                                |
| 25  | Ctrl+B, Ctrl+I, Ctrl+K             | There (R-72)                                                                                |
| 26  | What Sync must skip                | There (R-73): "Never read". Fixed here, see below                                           |
| 27  | Type, who sees it, folder in Sync  | There (R-73): per new note. Opened, its choices by tests                                    |
| 28  | "Select all overwrites"            | There (R-73): "Tick all overwrites", but none that changes who sees a note. Tests           |
| 29  | The check report                   | There (R-73): copy, download, and the check before this one                                 |
| 30  | Tips and what passed               | There (R-73): in Publish                                                                    |
| 31  | "Recently revealed"                | There (R-73, R-82): the check writes it, per campaign. Its place on the site by tests       |
| 32  | Ctrl+Y, Ctrl+S                     | There (R-73)                                                                                |
| 33  | Links to a panel                   | There (R-73): `?panel=calendar&world=...`, the link the timeline uses                       |
| 34  | Link to the player pages           | There (R-73): Keys and help                                                                 |
| 35  | Typing a sound file's name         | There (R-72): also a web address. Typing one by tests                                       |
| 36  | Copies from before the last saves  | There (R-82): Earlier versions. Opened, bringing back by tests                              |

R-70, section 5, asks two more things: the timeline's link (line 33) and a way to open the test world
(`npm run dev:test-world`, R-73). Both are there. So are the safety tests its section 7 wants "first" for
uploads and vault pictures: `editor-upload-metadata`, `editor-vault-picture-copy`, and for step 2
`editor-build-lock`.

## Fixed here

- **A skipped folder looked as if Sync would read it.** It stood under "Folders to read" with its number of
  notes and could be ticked. With only that one ticked, Check could say that the vault and the atlas
  say the same. Now it says "Skipped: it is under Never read", can't be ticked, and is not asked for. Off
  the list again, it is ticked as it was. A folder counts as skipped only when none of its notes is left: the
  server counts them with the rules Sync itself uses. So `Sketches/*.md` skips the loose notes of Sketches,
  and its subfolders are still read (found in review). The number beside a folder is what Sync will read.
- **The words about a sound's shape** left out its middle handle, which moves it all.

## Decisions

1. `atlas:sync` stays, beside the panel. It writes only what the panel ticks by itself and stops when
   a note needs a look, so it can't show players more than the panel would.
2. Nothing of section 1 is dropped. What only gave a second button for the same thing is in R-70,
   section 2, and stays dropped: the import wizard, nudge buttons for pins, "place next", moving an area to
   another map.
3. Provisional: a folder stands as "Skipped" also when its last notes are in a folder that Sync always
   skips, such as an archive. The hint under "Never read" names those.

## Known limits

- Several maps added at once land in the middle of what is on screen, over maps that lie there. They
  are hidden from players; Move beside each name places them.
- Sync can't write while the atlas is public. In the browser only its check was used; writing was tried
  with the command, on a private copy of the test world.
- The live `content/` is still in the old format, so `atlas:sync` there still takes the old way until the
  switch (R-67).
- Still open in R-70, not looked at here: `publish-check-build-parity` is trimmed in step 1, and build
  refusals 3, 5, 6 and 7 need tests on the new format before step 3.

## Checked

In headless Chrome on the test world (2026-12-24, 1400x850): every line above not marked "tests". Preview
of both campaigns. Lantern Road's `atlas.json` held neither the hidden texts, the password, the key nor the
character's name. Moving a hidden area away named what players would now see, with Undo. Publish's check
passed 44 of 44; "Commit and push" was not pressed.

A second round at 1024x768: nothing ran off the side in Sync, a note, the notes list, the map tree or Publish.
With an invented vault, `Sketches/*.md` under "Never read" left Sketches tickable with 1 note, and Check
brought in the note of its subfolder; `Sketches` skipped it whole. A new note's type, folder and who sees it
could be changed. Used from More: highlight, footnote, code, task and table. The callout kinds were only
opened. The publish report was copied and downloaded.

Not used in a browser: writing a Sync, "Tick all overwrites", typing a sound file's name, bringing back an
earlier version, "Recently revealed" on the site, a route's notes and the + in its list.

Tests changed: `src/test/editor/editor-import-panels.test.tsx` and `src/test/import/vault-folders.test.ts`.
Only the new tests were run, by name, and they pass. The rest runs in bulk.
