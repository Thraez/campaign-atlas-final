# R-118 Sync goes by the folder, and shows every hidden part

Status: in progress (part 1, points 2 to 5 built; not reviewed)
Blocked by: none
Size: M (part 1 S, part 2 M)
Branch: `sync-by-folder`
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

### Still to build in part 1

- Point 1, the choice per folder in the panel. `defaultVisibilityForVaultPath` has to read it, and so has `vaultNames.ts`:
  the scan for hidden names uses the same rule, so the two must never differ.
- A note moved from a DM folder to a folder for players stays DM only now, and nothing says so. The folder should decide,
  unless the DM made a choice for that note in the atlas.
- A moved note that was edited in the atlas should lose its players without losing those edits: write only who sees it.
- An unticked line comes back ticked at the next Sync. Remember the choice.
- A tie players see, from another note to one that is now hidden or gone, may stop the publish. Not tried yet.
- Tell the DM before saving how many notes players lose.

## Part 2: every hidden part in one list

1. In a note, and for the whole world, a list **Hidden parts**: the text of each `%%` part and the note it is in.
2. Each has a tick, **Players see this**, off from the start. Next to it a choice of who: everyone, or one character.
3. The vault is never changed. The choice is kept in the atlas, by note and by the text of that part. If that text changes
   in the vault, its tick goes off again and the list says so.
4. "One character" uses the locked secrets there are now. It is safe only once the repository is private (H-04).

## How to test it

The rehearsed first Sync (R-106) with: a note moved to a DM folder, new text with and without `%%`, half a vault gone, a hidden
part given to one character and then changed. Each with a player build and all scans.

## Done when

A note goes from the vault to the players, and away again, without a box to tick, and no `%%` text is in a player
site unless it was given to somebody.
