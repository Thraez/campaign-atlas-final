# R-102 Names that differ only in letter case

Status: in-review
Blocked by: none
Size: S
Branch: `after-switch`
Model: Opus

Found by the review of R-101. Windows and macOS already stop these; on Linux two files came to be, of which the others
keep one. One check now answers "is this name taken" for all of them (`nameIsTaken`, `contentRoot.ts`):

- a new note `npcs/bram.md` beside `NPCs/Bram.md`;
- a deleted note's copy in `archive/`;
- an uploaded picture;
- the players' keys: no second file beside one in other letters. The safety check finds the keys in either, so a key
  written in a note is seen. The build still reads only `_dm/character-keys.yaml`.

The tests pass on Windows either way; GitHub's own run shows it for Linux.

Its review found that the first version looked for a free name forever when the folder itself was spelled in other
letters (`Archive/`), and refused a new note there. A folder in other letters is now no clash by itself.
