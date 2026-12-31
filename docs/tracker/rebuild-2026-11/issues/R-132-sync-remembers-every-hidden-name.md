# R-132 Sync remembers every hidden name until the DM answers

Status: done (2026-12-31)
Blocked by: R-131
Size: S
Model: Opus

From the second review of R-131. Both gaps are on main 9a8eab15 or came with R-131.

## What is wrong

1. **A hidden name can reach players unasked.** Every note of the last check is missing, a new hidden note is there, and Sync checks. It didn't
   remember the new one, taking the folder for another vault. When that note goes and the old ones return, nothing is asked, the name leaves
   the list, and a note for players that says it ships it. The reviewer's random runs lost a name 21 times in 30,000.
2. **"Players see what was hidden before" keeps a wrong name** when one edit hides one named thing and shows another again: only their number was compared.
3. **A note that can't be read loses its names.** One over 1 MB, or a link, counted as read without a title or aliases, so those left the list. So did
   those of a file of 0 bytes, as a vault that is still downloading has them.
4. **The question about missing notes** doesn't say that they may come from another folder that was checked before.

## Done when

1. No random run loses a hidden name, also with aliases, notes that can't be read, notes for players, folders and a look in another vault. One
   answer always ends the question.
2. The message names what players see now.
3. Such a note keeps its names. One large file holds up nothing else, and one answer lets the names of an emptied note go.
4. The question says so.

## What was built

1. `lookAtVault` in `vaultMemory.ts` remembers every hidden note it ever saw. A name goes only when its note is there without it, a note for
   players has it, or the note is missing and the DM says so. Two gaps are closed:
   - the hidden notes of a folder that may be another vault are always remembered, not only when some of the old notes are there;
   - a missing note whose names other hidden notes have now was forgotten. It is kept, and asked about once they drop such a name. A note of
     the same file name with all its names is the note itself, moved, so nothing is asked.
2. `warnNewlyShown.ts` compares the things it names. One that is new in it gets its full 10 seconds.
3. `withRemembered` in `vaultMemory.ts` gives a note that can't be read the names of before, and keeps it hidden if it was. Before, one note with
   broken properties kept every old name on the list; now only its own stay. A hidden note that is empty now counts as missing: it is asked about, and
   **Yes, it's gone** lets its names go. A new empty note is only that.
4. `notWholeText` in `vaultNames.ts`.

`vault-memory-random.test.ts` plays 1,500 seeded days in under a second, with large, broken and empty notes; `VAULT_DAYS=300000` plays more. 300,000 lost nothing and always ended
with one answer. The code before this ticket fails it.

## Decisions

- **After a look in a wrong vault, its hidden notes are asked about** at the next check of the right one, once. Until the answer their names stay
  hidden. Sync can't tell that vault from this one while most of it is missing.
- **A name the DM takes off a note that is still there goes without a question**, as before. A new note at the path of a deleted one is the same to Sync.
- **Large notes are named** under Sync's list, as before (R-106), when their folder is read. One in a folder that isn't read, and a link, only keep their names hidden.
- **When the memory was deleted**, only the old list may know the names of a large note. Then no name leaves the list until that note can be read.
