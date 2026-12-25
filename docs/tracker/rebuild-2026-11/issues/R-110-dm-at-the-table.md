# R-110 The DM at the table

Status: done (merged 2026-12-25)
Blocked by: none
Size: S
Branch: `dm-at-the-table`
Model: Opus

The first sessions with the real atlas come in February. The new editor was used as a DM would, in headless Edge at
1366 by 768, on a copy of the made-up content outside the repository: once preparing the evening before, once in a
hurry at the table. Clicks were counted. The seconds are a script's: a person needs longer to read and aim.

## Found and fixed

- **What you typed after "Write it" was lost.** A new note opened with the keyboard nowhere. An empty note now opens
  ready to type in. Ctrl+Z there still takes the note back until something is typed.
- **Showing one hidden place took three settings on two panels.** The pin first said "Still hidden", and the note's
  setting is far down its own panel. A hidden pin now has **Show to** and the campaign's name: it opens the window of
  R-93, which says what they get and that nothing changes for the others.
- **Fog could stop publishing without a word.** Fog over a map hides the maps inside it. When players have a note
  with the name of such a map, publishing stops, and only Publish said so. The Fog panel says it at once.
- **"Finish area" without a name** only gave a message in a corner, and the name typed next was lost. The keyboard now
  goes to **Name**. The same for a route.

## Clicks

| What                                            | Before                      | Now     |
| ----------------------------------------------- | --------------------------- | ------- |
| Find a place by name                            | 0 (Ctrl+K, type, Enter)     | 0       |
| Show that hidden pin and its note to a campaign | 5, and a scroll             | 2       |
| An improvised person with a line of text        | 6, 3 when the last was one  | 5 and 2 |
| Clear a piece of fog, campaign chosen           | 2 (**Fog**, and the stroke) | 2       |

The script needed about 3 seconds for finding, and 4 for the person.

## Held as it should

A new pin, note and area start hidden. Undo and redo took back a secret, a fog stroke and a setting. A drawing left
half done is offered back. The chosen campaign is remembered. Showing the pin to one campaign wrote "DM only" for the
other. Preview as players was built, and its safety checks passed; how long the first build took was not timed.

## Left for the DM to decide

- At the table a change reaches players only after Publish, a merge on GitHub and a build of some minutes. The editor
  says "Commit and push for publishing" and "merge the pull request": not a DM's words.
- A map and the note about it often have one name. With fog on the bigger map that stops publishing. The rule keeps
  hidden names safe, but at the table it is in the way.

## Known limits

- Only the made-up atlas was tried, with one mouse and no touch.
- No password secret was filled in, and the commit button in Publish was not pressed. So the way to the players' site
  was read, not walked.
- Find puts an area on another map before the place, when both start with what was typed. One more letter helps.

## Checked

Five new cases in `src/test/editor/editor-fewer-clicks.test.tsx`. Four failed before the change; the fifth holds that
Ctrl+Z in a text that was typed in stays with that text. The first three fixes were then tried in the browser, and
the fog message was read there; the name of an area or route was checked by its test only.
