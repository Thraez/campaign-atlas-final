# R-131 What a second playtest of the editor found

Status: done (2026-12-31, #229)
Blocked by: none
Size: S
Model: Opus

From a playtest of Sync, campaigns, player keys and the map tree in `/atlas/edit` on main 9a8eab15.

## What is wrong

1. **A second campaign can't be previewed or published** while the first has the world's name, and nothing says so where it is added.
2. **Check** in Sync is grey until one leaves the folder field, so the first click only does that.
3. **A renamed vault note** stands under **Renamed**, and is also asked about as gone, at each check until **Yes, it's gone**.
4. **Read the text** in Sync's list shows `%%` parts like the rest, though players don't get them.
5. **"Players see what was hidden before"** stands for up to 10 seconds after the DM has hidden it again.
6. **A wrong player key** gets "Nothing is written for this key yet", as if it were right.
7. **Map tree:** it stays in the way after Enter, a map dropped on itself says nothing, and no word on moving a map by keyboard.
8. **On a phone** a message covers part of the tools at the left.
9. **The guide** doesn't name **Map tree** and **Ruler**, nor what point 1 asks.

## Done when

1. The form for a new campaign says it, and the first campaign can be renamed there. No leak check is weaker.
2. The button is ready while one types, and one click checks.
3. A rename is only a rename. What Sync isn't sure of is asked as before, and nothing hidden is let go by itself.
4. What the build leaves out is marked, by the build's own rule.
5. The message names only what players still see, and goes with the last of it.
6. The page says to check the key first, the same for every key that opens nothing.
7. Enter puts the tree away, the drop says why, and a hint says how.
8. The message begins where the tools end.

## What was built

1. `CampaignsPanel.tsx`: 'Give "Astrath Deeprealm" another name first', with the reason and a field for the name. Enter there only renames.
2. `SyncPanel.tsx`: Check opens the vault that was typed, and then checks it.
3. `vaultMemory.ts`: a hidden note that Sync followed to another name is remembered as renamed. Its old name stays on the list of hidden names. Sync
   asks only when a note for players says that name. **Yes, it's gone** says which notes it is about (`gone`) and frees only their names, not that of a note
   that went since the question. **This is my whole vault** ends the question whether this is another vault, and frees all that is missing but
   the old names of renamed notes. While most of the vault is missing, the hidden notes that are there are remembered too.
4. `hiddenFromPlayers` in `hiddenParts.ts`, from the spans `stripDmBlocks` takes out. A part shown to everyone isn't marked, one for a single
   character is. A line that is only hidden or shown now is in the list too.
5. `warnNewlyShown.ts` keeps what each name stands for, and looks again after each change. The 10 seconds of R-130 hold for what is still true.
   What players get again within them, such as by Undo, is named again with its full time. A pin is followed when another of its note is deleted.
6. `CharacterSecretsPage.tsx`.
7. `MapTreePanel.tsx`, and a click still leaves the tree open.
8. `editor.css`, up to 600 px wide.
9. `docs/DM_GUIDE.md`.

## Decisions

- **The refusal of point 1 stays.** It keeps one campaign's players from learning of another (R-17b): the scan looks for the other campaigns' names in
  everything a site says. When a campaign has the world's name, the world's name there can't be told from a leak. Leaving such a name out of the
  scan would let a real one through.
- **Which was which is a guess** when several renamed notes have one text (R-118), so those are asked about as before. So is a note whose text changed with its name.
- **The key page can't say that a key is wrong.** It would then also say which keys are right, and so which characters have secrets.

## Review

One blocker: after a rename and **This is my whole vault**, the renamed note alone decided whether this was another vault. The memory was then saved
without the other hidden notes, whose names could later reach players unasked. It now loses only what the DM answered for, whatever the order
(`sync-by-folder.test.ts`, "and most of the vault is deleted too").

## Open

- Undoing a change that hid several things can bring back this message beside the one about the Undo itself. Both are true.
- A note that was renamed before this ticket and never answered for is asked about once more: the memory doesn't say that it was a rename.
