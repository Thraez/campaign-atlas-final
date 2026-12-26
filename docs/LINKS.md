# Links that last

These addresses are a promise: they stay as they are, and a link to one keeps working after a rename.

- A note: `/atlas?c=<campaign id>&entity=<note id>`
- A map: `/atlas?c=<campaign id>&map=<map id>`

A site in a subfolder has its folder in front. `c` may be left out. `cx`, `cy` and `cz` (where on the map, and how
close) may follow. A note or map these players may not see, or one that isn't there, opens the map
and says that the link leads to something the atlas doesn't show, whichever it is.

## What keeps a link working

- Renaming a note or a map in the editor changes its title, never its id.
- A note's id is `atlas.id` in its properties. A note written by hand without one is named by its title, or by its file
  name if it has no title. Give it an `id` before you rename it outside the editor.
- When the id does change, the old one belongs in `formerIds`: in a note under `atlas:`, for a map beside its `id` in
  `world.yaml`. Sync writes it when a vault note that players see gets another `atlas.id` and
  keeps its file. By hand:

  ```yaml
  atlas:
    id: odd-fennick
    formerIds: [the-lamp-boy]
  ```

- A synced note that gets another name in the vault gets a new id by itself, but only when it was never published and
  nothing in the atlas points at it. Otherwise it keeps its id, and Sync says so. To change that id, give the vault note
  another one (`atlas:`, `id:`) and sync. It comes in as a new note that the old link still opens. Then delete the old one.
- If a note was renamed in the vault and its text changed before the same Sync, Sync sees a new note. Write the old id
  in `formerIds` yourself.

## If the old name gave something away

The site never holds a former id, only a mark made from it that can't be read back. Someone who has the old link, or
guesses the old id exactly, does get to the note. To end that too, take the id out of `formerIds`, in the vault's copy
as well: the old link then opens the map like any other that leads nowhere.

A former id is passed over, with a warning in the build, when a note or map has that id today, when two claim it, or
when it is the name of something these players may not see.

The test is `src/test/links-that-last.test.ts`. The code is `src/atlas/formerAddress.ts` and
`scripts/atlas/build/formerAddresses.ts`.
