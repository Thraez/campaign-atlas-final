# R-99 Loose ends: notes still found, what came back, messages, narrow screens

Status: done (merged 2026-12-25)
Blocked by: nothing
Size: M
Branch: `phase6-loose-ends`
Model: Opus

## 1. A note is still found though its pins are hidden

A note set to Players ships, and players find it by search or a link, even when every pin of it is
DM only, under fog, in a hidden area, or on a map they don't get (ADR-0004, rules 6 and 9). That rule
stays. The editor now says it, per campaign, in one sentence with a button that sets the note to DM
only for that campaign:

- in the note's "Who sees the note", which is also in the pin's settings and those of an area with a note;
- on a map seen as one campaign ("Seen by"), beside the key: one line for the notes with a pin on that
  map, with the list behind "Show which";
- in the Publish check under "Worth a look": one finding for each campaign, first in its list, with the
  notes and where their pins are. It stops nothing. Setting a note to DM only there means the check no
  longer fits, so the commit button waits for "Check again".

The hidden-area and fog panels keep their own line, in the same words.

Which notes: `searchOnlyNotes`, new in `resolveCampaign.ts`, so the build's own resolver decides. The
editor reads it through `Verdicts.searchOnly`, the Publish check directly. Not in it: a note without any
pin (it is meant to be found by search), one with a pin these players see, one linked to an area they
see, and one with the id of a map they see. No player output changed.

Code: `panels/SearchOnly.tsx`, `panels/WhoSeesNote.tsx`, `publish/JobParts.tsx`,
`scripts/atlas/editor-publish/leftOut.ts`.

## 2. Earlier versions says what came back

"The ocean, and where maps lie on it" alone said Done and changed nothing when its maps were gone. Now
it names the maps whose place doesn't come back (not in the atlas, or inside another map now) and offers
to tick their world too. When nothing at all would change, it says so and the button stays off. After a
restore: "Brought back: ..." with what, then what was not.

## 3. From R-96's list

- **Narrow window.** Under 700 wide the editor says it needs a wider screen, with "Go on anyway". It
  lies over the editor, so a drawing or a note being typed is kept.
- **Preview as players** in a tab of its own has no offline button and logs no warning. The preview's
  server says it is a preview in a `Server-Timing` header (`atlas/previewMark.ts`). A tag in the page was
  refused by the safety scan, rightly, so the page is the same as the published one.
- **A sound** goes by its own name, else its area's, else its file's, everywhere (`soundName`).
- **Messages** (`shell/say.ts`): one that only tells something is replaced by the next. An error stays
  until it is closed or something else is done. One with an Undo stays until it is closed, used, or no
  longer the last step.

## 4. After the review

Both findings were real and are fixed:

- The Undo in a message takes back its own step and no other. A click on it while it faded out, just after
  a name was saved by leaving its field, undid that name. It now says "You have done more since". A double
  click takes back one step, not two.
- An error that came while an older one faded out was lost with it. Each now is a message of its own. "Not
  saved yet" had the same fault and is fixed the same way.

`phase6-all` at 1b7cc18f was merged in (R-94, R-96, R-97, R-100), without conflicts. What Reload says
(R-97) now goes through `say.ts` too: its error stays until something else is done.

## Provisional calls

1. Setting a note to DM only is one undo step, as in "Who sees the note".
2. The line in "Seen by" is not shown while a tool needs the map, nor beside the fog panel.
3. A sound the DM named keeps that name, also when it follows an area.
4. "Players now see what was hidden before" stays until closed or undone (was 15 seconds). A drawing
   that wasn't kept still offers "Go back to it" for 15 seconds: closing a drawing is common, and it is
   not an Undo.
5. "Go on anyway" holds until the page is loaded again.

## Known limits

- A map's story that shares only the map's name, not its id, counts as found only by search when its pins
  are hidden. What the line says is still true.
- The editor still has no phone layout: after "Go on anyway" at 600 wide it works, but little of the map is left.
- The old warning of the command-line build names only notes in hidden areas (`hiddenPinNotes`).
- A browser that doesn't pass `Server-Timing` to the page shows the offline button in a preview, as before.

## Checked

In headless Chrome on the test world, which was restored after: the pin's and the note's settings, "Seen
by" with one and two notes, the Publish check (list, hide a note, "Check again"; the commit button was
not pressed) and its downloaded report, the ocean with its map gone and brought back, the narrow window, the preview in its frame
and in a tab of its own, sound names, and messages with an Undo. After the merge: the Undo clicked with a
name still being typed, an error that stays, an area whose note is still found, and a note that can't be
read (R-97) in a wide and a narrow window. What Reload says was not tried in the browser.

Tests, run by name, not as a whole suite: `editor-still-found.test.tsx` and `editor-say.test.tsx` are new. Changed:
`resolveCampaign.test.ts`, `pwa.test.ts`, `editor-history-panel.test.tsx`, `editor-page.test.tsx`,
`editor-preview.test.ts`, `editor-publish.test.ts`, `editor-warn-side-effects.test.ts`,
`publish-screens.test.tsx`. Two old expectations changed with the behaviour: a message about a delete
goes away once something else is done (it used to stay and answer "You have done more since"), and a
sound that follows an area shows the area's name where it showed the file's.
