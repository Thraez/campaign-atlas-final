# R-88 The last safety round before the merge

Status: done (merged 2026-12-25)
Size: M
Branch: `phase6-safety-last`

A reviewer read the merged work and found eight problems. All eight are real. Each fix has a test that
fails without it.

## Fixed

| What went wrong                                                                                                                         | Now                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search showed a note the DM had hidden, when the stored search list was older than the stored atlas                                     | Search shows only notes in the loaded atlas, and takes their title, summary, tags, date and text from it (`currentEntries.ts`).                                                                                                             |
| Retry in Player keys threw away keys that weren't saved                                                                                 | Retry puts the rows on screen over the file as it is now, as after a save conflict.                                                                                                                                                         |
| The offline menu said the whole atlas was saved while a new map wasn't                                                                  | The stored atlas is read again each time. "The whole atlas" also needs the pictures of the map on screen.                                                                                                                                   |
| "Save the whole atlas" kept an old map picture with the same file name (v1 content)                                                     | Only a file named by its content is skipped. Any other is asked for again; the server says when it is the same.                                                                                                                             |
| A hidden name at the start of a line, after a tab, or split by a line break, a hard space or a tag got past the search for hidden names | One search for all: `scripts/atlas/secretSearch.ts`. `check-derived-secrets`, `check-campaign-isolation`, `check-player-secrets`, the build's own check and the server use it. It reads the text as written, decoded, and each JSON string. |
| Serve and `atlas:deploy send` took an old site when an older copy of a note was put back with its old date                              | The scans-passed stamp holds a hash of the content folder and the config from before the build. Another hash is refused. The dates are still checked too.                                                                                   |
| Publish pushed a vault note that was only in an earlier commit                                                                          | While hosting is public, every note in every commit that isn't on main yet is tested like the files on disk (`editor-publish/history.ts`).                                                                                                  |
| Publish pushed a copy of the players' keys file, and half-written `.tmp` files                                                          | Git ignores, and Publish refuses, any file under `_dm/` with `character-keys` in its name. Publish also refuses any text file that holds a player's key now in use. Git ignores `*.tmp`.                                                    |

## Provisional calls

- A site built before this has no content hash in its stamp. Serve and deploy refuse it once: publish again.
- A player's key stops Publish in any text file of the content folder, also a DM note, as the repository can be
  read by everyone. This is checked when hosting is private as well. Keys under 8 letters aren't looked for.
- Publish doesn't clean up a branch that holds a vault note. It says to make a new branch from main in git.
- A note that is newer than the stored search list isn't found by search until the list is fetched again.
- The hash refuses a link inside the content folder, as the editor's check already does.

## Tests

- `pwa.test.ts`, `editor-keys.test.tsx`, `AtlasViewer.smoke.test.tsx`, `derived-secret-scan.test.ts`,
  `check-player-secrets.test.ts`, `hidden-link-names.test.ts`, `serveCampaigns.test.ts`, `publishPlan.test.ts`,
  `deploy.test.ts`, `editor-publish-attacks.test.ts`.
- `editor-keys.test.tsx`: the first test ended before its save did, so the second could fail. It now waits.

## Not done

- No real upload was made, and the full suite was not run here: it runs once for the whole round.
