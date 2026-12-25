# R-75 Review of the merged phase 6: editor, publish, sync and hosting

Status: done (merged 2026-12-25)
Blocked by: R-63 to R-69, H-01 to H-04 (reviewed as merged on `phase6-all`)
Size: L
Branch: `phase6-review`
Model: Opus

A second look at everything phase 6 had merged by 2026-12-23: once for plain bugs (lost edits, races,
Windows, half-done writes) and once as an attacker (DM text, keys or another campaign's content reaching
players, a commit or a stranger). Each finding below has a test or a run that showed it. Fixes are small and local.

## Findings, all fixed

### Players could get what the DM hid

| What happened                                                                                                                                                                                                   | Fix                                                                                                                 | Test (`src/test/editor/` unless named)               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A vault note that hides itself in a way the atlas doesn't read (`visibility: [dm]`, an empty value, `visibility: dm` or Obsidian's `publish: false` outside `atlas:`) got its folder's rule, so could be shown. | It is DM only. The folder rule is only for a note that says nothing (`stagingState.ts`).                            | `editor-import-attacks`                              |
| A pasted note with an unknown "who sees it" lost that word.                                                                                                                                                     | It is DM only.                                                                                                      | `editor-import-attacks`                              |
| Pasted text without a title was named after its first line, also when that line was in a DM-only part.                                                                                                          | The name comes from the first line outside those parts.                                                             | `editor-paste-attacks`                               |
| A title with a DM-only mark in it (`%%…%%`) went into the note's web address.                                                                                                                                   | The note is refused, in the editor, Paste and Sync, with the reason.                                                | `editor-import-attacks`                              |
| Two vault pictures with one name: a note could get the wrong one. A picture in a folder the DM told Sync to skip was copied anyway.                                                                             | The picture beside the note wins. A skipped one is refused.                                                         | `resolve-vault-image-place`, `editor-import-attacks` |
| "Players now see what was hidden before" missed notes, sounds, undo and redo, and an edit made right after. Its Undo could take back another step.                                                              | It checks notes too, after every edit, undo and redo. The button works only for its own step and says so otherwise. | `editor-warn-side-effects`, `editor-random-edits`    |
| Keep mine: "players" written by another program counted for a campaign made here.                                                                                                                               | It counts for the campaigns that program knew.                                                                      | `editor-keep-mine`                                   |
| An area being drawn was shown to a campaign that came back (redo) meanwhile.                                                                                                                                    | The tool keeps who may see it, not who may not.                                                                     | `editor-unsaved-work`                                |

### Publish could send something else than what was checked

| What happened                                                                                                                                             | Fix                                                                                                                                   | Test                                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| A commit hook could add files to the commit. A commit that was refused afterwards stayed, and the next publish sent it.                                   | The commit is looked at again before the push, and undone when it holds anything but the checked content. The files stay as they are. | `editor-publish-attacks`                  |
| A change made and taken back during the check left it green, though the sites could hold it.                                                              | The check is red.                                                                                                                     | `editor-publish`                          |
| The players' keys were sent if git already followed that file.                                                                                            | Refused, also when only an earlier commit has them.                                                                                   | `editor-publish-attacks`                  |
| Notes git ignores or is told to look past, and a repository inside the content folder, were passed over in silence.                                       | Refused, with their names.                                                                                                            | `editor-publish-attacks`                  |
| The push took tags along if git was set up so.                                                                                                            | It never does.                                                                                                                        | `editor-publish-attacks`                  |
| A computer that was only behind made a needless branch. A refused ssh key was called "offline". The words of a failing check were read as a git conflict. | Each says what it is.                                                                                                                 | `editor-publish-attacks`                  |
| Every note with a secret was listed as changed each time. A changed world, calendar, ocean or campaign was not listed.                                    | Secrets are compared without their random parts. The four are listed.                                                                 | `campaign-changes`                        |
| Nothing said that a secret for one character is missing from a site built on GitHub.                                                                      | A warning in Publish.                                                                                                                 | `editor-publish`, `build/note-secrets-v2` |

### Private hosting

| What happened                                                                                                                      | Fix                                                             | Test                     |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------ |
| The test world and the real one both have a campaign `main` and share `dist-campaigns/`: one could be sent to the other's address. | The campaign's name must match too.                             | `private-hosting/deploy` |
| An upload that failed at the end was not looked at, though the files could be up and open.                                         | If something new is up, the "can strangers open it" check runs. | `private-hosting/deploy` |
| A key pasted with a line break was printed in the error.                                                                           | Refused before it is used, without showing it.                  | `private-hosting/deploy` |

### Work that could be lost

| What happened                                                                                                                                                | Fix                                                                              | Test                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------- |
| A name typed for one map was lost, or put on the next one, when the wheel went to another map. The same for the DM's words about a route.                    | A field reports what was typed when it goes off the page (`panels/useDraft.ts`). | `editor-unsaved-work`, `editor-text-field`        |
| Closing the page did not ask about a field still being typed in.                                                                                             | It asks, and saves it.                                                           | `editor-unsaved-work`                             |
| Text typed in a note while a picture uploaded was overwritten.                                                                                               | The picture goes into the text as it is then.                                    | `editor-unsaved-work`                             |
| Keep mine lost an edit made while it read the disk. Undoing typing in one note put an older text back in another.                                            | Both use what is there now.                                                      | `editor-keep-mine`                                |
| A line across the page or a blank at the top of a note's text was read as its settings or dropped.                                                           | A blank line goes before it.                                                     | `editor-note-text`                                |
| Undo with the Campaigns panel open could break the page.                                                                                                     | Fixed.                                                                           | `editor-unsaved-work`                             |
| When a write failed half way, the files after it were not put back.                                                                                          | Every other file goes back, and the message says how many could not.             | `editor-import-attacks`                           |
| A note not saved as UTF-8 was replaced by an import, or rewritten by the migration, with its letters lost.                                                   | Refused by name.                                                                 | `editor-import-attacks`, `migrate/migrateNotUtf8` |
| Sync mixed up notes with the same text: a new one was left out, or the wrong one was followed. One renamed and edited in the vault lost the DM's edits here. | It prefers the same file name, and holds the renamed one for a look.             | `editor-import-attacks`                           |
| Sync wrote notes the build then stopped on (an open `%%`, a file link).                                                                                      | Held, with the reason.                                                           | `editor-import-attacks`                           |
| A tick for one held note still counted when a new title made it another note.                                                                                | It asks again.                                                                   | `editor-paste-attacks`                            |
| Names Windows keeps (`con`, `aux`) were used for files. Two worlds could differ only in letter case.                                                         | Another name; refused.                                                           | `editor-import-attacks`                           |

### The editor's own server

- Another site's page could make it open any path (an `<img>` sends no Origin). Refused by
  `Sec-Fetch-Site` (`editor-import-attacks`).
- A folder linked into itself in the vault was read round and round. Links in a vault are skipped.

## Also from the last check of this branch (2026-12-24)

- The words about a route had the same fault as a name (above). They share one hook now.
- After "Undo" on the warning, "The Murkwater is deleted" stayed on screen. Now one message says what was
  undone, and the warning goes when its step is undone at the top.
- After an undo that shows something, "Use Redo at the top" was wrong once more was done, since Redo is
  empty then. It says so now.

## From the review of this branch (2026-12-24), all three real and fixed

- Publish sent the players' keys, or a file outside the atlas, when they were committed and removed again on a
  branch that was merged in: git passes over such a branch unasked. It now looks at every commit
  (`editor-publish-attacks`). What was merged in from `main` itself is still no reason to refuse.
- A vault note that hides itself with a capital letter (`Visibility: dm`, `Atlas:`, `Publish: false`), or with
  one flat key (`atlas.visibility: dm`), was still shown in a player folder. It is DM only
  (`editor-import-attacks`).
- Sync swapped two notes with the same text when their folder and one name changed together. Notes that kept
  their file name are matched first. When it is still a guess, the note is held and the DM is asked
  (`editor-import-attacks`).

## Tests that stay

- `editor-saves-each-job.test.ts`: each job on the map, one per line, saved through the real routes, read by a
  second window (the same data) and by the build (nothing new reaches players). Then undone and read
  again. Closes `editor-job-save-tests` in R-79.
- `editor-random-edits.test.ts`: random edits. After each, what the editor says players get is what the build
  makes of the files, and whatever an edit shows by the way is named. 3 seeds normally; `SEEDS=60` passed.

## Attacked without finding anything

- Odd file names and files moved across the content folder's edge; a file only a merge brought in; a
  password in the remote's address.
- Writing or reading through a linked folder.
- Fog at each edge of the map (the fault found there was fixed on `phase6-all` first; its test stays).
- The text a note gets from the editor: 39,000 random texts, each read back the same.
- Stopping the server on Windows also stops the publish it started.

## Provisional calls

1. Sync skips links (shortcuts to folders) inside a vault, also when they stay inside it.
2. A vault note with `visibility: player` outside the `atlas:` block still follows its folder's rule.
3. A secret for one character is never listed as a change in Publish: the published side never has it.
4. The warning about such a secret shows each time, also when the site is not built on GitHub.
5. A note whose `atlas:` block has a setting with a capital letter is DM only, also beside the right one
   (`visibility: player` and `Visibility: dm`). Outside the block the right one in the block wins.
6. When Sync can't tell which of several notes with one text was renamed, all of them are held. The DM can tick
   the guess, or write something in the note in the vault first, which makes it a new note.
7. A failed commit's words are shown under "details", not explained: they come from the repo's own checks.

## Known limits

- A picture whose name only matches elsewhere in the vault is still the first one found.
- The guards on Publish and hosting were tried on temporary repositories and a pretend Cloudflare, never
  on the real ones.
- The warning about a secret for one character was seen in tests only, not in the browser.
- A finished Sync was not done in the browser: it is off while the atlas is public. Its routes are tested.

## Checked

By hand in Chrome (2026-12-24, Windows, `content-next/`): a map's name and a route's words typed, then the
wheel to another map; a hidden area deleted, undone from the warning, done again, and the late Undo; draw an
area; Sync's list with notes that hide themselves or can't be used; pasted text that starts with a DM-only
part; text typed while a picture uploads; Undo with Campaigns open; the whole Publish check (the
commit button was not pressed). Keep mine after another program changed the same note, and closing the page while
typing in a field: it asks, and the text was saved.

The code of the merges before this branch (`git show --remerge-diff`, 2026-12-24): every merge listed; the
conflicts in `scripts/` and `src/atlas/` read for the merges of the scale, safety, switchover, notes and map
work, and this branch's own. Nothing was lost there. Conflicts in the editor's screens in older merges were not read again.

The service worker made for sites behind a sign-in: its rules are only used when a campaign's site is built
(`siteName` in `vite.config.ts`). The public Pages site keeps its old ones, so nothing there changes.
