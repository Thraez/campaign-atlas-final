# R-118 Sync goes by the folder, and shows every hidden part

Status: done (PR #198, 2026-12-25; five reviews, one browser round). Small leftovers are below; the real vault waits for the private site
Blocked by: none
Size: M (part 1 S, part 2 M)
Branch: `sync-folder-choice` (part 1), `hidden-parts` (part 2)
Model: Opus

Isak on 2026-12-25, about questions 2 and 4 of [R-117](R-117-decisions-for-isak.md): no boxes to tick. The folder says
whether players see a note, `%% ... %%` hides a part of it, and a secret for one person shows only for that person. It
would be good to see every `%%` part in the atlas, and to tick each one on or off.

## Today

- Only `01_Lore` and `02_Regions` count as for players (`PLAYER_VAULT_FOLDERS`, `inferType.ts:96`). All else comes in as DM only.
- DM folders are never read (`IGNORED_FOLDERS`). A note moved into one is listed as gone, unticked. Players keep the old copy.
- `%% ... %%` is taken out of every player site.
- A secret for one character is written in the atlas's copy of the note ("For one character"). When the same note changes
  in the vault later, both sides have been edited, and Sync holds it.

## Part 1: the folder decides

1. The Sync panel lists the vault's folders, each with **Players**, **DM only** or **Don't read**. It starts as things are now.
   The choice is saved with the world.
2. A note takes what its folder says. Moved into a DM folder or one that isn't read, it leaves the players' site by itself at
   the next publish. No tick.
3. New text in a note for players comes in by itself. `%%` keeps a part hidden.
4. The panel still says, before saving: "3 new for players, 1 taken away". It can be undone.
5. A choice made for one note in the atlas wins over the folder, as now.

Still held, because no folder can answer them: an unclosed `%%`, a note edited in both places, two notes with one name.
A note that is gone and can't be found in any folder: taken away too, unless many are gone at once. Then the vault may not have
finished downloading, and Sync asks.

### Built on 2026-12-25

- A note that is gone from the vault, or moved into a folder that isn't read, is ticked by itself and goes to the archive. When
  three or more are gone and that is over a quarter of the synced notes, nothing is ticked (`manyGone`, `importPlan.ts`).
- A note the vault showed at the last sync and now hides is ticked by itself (`hidesAgain`, `stagingState.ts`). It still waits
  when it was edited in the atlas, or when nothing remembers what the vault said before.
- A gone note also waits when it was edited in the atlas, may only have been renamed, or was synced on another computer
  (`goneWhy`). The line says which.
- The command `atlas:sync` still leaves gone notes alone, and stops on a note that gets hidden.

### Built after that, on `sync-folder-choice`

- **The choice per folder** (`vaultFolders.ts`, `VaultFolders.tsx`), with folders inside, saved in `world.yaml` as one undo step. Sync,
  the command and the scan for hidden names read the same rule. A new or renamed top folder, or a damaged choice: DM only. A folder
  inside another goes by that one, but see the correction below.
- **A note moved to a folder for players follows it**, when Sync itself had made it DM only for its folder (`gave`). Edited here,
  settings of its own, or nothing remembers it: it stays hidden and a line says so.
- **A note edited here loses only its players**, not the edits (`hideOnly`, `withVisibilityOnly`). The same for a folder set to Don't read.
- **What was unticked stays unticked** until the note changes (`syncLeftOut.ts`). If players keep a note the vault hides, it stands
  first in the list and in the line above the button.
- **Ties, areas and routes.** Tried with the real player build: one that players see and that points at a hidden or gone note stops
  the publish (exit 5, 6 and 7). No name shipped. Pins and links don't stop it. Sync now names what to change first; the check is as strict as it was.
- **"3 new for players, 1 taken away."** stands above the Sync button.
- A gone note with settings of its own waits: the archive would leave its entry behind, and that stops a publish (exit 11).
- `src/test/setup.ts` clears timers with the real `clearTimeout`. The DM guide names every reason a note waits.

### Corrected after the review (four findings, all real)

- **A renamed hidden folder inside one for players** showed its notes. Now, while a folder on DM only or Don't read is gone from the
  vault, every folder inside one for Players that has no choice, and gave players nothing at the last sync, is DM only. That goes for Sync, the command, the names and the
  pictures. The panel and the command name both folders, and **Forget** ends it (`VaultNow`, `lostHidingChoices`).
- **The list of hidden names could be older than the choices.** It now notes the choices it was made with (`madeWith`). If
  the world has others, the publish check, the player build and the scan stop and ask for a **Check**. While the atlas is public, choices that
  aren't saved can add names to the list but take none off.
- **A note that waits in a folder for players** gave its new names away. Its names now count as hidden until the atlas shows it.
- **Another note with the same name** replaced the atlas's copy when the first one's folder was set to Don't read. It now waits,
  unticked, and says which note it would replace (`takesPlaceOf`). The line that takes the first one from players is there again. The same holds for a folder
  under Never read.

### Corrected after the second review (eight findings, all real)

- **Pictures.** A name is now looked up in the whole vault, and a picture that is left out never makes room for another one with its
  name. If a note for players shows a bare name that more than one picture has, and not all are in folders for players, the note waits
  (`picture-unsure`) and names them. Ticked all the same, it comes in without that picture. The command stops on it.
- **A picture players already have stays** while a hidden folder is gone, as long as its bytes are the same. A new or redrawn one from
  an unsure folder holds the note, and the panel names that folder, also one with only pictures in it.
- **A folder under Never read that gets another name** counts as a lost hidden folder too (`lostSkips`). **Forget** takes it off that list.
- **The stop on Publish ends with a Check** after an undone first Sync, and when the only synced folder has another name. Where it stays,
  it says why: which file can't be opened, or that the folder looks like another vault (`waits` in the list of hidden names).
- **One vault note to an atlas note.** A note that took its namesake's place keeps it when the other folder is read again.
- **A hidden folder without notes** is no longer called gone. All folders count, with or without notes.
- **A world without choices** starts from what its synced notes remember of their top folders, not from ticks made for another Sync.
- **A big first Sync** reads the atlas once and not once per note: 2000 invented notes in 11 seconds with 85 MB in use at the end.

### Corrected after the third review (five findings, all real)

The cause of most: the atlas guessed what was in the vault before from other records. Now each Check remembers what it saw
(`vaultMemory.ts`, `.local-atlas/vault-memory.json`). This replaces `lostSkips` in the check, `VaultNow.shown` and `sameVault`.

- **Lost hidden folders.** One rule for DM only, Don't read, Never read in any spelling, and the built-in names: a folder that was hidden, or had a
  hidden file, and is gone makes new folders inside one for players DM only, until the DM chooses for them or presses **Forget**. The panel says it only when there is such a new folder.
  **Forget** no longer takes an entry off Never read.
- **Pictures.** "Players have it already" is no longer read from a record. The picture's bytes must be those of one in the part of the atlas's
  note that players can read now. The advice only gives a picture in a folder for players as its example.
- **The stop on Publish** ends when no hidden note of an earlier check is missing. Else the panel names what is missing, and has the button
  **This is my whole vault**. Names of missing notes stay hidden.
- **An old world** starts a folder on DM only because of a note that was hidden for its folder, not because nothing is known. A folder that notes came from never starts on Don't read.

### Corrected after the fourth review (two findings, both real)

- **A young vault where most notes got another name** was taken for another vault, at every later Check, so hidden folders made since then
  were not remembered, and one that got another name went to players. A rename that Sync follows no longer counts as a missing note, and only
  notes the last Check saw count. When it may still be another vault, its hidden folders are remembered as well: that only hides more.
- **Forget** did nothing for a folder that got another name while the panel was open. Check and **Forget** now read the vault's folders again.
  A folder that is back under its old name keeps its choice.

### Corrected after a trial as the DM (2026-12-25)

A tester used Sync and the hidden parts list with an invented vault. Fixed, the first two with tests that failed before:

- **Forget** brought four hidden notes a press away from players. It now checks the vault again and asks, with the number of notes. **Keep them DM only** comes
  first and has the keyboard. Nothing is saved before the answer, and if the vault changed meanwhile it asks again.
- **A hidden name in plain text** is said on the note's line in Sync, and beside a ticked part in Hidden parts. The names come from the same
  code as the build and `check-derived-secrets` (`scripts/atlas/hiddenNames.ts`). What stops a publish now names the note, the name and what to change.
- The panel no longer scrolls sideways. After Check the result is in view with the counts at its top. The world is remembered with the vault. Notes in no folder are
  named. Undo says what it took back, and calls the older one "The sync before that". The words for a lost folder are shorter, and a deleted note
  is a quiet line with **Yes, it's gone**. Sync says when a part you had ticked changed.

Left out of this round (the first was done on `sync-leftovers`):

- **Done.** Check says how many synced notes are in folders set to **Don't read** and are no longer read: DM only, or which players
  still have (`notRead` in the check, `notReadText`). It says so at every Check while there are such notes. A note whose file is gone has
  its own line and isn't counted.
- **Done.** A note for players without a text in the list is named under the counts when it says a name that this Sync hides
  (`saysHidden`, from `namesSaidToPlayers`). "Hides" means: the atlas as it is now doesn't hide it. So a name the atlas already hid
  isn't repeated, and a name that only a DM note of the vault has is said at each Check while the note says it. A note changed or
  written in the atlas says "in the atlas". Paste notes doesn't have this line.

### Provisional calls (for Isak's look)

- **A DM only note that moves into a folder for players** is ticked only when that very folder has a choice. If it only goes by a folder above, nobody
  chose it for this note: it stands first in the list without a tick. A note that didn't move, in a folder the DM changed to Players, stays ticked.
- **Give them to players** saves Players for each new folder, so the choice is written down and one undo takes it back.
- **A note that says a hidden name stays ticked.** The publish stops on it, so players can't get the name.
- Up to 5 missing notes are named one by one, as deleted or renamed. More than that, or most of the vault, may be a vault that is still downloading, and keeps the old, stricter words.

- After a Check of a wrong vault folder, the hidden folders in there count as gone in the right one. The panel says so only when there is a
  new folder inside one for players, and **Forget** ends it.

- The name of a DM note that you delete or rename stays hidden until you press **This is my whole vault**. The panel says so at each Check, and
  it stops a publish only after a change of folders.
- A computer that has a list of hidden names from before this asks for that button once, after the first change of folders.
- A note with settings of its own (`notes:`) never counts as one whose picture players have: then a picture Sync isn't sure of waits.
- A picture name that is in more than one folder must be written with its folder in Obsidian when one of them isn't for players.
  While it isn't, a redrawn one in a note that is otherwise as it was isn't noticed.
- An entry under Never read that never matched anything counts as a lost folder, unless it ends like a file or is a pattern
  such as `*draft*.md`.
- When the last note leaves a hidden folder that is still there, that folder isn't gone, so new folders beside it go by the one above.

- A hidden folder that is gone makes every new inner folder DM only, wherever it is: it may have been moved, not only renamed. After deleting such a
  folder, the next new folder therefore asks for one press on **Forget**.
- Notes from a Don't read folder that got another name come in as DM only, since nothing says which folder it was.

- With nothing saved, everything is DM only. The panel starts with how Sync worked before, and saves that at the first Check.
- While the repository is public the choices aren't saved: folder names would be public.
- A new folder is read as DM only, and its pictures aren't copied until you choose for it.
- The built-in DM and template folders can't be chosen. A note in no folder isn't read.
- A folder set to Don't read hides its notes and keeps them. A note moved into such a folder goes to the archive.
- A tag in the note itself still wins over its folder.
- What you unticked is remembered on this computer only.
- A note Sync isn't sure about is in the list at each Sync, unticked.
- The name of a new note for players that you untick doesn't count as hidden: its folder says players may know it.
- The command stops on anything that would show a note to players or take one away. The panel is the place for that.
- The warning about ties, areas and routes also counts one that only some campaigns show.

### Done / next

- Done: part 1, with tests (`sync-by-folder.test.ts`, `vaultFolders.test.ts`, `editor-import-panels.test.tsx`) and a look in the browser.
- Done: the review of part 1 and its corrections. Seen in the browser: the panel while the atlas is public, the warning with **Forget**, and the
  stopped publish check.
- Done: the second review and its corrections, with tests. Not looked at in the browser: the line for a picture and **Forget** for Never read.
- Done: the third review and its corrections, with tests. Not looked at in the browser: **Forget** and **This is my whole vault**.
- Done: the fourth review and its corrections, with tests. Not looked at in the browser.
- Left: the whole test suite and the gate (the orchestrator runs them). Not tried in the browser, only by tests: **Undo this sync** and the
  warning that a tie, area or route stops the publish, since Sync can't write while the atlas is public.
- Next: a review of part 2 (below).

## Part 2: every hidden part in one list

1. In a note, and for the whole world, a list **Hidden parts**: the text of each `%%` part and the note it is in.
2. Each has a tick, **Players see this**, off from the start. Next to it a choice of who: everyone, or one character.
3. The vault is never changed. The choice is kept in the atlas, by note and by the text of that part. If that text changes
   in the vault, its tick goes off again and the list says so.
4. "One character" uses the locked secrets there are now. It is safe only once the repository is private (H-04).

### Design (2026-12-25, branch `hidden-parts`)

- **One rule**: `src/atlas/content/hiddenParts.ts` finds the `%%` parts of a note and says who gets each (`shownTo`). The build, the
  scan, the editor's preview, Publish and the list all ask it. It answers "nobody" when it isn't sure: an unclosed mark, `%%`
  in code or inside another hidden part, a part with DM-only marks in it, two parts of a note with the same text, a choice it can't read.
- **How a part gets out**: before anything is stripped, the build takes the two `%%` marks off a part for everyone, and puts a
  `{{secret:...}}` place with a locked secret where a part for one character was. All that strips, redacts and scans after that is
  unchanged. If the text without those marks would be read in another way, no part of that note is shown.
- **The choice**: `hiddenParts` in the world's `world.yaml`, `{ note id: { fingerprint: everyone | { for: name } } }`. The fingerprint is
  SHA-256 over the note's id and the exact text. Another text or another note gives another fingerprint, so the tick is off.
- **A short text can be guessed from its fingerprint.** So while the repository is public a fingerprint may only be there when the
  note beside it holds that same text, where anyone can read it already. `check-vault-content` stops the publish on any
  other: a text that changed or is gone, a note from the vault, a part for one character. **Forget** in the list takes it out.
- **The scan** (`check-player-secrets`) now also looks for the lines of every `%%` part that wasn't shown to everyone. Before,
  it only looked for the marks. A line that players may read elsewhere is no leak: in a note's text or properties, or as the name of a
  world, map, area, route or pin they get. That list (`openTexts.ts`) comes from the content folder and the resolver, never from the build.
- A name that only the vault's DM notes have is known on the DM's computer, not on GitHub. So in a shown part of a vault note, a link to a note
  the atlas doesn't have becomes "…".

### Built (2026-12-25)

- The task **Hidden parts** lists a whole world: search, a filter by note and by ticked, 50 at a time. A note has the same list.
  A tick is one undo step. Deleting a note takes its ticks along.
- The preview of a note, the warning about links players can't follow, and the checks before Publish count what is ticked.
- Seen in Chrome with invented notes: 305 parts, by keyboard, at 1366x768, 820 and 600 wide. At 400 wide the panel is cut off at the right,
  as a note is, after "The editor needs a wider screen". A full publish of the test world, set to private, passed all scans: one part for everyone, one for
  one character, one changed after its tick, 300 not ticked. Only the first was in the files. The second opened with its key and not with another.

### Provisional calls (part 2)

- **Everyone** means every campaign whose players get the note. There is no tick per campaign.
- While the repository is public, an old tick stops the publish until **Forget** is pressed, and parts of vault notes can't be ticked and published.
- Two parts of a note with the same text can't be ticked, not even together.
- A `%%` part in the properties (such as the summary) is listed, but can't be ticked.
- Other players don't see that a part for one character is there, as with the secrets there are.

### Known limits (part 2)

- Only `%%` in notes is listed, not in the names of maps, areas, routes or pins. Those stay hidden.
- The scan looks for a hidden line under 24 characters only in the text of its own note.
- A hidden line of 24 characters or more that is the same as the credit of a picture stops the publish.
- The player view inside the older DM viewer (`EntityPanes`) still leaves ticked parts out: it shows less than players get.

- The warning beside a ticked part is for parts that everyone gets. A part for one character isn't searched for names.
  Looked at again on `sync-leftovers` and left out: a character is only a name with a key (`character-keys.yaml`, per world),
  nothing says which campaign that player is in, and the build has no rule about names in a locked text. Possible later:
  warn only for a name hidden in every campaign that gets the note.

### Done / next (part 2)

- Done: the list, the build, the scans, docs and tests (`hiddenParts.test.ts`, `hidden-parts.test.ts`, `editor-hidden-parts.test.tsx`).
- Done: the review of part 2 and its corrections, each with a test. The scan stopped every publish when a hidden line was the same as a
  title, a summary or a name on a map. A line that players only get as "…", a link to a hidden note, no longer counts as readable.
  And a hidden name in a summary is again pointed at in the note that says it.
- Left: the whole test suite and the gate (the orchestrator runs them).
- To check by hand: `npm run dev:test-world`, put `%%` around two lines of a note, tick one, and look at **Preview**.

## How to test it

The rehearsed first Sync (R-106) with: a note moved to a DM folder, new text with and without `%%`, half a vault gone, a hidden
part given to one character and then changed. Each with a player build and all scans.

## Done when

A note goes from the vault to the players, and away again, without a box to tick, and no `%%` text is in a player
site unless it was given to somebody.
