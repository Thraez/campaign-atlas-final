# R-106 The first Sync, rehearsed

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `first-sync`
Model: Opus

The first real Sync (`docs/tracker/tidemarrow/`, ticket 01) waits for a private repository. This plays it with an
invented vault of about 150 notes, as messy as a real one (`src/test/helpers/messyVault.ts`), through the editor's
own routes into a new world. Then the strict player build and the scans of the stores run, and a second Sync after
edits, a rename, moves and a delete. It stays as a test: `src/test/sync/first-sync-rehearsal.test.ts`, about 20
seconds.

## Found and fixed

- **A DM-only name could reach players.** A Mac may write "É" in a file name as two signs. A link to such a DM-only
  note wasn't known for one, so Sync left the name in the note. Publish stopped on it where the vault's names are
  known, but GitHub doesn't have them. `looseNameKey` now reads both the same.
- **`#dm-only`, a `> [!dm]` callout, a heading "DM notes".** The atlas hides nothing for them, and in `01_Lore` and
  `02_Regions` such a note came in ticked, for players. Now it isn't ticked, and the list says why.
- **A note over 1 MB, or one that can't be opened, was left out without a word.** Check names it.
- **Pictures left out were only counted.** They are named, with the note and the reason.
- **A note embedded in another (`![[Low Quay]]`) vanished** and was counted as a picture. It stays as a link. A file of
  a kind the atlas can't show (.heic, .excalidraw) is taken out and named, so that players don't read its name.
- **Two notes with one name** looked the same in the list. Each says where it is and how to have both. Once one is
  in, the other says that ticking it takes that one's place.
- **A note that can't be read** says on which line and why. A name with no letter from A to Z said "It has no name".
- The same picture twice in one note was stored twice.

## Held as it should

Pins, an edit made in the editor and a note written in the editor survive the second Sync. A rename or a move keeps
the note's file. A note moved from a player folder to a DM one is held. A deleted one goes only when ticked.

## Known limits

- A note moved out of the four folders, to the DM's own, is listed as gone, not ticked: until the DM ticks it, players
  keep the copy.
- The scans ran on the campaign stores, not on built sites.
- The real vault wasn't looked at. Its own habits may differ from the invented ones.
