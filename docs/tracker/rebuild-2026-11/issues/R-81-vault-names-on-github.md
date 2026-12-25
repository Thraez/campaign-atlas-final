# R-81: A DM-only vault note's name must not ship from a GitHub build

Status: done (merged 2026-12-25)
Blocks: anything being published from `phase6-all`
Branch: `phase6-vault-names`
Model: Opus

## Problem

`.local-atlas/vault-names.json` lists the names of vault notes that Sync kept out of the atlas because
they are DM only. The build uses it to take those names out of links in player notes. The file is
ignored by git and exists only on the computer that synced. When GitHub builds the site
(`publish-atlas.yml`, `deploy-private.yml`), or on any other computer that has not run a Check, a link
in a player note to such a note shipped its name, and the scans could not see it either.

## What was built

1. **Sync takes the name out of what it writes.** In a note for players, a link to a vault note that is DM
   only and not in the atlas becomes "…", as in the build. The link's own words go too: they are
   often the name. So do an embed's `!`, a heading, a folder path. This covers the text and the settings
   players get (summary, race, tags, other names, credit, the players' half of the profile, ties players
   see). The vault is never changed.
2. **What only the DM reads stays**: links in DM blocks, in secrets, in the DM half of a profile, in
   DM-only ties, and in notes that are DM only.
3. **"Unchanged" compares the vault note as the copy would have it.** The hash in `atlas.vault` is of the text
   without those links. So a name that becomes DM only later, or stops being DM only, is a change of every
   note that links to it, and the next Check lists them. A hash of the whole text would let a name be guessed.
4. **`atlas.vault.linksOut`** counts the links taken out. Only a copy for players has it. It says "Sync looked
   through this one".
5. **A publish stops (exit 8)** when a note players get still links to a DM-only vault note (typed here, or an
   older copy), or when it came from the vault, was never looked through and links to a note that isn't there.
   The second is found on GitHub too. Sync lists such a note again. Both read everything players get of the
   note: text, title, summary, tags, other names, credit, profile and ties.
6. **A half-downloaded vault.** When a link in a note that once lost one is new, and its note is nowhere in the
   vault or the atlas, the note is held: "Is your whole vault on this computer?" `atlas:sync` stops for it.
7. **Without the list, the build log says so**: how many links to unknown notes it couldn't compare. No names.
8. **A link in a title.** The id and file name are made from the title, so "…" there is not enough. A note for
   players whose title links to a note they don't get is held, with a line that says to change the title.
9. Paste, undo, `atlas:sync` and the panel all go the same way.

Two related links shipped a hidden name too, for notes in `_dm` and for hidden notes elsewhere. Both are fixed:

- A path with backslashes (`[[Secrets\Grey Heron]]`) is read as one with slashes.
- `aliases:` at the top level of a hidden note counts beside `atlas.aliases`. Before, the second switched the
  first off, though Obsidian links by the first. A player note still shows only `atlas.aliases` when it has them.

## Where things are

- `scripts/atlas/takeOutNames.ts`: takes the links out.
- `scripts/atlas/editor-routes/importPlan.ts`: reads the vault twice, the second time as the copies would have
  it; `vaultNames.ts`, `noteLinks.ts`: which names.
- `src/atlas/import/vaultRecord.ts`: `linksOut`. `scripts/build-atlas.ts`: `vaultLinkProblems`.
- Docs: `docs/IMPORT_EXPORT.md`, `docs/VISIBILITY_AND_PLAYER_SAFETY.md`.

## Provisional calls (for Isak's look)

1. A link's own display text goes too (`[[Eel Bargain|the deal]]` is "…"). It is what the build does with every
   hidden link. The other way, keeping "the deal", reads better but can say the name.
2. A link typed in the editor to a DM-only vault note now stops the publish, where it only warned before. This
   computer would take it out, but GitHub wouldn't. That fits the decision: it warns only when the name was
   already removed. The preview for players stops for it as well.
3. The atlas's own copy shows the DM "…" too. The name is in the vault.
4. A link to a DM-only note that comes in with the same sync stays: the atlas then has that note, and every
   build knows it is hidden.
5. A new link to a note not made yet is held for a look, but only in a note that has a link taken out.
6. Setting a synced DM-only note to Players in the editor needs one more Sync before it can be published, if
   it links to a note the atlas doesn't have.

7. A title that links to a hidden note of the atlas holds the note too, not only one the vault alone has. The
   publish would stop for that name later anyway.
8. Only known file endings (pictures, sound, video, pdf, canvas) count as a file. A link to any other file, for
   example `[[plan.xlsx]]`, counts as a link to a note that isn't there.

## After the review

Four findings, all real, each with a test that fails without its fix:

- The publish check read only a note's text. A link in the summary, a tag, the credit or the profile of an
  unchecked copy shipped the name from GitHub.
- A link in the title came through Sync and shipped.
- A name such as "Mr.Vane" was taken for a file, so neither the half-downloaded check nor the publish check saw it.
- The first Check after this change took a renamed note for a new one. It now finds it by its old hash and lists
  it as renamed.

Found on the way: `type:` at the top level of a vault note is cleaned as well.

## Merge with phase6-all (17afec03)

One conflict, in `scripts/atlas/editor-publish/explain.ts`: both sides added a line of their own for one exit code.
Both stay: a campaign name that gives something away (exit 12, R-77), and the link to a vault note (exit 8, R-81).

## Checked

`src/test/build/vault-names-on-github.test.ts`: syncs an invented vault, lets git itself copy what it would
hold to a clean folder, builds that strictly and searches every file of the output. 11 of its first 14 tests
fail with the taking out switched off, and the 9 added after the review fail without those fixes. The related links: `hidden-link-names.test.ts`.

By hand in headless Chrome (Windows, hosting set to private for the test only): Check, sync, the vault note
missing and back again, a link typed into the note and Publish, the paste list, the player preview.

## Known limits

- A name in plain words, not a link, is found only by the publish check on the computer that syncs. So is a name
  written into a note here after its sync. A push by hand past Publish isn't checked for either.
- A first sync from a half-downloaded vault can't know a missing note is DM only. Publish does say that players
  will read the name.
- Links inside a secret stay as written: whoever opens the secret reads them.
- A copy that Sync never looked through and that is gone from the vault: take its dead links out by hand.
- The old editor's Sync (schema v1) doesn't do this. It is off while the atlas is public, and goes with R-67.
- As before: a link with a folder path to a note that doesn't exist keeps its path in the site's `atlas.json`.
  On screen only the last part shows.
