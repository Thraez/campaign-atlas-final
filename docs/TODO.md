# Atlas todo list

One list of everything open, kept by the Atlas owner session. This file owns the order of work; tickets are
in `docs/tracker/`, `docs/RELEASE.md` says what is needed for which release, and `State.md` where things stand. Updated 2026-12-31. Older lists: git history.

## 1. Waits for the owner

In this order:

1. Use the new editor on the real atlas (`npm run dev`, `/atlas/edit`; the guide is `docs/DM_GUIDE.md`).
2. Remove the old editor (R-70, branch `phase6-retire-editor`), once the new one is trusted.
3. Private hosting, H-02 to H-04 (`docs/PRIVATE-HOSTING.md`). Blocks Sync and Tidemarrow.

Look and test on real hardware: the editor and a player site on a real phone (iPhone and Android), Safari,
Firefox, pinch, a retina trackpad, Windows scaling, the zoom handoff and the sound. The editor is at
`/atlas/edit` (`npm run dev`).

Decisions:

- The name of the city above "The Unseeing Sun" on Eloria. It stands as "Unnamed city"; change `name` in `world.yaml`.
- Tick the three towns in the editor when players may see them (pick the land, **Maps inside it**). They are DM only now.
- Secrets for one character: to have them on the site, put the players' keys on GitHub once
  (R-105, steps in `docs/DM_GUIDE.md`, "Keep a secret for one character").
- The world's new name (audit-2026-10/05).
- Private sites (R-111): payment details at Cloudflare for its free plan.
- Look at a fogged map both ways, sharp and with fewer colours, and say if the smaller one is good enough (R-121).
- Fog on a map inside another: since R-123 the outer map's picture, which players already have, shows through the fog. Keep it,
  or lay plain fog there?
- Vite 8 with Vitest 5, after Tidemarrow (eval-2026-10/07).
- arch-2026-11/03 (editor player lens): probably closed by the new editor and R-70; close it then.

Housekeeping, his own hands: old branches (yes given, waits on a permission; each tip gets an `archive/` tag
first), the two old stashes in the main checkout, an `.atlas-campaigns/` with no root marker, `docs/PC-CLEANUP.md`,
and four vault notes with an unclosed DM block (named in this file's history).

## 2. In work

R-123, one endless canvas (ADR-0010), the most important wish for 1 February: all five parts are built, the last one the table
window. For Isak: try it on a real second screen (`docs/DM_GUIDE.md`, "Show the map on a big screen").

The wheel with 200 pins on every map is now smooth on a slow device too, but for the very first zoom in (R-123, "Part 2: open"). Not
tried on a real phone.

Three real towns can be zoomed into (R-125), DM only. The owner said on 2026-12-31 that their pictures may be public.

R-122, one sea: the engine, the editor's settings, the softer sea and seas of any colour are in `main` (PRs #202, #204, #205).

Waiting for the owner's eye: R-121 (fogged maps: 256 colours, or sharp as now). Everything up to R-120, and R-115 (a map reveals itself the
first time), is in `main`.

## 3. Next

The order and the dates are in [`RELEASE.md`](RELEASE.md).

1. Private hosting (H-02, H-03, H-04), once the owner has done the steps; by about 22 January.
2. Tidemarrow, the main goal: tidemarrow/01 first real Sync, /02 the map, /03 remove the Astrath sample.
3. A first session at the table with the real atlas, then what it shows.
4. R-70 steps 2 to 4, after its step 1 is merged.
5. R-80 parts 2 to 4, integrations: when a real app needs them.

## 4. Small fixes without a ticket (write one before building)

- Hidden parts (R-118): no warning beside a part for one character. It needs to know which campaigns a character is in
  (see the ticket).
- Ties between notes (`atlas.relationships`, such as `lives_in`): the editor keeps them but has no place to see or change
  them. The owner decides: build it in the note panel, or drop them.
- When the editor's server restarts, the page reloads and Undo starts afresh. Keeping the undo steps needs a design.
- Before anything is shown to players in a new way, their site asks for `revealed.json` and gets a harmless 404. The
  preview answers with an empty one.
- Sync: a renamed note that was published, or that maps or settings point at, keeps its old id. Changing an id
  everywhere at once needs a command of its own.
- Removing the synced notes of a public atlas leaves the pictures they brought: which of them came from the vault isn't
  recorded.
- "Write it, then place it" makes two undo steps, the note and its pin. One step needs a change in the store.
- While one zooms into a land, its neighbours in sight load whole too (R-91).
- A drag may come to rest on open water at the ocean's edge with no land in sight. ADR-0010 allows it; a rule against it would be new.
- Names painted on a map can't be found in the search, and some stand beside a pin with the same name.
- With reduced motion, one name in fifty is now and then missing while the map zooms, and is there when it rests (R-123).
- A dragged ocean turned from portrait to landscape and back stays at the closer zoom.
- Comments in `world.yaml` (ADR-0005): **Keep mine** over a file that was broken by hand drops the comments typed in that same edit;
  when two pins of one note change in one save, a comment can land on the other pin; moving thousands of pins at once is slow.
- On a phone, pressing any pin folds the story sheet and seals an opened secret again (read in the code, not tried).
- Until a town's blended preview is ready, the editor fades its original with a plain mask: what is left out of the picture still shows, and
  the small map has the hard edge. The DM's own `/atlas` page always shows it so.
- The editor says nothing when fog is cleared off a map that was set to be seen (`warnNewlyShown.ts`); its tick says so before.
- A link, search or list shows a note's title, also when its pin and card have another name. Show the pin's name there too?
- The table window goes dark once more than needed after it reconnects. A card that is open there stays when the DM adds a hidden pin of the
  same note, until the DM looks elsewhere (players had the card already).
- The isolation scan compares a map's sounds by place, not by file.
- Sync: the notes-before-sync-map ordering (R-49, item 3): a design call.
- The check against "first world" code misses `src/` (R-79 world-7); R-70 step 4 covers it.

## 5. Later

- Tiles (ADR-0008), only if a real map over about 8,000 px is slow on a phone.
- From `docs/KNOWN_LIMITATIONS.md`: pin clustering past about 200 pins, `atlas.json` loaded whole, region fill
  patterns.
- Polish candidates: `docs/polish-2026-11/plan.md`, "Round 2".
