# R-107 Links that last

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `lasting-links`
Model: Opus

Part 1 of R-80. Players paste links to a note or a map in their chats. After a rename the old link must still open it.

## What was found

- An address names a note or map by its id (`?entity=`, `?map=`). An unknown id opens the ocean with "Not found in this
  campaign" and drops the rest of the link.
- Renaming in the editor never changes an id: a map keeps its own, and a note without one gets the old one written
  first. The step to schema v2 keeps ids too.
- An id does change when a note without `atlas.id` gets another title or file name outside the editor, when the DM
  writes another id by hand, and in a Sync when the vault note gets another `atlas.id`. A vault note renamed and changed
  before the same Sync comes in as a new note.

## What was built

- `formerIds`: under `atlas:` in a note, beside `id` on a map in `world.yaml`. Sync writes it when the vault gives a
  note another id, with the ones the old note had, and later Syncs keep it. Not when the old note is still in the vault, when the atlas
  has the new id already (another note took the file's name), or when players couldn't see the old one.
- The build gives each note and map that ships a mark of its former ids (`former` in `atlas.json`): 200,000 rounds of
  PBKDF2, another mark in each campaign. The viewer works out the mark of an id it doesn't know, only then, and puts
  today's id in the address.
- The promise is `docs/LINKS.md`; `src/test/links-that-last.test.ts` guards it.

## Safety

- The old id itself never ships: it may be the name the DM took away. The shape scan stops a `former` that isn't a mark,
  and any `formerIds`. The markers of R-85 cover both.
- Only what ships to a campaign gets marks there.
- Passed over, with a warning: an id a note or map has today, hidden ones too; one that two claim; one that is the name
  or id of something these players may not see.
- What is left: someone who guesses the exact old id gets to the note, as someone with the old link does. Taking the id
  out of `formerIds` ends both.

## Not done

- A note deleted from the vault, whose file name another new note takes before the same Sync, still passes its id on
  when players could see it. So does one without `atlas.id` that was renamed and changed. The file name is all there
  is to go by. Once the atlas's old note is deleted, the old link then opens the new note.
- When the DM deletes the atlas's old note before the Sync that brings the new id, the old id isn't written down.
- Nothing links the old and new note when a vault note was renamed and changed before one Sync. The DM adds the id.
