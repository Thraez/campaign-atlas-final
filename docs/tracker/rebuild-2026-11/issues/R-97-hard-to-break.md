# R-97 Hard to break

Status: done (merged 2026-12-25)
Blocked by: none
Size: L
Branch: `phase6-hard-to-break`
Model: Opus

The DM must never lose work, and never be stuck without a way back. Tried on copies of the invented
content in a temp folder, with a bare repository there as the remote. R-85 (every field) and R-88 (the
last safety round) are not repeated.

## What the DM sees

### Files that can't be read

| Case                                                               | What the DM sees                                                           | Lost                                                                  | Way back                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------- |
| Atlas, world or campaign file empty, zeros, or with a git merge    | "The editor can't open the atlas", with file, line and why                 | What changed in that file after the kept version, if they put it back | Put back (only the files needed), or fix the file and Try again |
| The same while the editor is open                                  | The editor stays open and asks                                             | Nothing                                                               | Keep mine writes the open version back                          |
| Note empty, zeros, with a git merge, or with properties that break | A red bar over the map with path, line and why. Players don't get the note | Nothing                                                               | Earlier versions brings the note back                           |
| Content folder empty or gone                                       | "Your atlas isn't in the folder any more", not the first start             | Nothing                                                               | Put the folder back, or `npm run atlas:restore`                 |

Before this, a git merge in a note's text went to players, both versions of it. Now the build stops.

A damaged note is still known as one from the vault: by its marker or its id, also when the merge is in
its properties. So the check of a public repository and Publish refuse it, also in an older commit. The
names of a damaged DM-only note in the vault stay on the list of secret names.

### Saving

| Case                                           | What the DM sees                                         | Lost    | Way back                                     |
| ---------------------------------------------- | -------------------------------------------------------- | ------- | -------------------------------------------- |
| Cut off between two files                      | The screen above when the atlas can't be read            | Nothing | Put back                                     |
| Another window, Obsidian or git changed a file | Nothing changed in this window: it takes the new version | Nothing | None needed                                  |
| The same, with work that isn't saved           | "Changed on disk by something else", Reload or Keep mine | Nothing | The version that lost is in Earlier versions |
| Dev server stopped or started again            | "Not saved: the editor's server isn't answering"         | Nothing | Saves by itself when the server is back      |
| Disk full, no write access                     | Why, in plain words. All files go back as they were      | Nothing | Retry                                        |

### Sync

| Case                                     | What the DM sees                                                 | Lost    | Way back                                   |
| ---------------------------------------- | ---------------------------------------------------------------- | ------- | ------------------------------------------ |
| Cut off halfway                          | The next Check offers the rest                                   | Nothing | Sync again, or undo the part that was done |
| Vault folder gone                        | "There is no folder at that path"                                | Nothing | Choose its new place                       |
| Vault empty, or another vault            | "None of the notes that came from your vault are in this folder" | Nothing | Same. No note is listed as deleted         |
| Sync's own list (`sync-map.json`) broken | Which file, and that the one from before can be put in its place | Nothing | Rename `sync-map.before.json`              |

### Publish

| Case                                     | What the DM sees                                                         | Way back                                             |
| ---------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------- |
| Server stopped during the check          | "The editor's server isn't answering". The commit button stays off       | Publish again. A check that was cut off never counts |
| Killed during the commit, no lock left   | Nothing was committed                                                    | Publish again: it works                              |
| Killed during the commit, lock file left | "Git is busy, or was cut off before and left a lock file", with its path | Delete that file, publish again: it works            |
| Committed, not pushed                    | Why the push failed                                                      | Publish again: it sends the same commit              |
| No network, or git too slow              | That GitHub can't be reached                                             | Same                                                 |
| GitHub refuses the push                  | That it was refused, with git's own words                                | Same, after fixing the reason                        |

### Backups

| Case                              | What the DM sees                                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------- |
| Disk full or no write access      | "No backup was made", and why. No half zip stays                                   |
| Damaged zip                       | The damaged files by name. The rest is unpacked. The command ends with an error    |
| Zip cut off, or not a zip         | "is damaged or isn't a backup, so nothing was unpacked"                            |
| Backup from before schema v2      | Not to put it in place, and the two steps that turn it into the new form           |
| Restored while the editor is open | Same as a file changed by another program: nothing is saved over it without asking |

## Where things are

- `src/atlas/content/damagedText.ts`: zeros and git merge marks, used by the build and the editor.
- `scripts/atlas/editor-routes/rescue.ts`, `src/editor/start/BrokenAtlas.tsx`, `CantOpen.tsx`: the first
  screen when the atlas can't be opened. `src/editor/shell/UnreadableNotes.tsx`: the bar.
- `scripts/atlas/diskWords.ts`: disk errors in plain words.
- `scripts/atlas/editor-history/`: `keepAside` and `keepVersionBefore` keep the version that loses.
- `scripts/atlas/syncMapDamage.ts`, `editor-routes/importPlan.ts`, `importRuns.ts`: Sync.
- `scripts/atlas/gitFailure.ts` and `scripts/atlas/editor-publish/push.ts`: Publish.
- `scripts/atlas/backup.ts`, `migrate-v2.ts`: `--config` in an unpacked backup now uses that backup's
  pictures.

## Provisional calls (for Isak's look)

1. A window where nothing was changed takes a newer version from disk without asking.
2. Reload keeps what wasn't saved under Earlier versions, and says so. If that can't be kept, Reload
   changes nothing.
3. Keep mine always keeps the other version first.
4. A git merge in a note stops the build. An empty note doesn't: it is only hidden and named.
5. Put back never touches notes, and moves nothing without asking. The files as they were go to
   `.atlas-backups/put-aside/`. Nothing cleans that folder up.
6. The editor never deletes git's lock file itself: another program may be using it.
7. A broken `sync-map.json` isn't repaired by itself. Notes can't be saved until it is, because it says
   which notes came from the vault.
8. "Start a new, empty atlas instead" is there when the content folder is gone, as a second choice.

9. Put back never offers what the DM gave up with Reload: it was never saved, and may show something to
   players. It stays under Earlier versions.
10. In a note that can't be read, `source: vault` anywhere in its text counts as the vault's marker.

## Known limits

- The title and aliases of a DM-only vault note whose properties can't be read are taken from the text
  line by line (`namesInRawText`). One written in a way that doesn't look like a title or alias line is
  missed until the note is repaired and synced again.
- When zeros replaced the start of a vault note, marker and id with it, only the computer that synced it
  could know it, and only by its file name.
- A file that was cut off but still reads as good YAML can't be noticed.
- Put back brings back who may see what as it was then. The screen says to check before publishing.
- `.local-atlas/` (Sync's own list) isn't in a backup.
- A check that is killed can leave a folder in the computer's temp folder.

## Checked

Automated: `editor-hard-to-break.test.ts`, `editor-start.test.tsx`, and new cases in `editor-publish`,
`editor-import-routes`, `editor-import-panels`, `editor-store`, `backup` and `migrateV2`. With the
damage check or the "atlas is gone" check switched off, they fail.

By hand in headless Chrome (2026-12-24, Windows): both screens, the bar, bringing a note back, two
versions with Reload and Keep mine, the server stopped and started while typing, a full copy that
fails and one that works, Sync with a vault that is another one, empty or gone, the server stopped
during a Publish check, a backup put in place under the open editor.

By command: Publish's commit step killed twice (with and without a lock left) and run again, and a
backup unpacked whole, damaged, cut off and from before v2.

After a review (2026-12-24): damaged vault notes in `check-vault-content`, `editor-publish-attacks` and
`vault-names`, and Put back after Reload in `editor-hard-to-break`; each fails without its fix. With
`phase6-all` of that day taken in, the broken files screen was looked at again at 1300, 600 and 400
pixels wide and the bar at 1300, 800 and 600: all words fit.

Not tried for real: a full disk, a folder without write access, a network that fails and a push GitHub
refuses. Tests play those errors. Also not
looked at in the browser: the words for a file where a folder should be, and the hint in Sync for a
folder with nothing to read in it.
