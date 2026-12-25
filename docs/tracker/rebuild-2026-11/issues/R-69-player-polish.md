# R-69 Player site: a walk through as a player, and the fixes

Status: done (merged 2026-12-25)
Size: L
Branch: `phase6-playerqa`
Model: Opus

The built player site for `content-next/` (campaign `main`, and the pages of `sandbox`), walked at
375x812 with touch, 768x1024, 1024x768 and 1440x900, in headless Chrome. The site has one theme
(dark). No hidden content was seen on any page: a link to a hidden map or note gives the same
"Not found in this campaign" as a link to nothing.

## Found and fixed

| Where                     | Found                                                                                        | Now                                                                                |
| ------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Every page below `/atlas` | The manifest and icon links were relative and gave a 404                                     | Absolute links; the build adds the one manifest link                               |
| Map                       | A region with a note opened a popup, a hover card and the side panel on top of each other    | Only the story opens                                                               |
| Map                       | A region without a note showed a white Leaflet label behind the popup, and a browser outline | The label is dark like pin names and goes when the popup opens                     |
| Map                       | Zooming out by wheel showed where routes and frames were cut off                             | Shapes are drawn half a screen past each edge                                      |
| Ruler                     | A click on a map frame while measuring entered that map                                      | It is a measuring point                                                            |
| Ruler                     | Could be turned on at the ocean, where it did nothing                                        | Off until a map is open                                                            |
| Side panel                | With the panel collapsed, a pin opened nothing you could see                                 | The panel comes back; the saved choice stays                                       |
| Welcome panel             | Said "press / to search", which did nothing                                                  | "search the atlas" is a button                                                     |
| Top bar                   | At 1024 the last map name was cut in the middle of a word                                    | Secrets and Credits are icons below 1280, the date and key hint wait for more room |
| Top bar                   | The last breadcrumb shortened first                                                          | It shortens last, and with an ellipsis                                             |
| Top bar                   | "⌘K" on Windows                                                                              | "Ctrl K" except on a Mac                                                           |
| Legend                    | "NPC" where the rest says "Person"; "click" on a phone                                       | "Person"; "tap"                                                                    |
| Search                    | Enter on a filter or on the Timeline link opened the first result                            | Enter presses what has the focus                                                   |
| Search                    | A bare "No matches."                                                                         | Says what was searched for, with a hint or a "Clear filters" button                |
| Search                    | The "all maps" button was hard to read as a filter                                           | "this map only", and only when a map is open                                       |
| Search, Timeline          | Counts stuck to the names ("PERSON4")                                                        | A gap, and a readable contrast                                                     |
| Sound                     | Emoji speakers and a blue slider                                                             | The site's icons and gold                                                          |
| 404 page                  | Grey, "Oops!" and a link that ignored the site's base path                                   | The site's look, with links to the map and home                                    |
| Load error                | Players saw the raw error and an `npm run` hint                                              | A plain sentence; the hint is for the DM build                                     |
| Browser tab               | Every page had the same title                                                                | "Browse · Lantern Road", "Oskmark · Lantern Road"                                  |
| Credits                   | "Back to atlas" went to the front page                                                       | Goes to the map                                                                    |
| Menu                      | Credits link and campaign name missing on some pages                                         | The same menu everywhere                                                           |
| Phone menu                | The offline text ran out of the drawer                                                       | It wraps                                                                           |
| Phone sheet               | A tap on a link opened a card you couldn't tap                                               | The link opens the story                                                           |
| Phone                     | Many buttons 15 to 36 px tall                                                                | At least 40 px, except the ones listed below                                       |
| Picture viewer            | The "1 / 3" counter lay under the close button                                               | It is on the left                                                                  |
| Keyboard                  | Map frames and regions could not be reached                                                  | Tab reaches them; Enter or Space opens; Escape closes a popup                      |
| Keyboard                  | The map pictures were empty tab stops in Chrome                                              | Skipped                                                                            |
| Keyboard                  | Closing a story lost the focus                                                               | It goes to the pin, or to the map                                                  |
| Keyboard                  | Some links had only the browser's thin outline                                               | One focus ring                                                                     |
| Screen readers            | Two filter fields, some icons and all frames, regions and routes had no name                 | Named                                                                              |
| Contrast                  | Picture credits and the counts on chips were below AA                                        | Pass                                                                               |
| Text at 200%              | The front page and the secrets page scrolled sideways; story titles were cut to a letter     | They wrap                                                                          |
| Offline texts             | Em dashes                                                                                    | Plain sentences                                                                    |

`content-next/` got two invented calendars and four dates, so the Timeline has two worlds to show.

Already fixed before this ticket: the second close button on the phone sheet, and Pellam Ferry under
Places.

## Left, and why

| What                                                                                   | Why                                                                     |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Line breaks in a story follow the note's own lines                                     | On purpose, as Obsidian shows them (`breaks` in `markdownCore.ts`)      |
| `atlas/revealed.json` gives a 404 when search opens                                    | Only a push writes that file. The "recent" filter hides without it      |
| Links in running text, and entry names on Browse, are lower than 40 px                 | Text links keep the text's height. On Browse the whole card is the link |
| At 200% text on a phone, the scale bar lies over Wander and the last breadcrumb is cut | Needs another layout of the map's corners                               |
| A date with a year and a month shows as the 1st of the month                           | The build writes the label; changing it is outside this ticket          |
| Unused letters in Browse's A to Z are faint                                            | They are disabled                                                       |
| The map is not fitted again when the side panel closes                                 | On purpose: the view stays where you left it                            |

## Not checked

- Real phones, Safari and Firefox, and a real screen reader (names and roles were read from the page).
- Pinch zoom, how the sounds sound, and the printed handout.
- The secrets page after signing in with a key.
- Fog, beyond opening the pages of `sandbox`.

## Provisional calls (for Isak's look)

1. A region with a note has no popup: the story is the answer.
2. On a phone, a link in the sheet opens at once, with no card first.
3. A collapsed side panel opens for a story and stays open until it is collapsed again.
4. The ruler is greyed out on the ocean, which has no scale.
5. The 404 page says "Off the edge of the map".
6. Secrets and Credits are icons only between 1024 and 1279 px.

## Look at it

1. `npm run atlas:publish:next`, then `npm run atlas:serve:next -- --port 4600`.
2. Open `http://127.0.0.1:4601/atlas?map=quessaly-world`. Click the green area at the bottom left:
   only the story of Saltmeadow opens.
3. Turn the ruler on and click twice inside the Oskmark frame: it measures and stays on this map.
4. Press Tab from the map: the frame, the area, the road and the pin light up in turn. Enter on the
   frame opens Oskmark.
5. Collapse the side panel and click a pin: the panel comes back with the story.
6. Open search, type `zzz`, then try "this map only".
7. Open `/atlas/timeline` and switch between the two worlds. Open `/nope/x` for the 404 page.
8. At 375 px wide: open a pin, tap a link in the story, close the sheet, open the menu.
