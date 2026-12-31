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

- Asked on 2026-12-31, no answer yet: may the three town pictures go on the public GitHub, or do they wait for private hosting; the real
  name of one of the towns; is the size of another right; should a pin with a name of its own show that name on its card (a place in
  disguise); join hard line wraps in notes; keep the comments in `world.yaml` when the editor saves.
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

Three real town pictures are ready to zoom into, on the local branch `real-towns` only. The repo is public, so pushing it would show
them to anyone. For Isak: may they go there, or do they wait for private hosting? One of them also needs its real name.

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
- A save in the editor writes `world.yaml` anew and drops the comments in it; the data stays the same (ADR-0005). Keep them?
- While one zooms into a land, its neighbours in sight load whole too (R-91).
- A drag may come to rest on open water at the ocean's edge with no land in sight. ADR-0010 allows it; a rule against it would be new.
- Notes: a hard line wrap in the Markdown shows as a break in the middle of a sentence. The owner decides: join such lines, or keep them?
- Names painted on a map can't be found in the search, and some stand beside a pin with the same name.
- With reduced motion, one name in fifty is now and then missing while the map zooms, and is there when it rests (R-123).
- A dragged ocean turned from portrait to landscape and back stays at the closer zoom.
- A pin with a name of its own still shows the note's real title on its card. That matters for a place in disguise.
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
