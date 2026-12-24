# R-84: the atlas holds at size

Status: in progress. Stopped part way at the usage limit (2026-12-24). Not reviewed.

An invented world of some 2,000 notes, 50 maps and 5 campaigns (`scripts/dev/generate-scale-world.ts`,
`scripts/dev/scaleWorld.ts`), to find what gets slow and set limits.

## Built

- **Publish check:** looks things up in a table instead of searching the whole list for each one.
- **Build:** character secrets are sealed at the same time instead of one after another.
- **Scans:** the campaign scan skips the decoding of plain text that has nothing to decode, and looks at a text
  that is there many times once. The scan for hidden names does the same with words. Both must find exactly
  what they found before: the review must look hard at `decodeForSearch`, `jsonStrings` and `wordsOf`.
- **Character key on a phone:** all of a character's secrets are tried at the same time.
- **Editor:** links into a note are worked out once per change, not at every letter. Typing compares fewer notes.
- **Found on the way:** the warning for a big picture named the DM's own file in a campaign's build report. It is
  kept from the player report now, and its advice is in plain words.

## Measured (on a busy computer, other teams were testing)

|                                      | Before                    | After            |
| ------------------------------------ | ------------------------- | ---------------- |
| Publish of all 5 campaigns, 76 scans | 795 s (some scans failed) | 639 s, all clean |
| of which the scans                   | 326 s                     | 230 s            |
| Atlas build, strict, one campaign    | not kept                  | 38 s, 487 MB     |
| Most memory (the scans)              | 1.5 GB                    | 1.5 GB           |

The five site builds take 40 to 55 s each and are the largest part that is left.

## Still to do

1. Find out which scans failed before, and why, and that it wasn't the new code that silenced them.
2. First load and search on a phone slowed four times; the size of the first load.
3. The editor: opening, typing in Notes, moving a pin, undo, save. The first screens looked good.
4. Limits for each, in this ticket.
5. The small version as a normal test that checks work grows in step with size.
6. Look whether the five site builds can share work without sharing content.
7. Review.
