# R-129 Three small fixes: typed comments, a town's preview, a pin's name in the search

Status: done (2026-12-31, #227)
Blocked by: none
Size: S
Model: Opus

From `docs/TODO.md`, section 4.

## What is wrong

1. **Comments in `world.yaml`.** **Keep mine** over a file that was broken by hand drops the comments typed in that same edit. When two
   pins of one note change in one save, a comment can land on the other pin.
2. **A town's picture in the DM's own views.** Until its blended preview is ready the editor fades the original with a plain mask: what is
   left out still shows, and the small map has the hard edge. The DM's own `/atlas` always shows it so. Players' builds are right.
3. **A pin with a name of its own** can't be found by that name in the search, though it is what the map and the card say.

## Done when

1. The typed comments are in the file after **Keep mine**, above or behind the same entry, and Undo keeps them. Each pin keeps its own.
2. `/atlas` shows the same blended picture as the editor. Neither shows a left-out part while it is being made.
3. The search finds the pin's name and shows it beside the note's title. A hidden pin's name reaches no player.

## What was built

1. `src/editor/typedComments.ts`: lines up the broken text with ours, line by line, and takes over the comments only the broken one has.
   The store does it for the text of each undo step too. A comment that was moved is taken from its old place only when that is
   sure; otherwise it stands at both. Two pins of one note: `statesToWrite` in `keepComments.ts` follows them through a save's changes
   and writes a step between only where the first and the last state alone would mix them up.
2. `useBlend.ts`: a picture that goes into the land shows nothing until it is made. `GET /__atlas/v2/blend/image` gives such a picture
   by its place in the world file, made by the preview's own code, and `dmMapFiles.ts` points `/atlas` at it. If the
   place can't be found (a broken world file, a renamed id), the original picture is sent. The DM build carries no
   mask any more.
3. `pinNamesOf` in `pinName.ts`: the names a note's pins have that aren't its title. The palette, Browse and Timeline search in them and
   show "on the map: Quiet Inn" beside the title. A pin's name counts as much as the title.

## Decisions

- **A comment of an entry that only the broken file had is dropped**, with its entry. The whole file is under Earlier versions. It is
  never given to another entry.
- **If the file isn't the same data with a comment in it, that comment is left out.** The data is never up to it (ADR-0005).
- **Nothing, not a placeholder:** the land shows where the town will be. The original shows only when the town can't be blended, with the
  soft edge as before; its panel says why.
- **The names come from the pins of the loaded atlas, not from the search list.** The build leaves hidden pins out of a player's atlas, so
  there is nothing to filter, and nothing new ships.
- **The editor's Find** had a line for each pin by its own name already.

## Open

- Links, **Inside**, areas and the other lists still show the note's title. A link stands in a text the DM wrote, and a list names the
  note, not one of its pins. With pins that don't agree there is no one name to show. A choice for Isak.
- A map blended into the sea shows its original in the editor until its preview is ready, and always in the DM's `/atlas`. Hiding a whole
  land for seconds would be worse, and `/atlas` has no blended sea to lay it in.
