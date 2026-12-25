# R-104 A picture named `.fog.png` is checked like any other

Status: in-review
Blocked by: none
Size: S
Branch: `after-updates`
Model: Opus

Found by the review of R-95; older than it. `planMapImages` (`scripts/atlas/build/campaignStore.ts`) skips every
file whose name ends in `.fog.png` when it looks for a fogged map's pixels under other bytes. It means the pictures
the build baked itself. An open map whose own source picture has such a name is skipped too, so a copy of a fogged
map saved again under that name would ship. An identical copy is still caught.

## Done when

- Only the files this build baked are skipped, by what it wrote and not by name.
- A test: an open map with `copy.fog.png`, the fogged map's pixels saved again, stops the build. So does a damaged one.
- The messages about a note's picture don't print the file name of a hidden map's picture in a player build
  (`noteImages.ts`, `fail`), or it is written down why that is fine.

## Decided

A message about a note's picture keeps printing its file name: the note itself names that file, and without it the
DM can't tell which picture to repair. It is printed only where the site is built, never in the site.
