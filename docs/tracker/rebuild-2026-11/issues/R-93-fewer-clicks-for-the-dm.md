# R-93 Fewer clicks for the DM

Status: done (merged 2026-12-25)
Blocked by: nothing
Size: M
Branch: `phase6-fewer-clicks`
Model: Opus

The seven things R-90 left ("Left, most annoying first"), built in that order.

## What was built

1. **Show several people and places at once.** In "On this map", hidden pins have a tick box. With
   some ticked, a button per campaign (or one, for the campaign chosen at the top) says "Show to
   Lantern Road…". A window then says for which campaign, that players get it at the next publish, and
   lists each pin, its note, whether it is told as a rumour, that DM only parts stay hidden, and which
   secrets come locked with the words players see of them. Only the button in the window changes
   something. It is one undo step.
2. **The chosen campaign is remembered** on this computer. One that is gone is no choice.
3. **Secrets are in Find**, by what players see of them, by who they are for, and by their note:
   "ada secret" lists all of hers. Enter opens the note at that secret, the map stays.
4. **Preview as players opens on the map being worked on.** When those players don't get it, the
   preview opens at the start and says why.
5. **Place pin stays open after a pin**, with the keyboard in the search box. Enter takes the only
   match, or starts a new note when there is none. New notes keep the kind of the last one made.
   Closing the tool, or "Settings of this pin", shows the pin that was placed last. Ctrl+Z takes back
   the pin just placed; once something is typed in the search box, it is for that text.
6. **Pasted notes come into view** when they are added, and get the keyboard.
7. **The top bar stays one row** from 1280 wide. Below 1536 the trail of a deep map is "Ocean > … >
   map", with the maps in between under "…". The long name and the "Hidden from" chip shorten.

## How showing several stays safe

`src/editor/model/showMany.ts`. The change is made on a copy, and the build's own resolver says what
each campaign gets before and after.

- **Only what is ticked comes out:** the pin and its note. Something else that would come out, because
  the DM set it to be seen earlier and only the hidden note held it back (an area of the note, what
  that area hid, a route to the pin, another pin of the note), is **kept hidden** and set to DM only
  for that campaign. The window lists it, and a tick there lets it come too.
- **No other campaign gets anything.** When a note stops being DM only, a campaign that reads every
  note as it is marked would get it too. So what each campaign gets now is written down first, and it
  is checked afterwards. If anything would still come out, nothing is changed.
- **All or nothing for one pin.** A pin that would stay hidden (fog, a map not found, a hidden area)
  is left as it is, with its note, and the reason is shown.
- **Not from here:** a note that is DM only in the vault, one whose choices are out of date, one with
  a DM only part that isn't closed or another mistake that stops the build.
- A pin that was moved or changed since it was ticked is not ticked any more.
- **Ticks are for one round.** They are gone once the pins are shown, and when another campaign is
  chosen at the top. So nobody from the last round comes along to the next campaign.
- When the atlas changed under the window, nothing is shown, and the ticks stay.
- A name that something hidden also has is said, because publishing stops on it.

## Clicks

| What                                      | Before (R-90)                        | Now                         |
| ----------------------------------------- | ------------------------------------ | --------------------------- |
| Show five prepared people to one campaign | about 30                             | 8                           |
| The campaign, each time the editor opens  | 2                                    | 0                           |
| Look up a secret                          | Ctrl+K, type, Enter, 1, long scroll  | Ctrl+K, type, Enter         |
| Preview the map in view                   | 1, then 1 for each map on the way in | 1                           |
| Five new people with a pin each           | about 30, and typing                 | 13, and typing and 5 Enters |
| See what was pasted                       | a scroll                             | 0                           |

"Now" for the two rows of five was counted in the browser. The 13 has 2 for choosing "Person" once.
"Before" is R-90's count, or read from the screens; it was not walked again.

## Provisional calls

1. What would come along is kept hidden, and becomes DM only for that campaign. The other way, letting
   it come and only saying so, can't be taken back once players saw it.
2. Only pins can be ticked. An area, route or map is still shown from its own settings.
3. There is no "tick all": a DM should have picked each one.
4. One campaign at a time. For a second one, tick them again.
5. Find shows what players see of a secret, never the hidden text or the password, and does not search
   in them.
6. The kind of the last new note is kept until the page is closed, not on the computer.
7. After a pin is placed the tool stays open, also when it was opened from one note.
8. Choosing a campaign at the top clears the ticks, also when none was chosen before.
9. Delete does nothing right after placing a pin, as the keyboard is in the search box. Ctrl+Z does.

## Known limits

- At 1024 wide the top bar still has two rows.
- The window works out every campaign a few times. Measured on an invented atlas with 5,000 pins on 50
  maps, 100 of them on the map in view, and two campaigns: 0.2 seconds for 20 ticked pins.
- Nothing reaches players before the next publish, which takes about three minutes.

## Checked

Tests: `editor-show-many.test.ts` (new; what players get, against the build's resolver, with 40 rounds
of random settings), `editor-fewer-clicks.test.tsx` (new; on the whole page), and new cases in
`editor-map-panels.test.tsx`, `publish-screens.test.tsx` and `editor-import-panels.test.tsx`. Changed
for the new words or the remembered campaign: `editor-page.test.tsx`,
`editor-help-while-drawing.test.tsx`. Only new and changed tests were run.

By hand in headless Chrome (2026-12-24, 1366 by 768, invented notes that were taken away again): five
new people placed in a row; five shown to Lantern Road with an area that would have come along, saved,
and undone; two shown, and the built preview had those two and not the other three, the area's name,
the DM only text or the secrets' hidden text; Find to a secret; the campaign after a reload; the
preview on a map players get and on one they don't; pasted text; the top bar at 1920, 1440, 1366,
1280 and 1024 wide. The commit button in Publish was not pressed.

After the review (2026-12-24): the ticks that stayed, Ctrl+Z after a pin, and the refusal when the
atlas changed under the window each have a test that fails without the code. These were not tried
again in the browser.

Not checked: a screen reader, Firefox and Safari, and dropping several files on Paste notes in the
browser. The whole page in a large atlas was not tried, only the sums behind the window.
