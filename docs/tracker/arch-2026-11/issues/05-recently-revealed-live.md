# "Recently revealed" works on the live site

Status: done
Area: player search, publish
Payoff: med-low · Size: M

`.last-published.json` is gitignored and `publish-atlas.yml` (~104-115) never snapshots, so the
player hook gets a 404 and does nothing. Built locally, the whole previous atlas ships (it is on
the allowlist, `playerFiles.ts` ~30) when the hook needs only ids, including entities since hidden.

## Acceptance criteria

- Publish writes a small ids-only `revealed.json`; the hook reads it.
- `.last-published.json` leaves the player allowlist; a player build never contains it.

## Done (2026-12-03)

- Design: publish-push (`scripts/atlas/runPublishPush.ts`) writes `public/atlas/revealed.json`,
  `{ "ids": [...] }`, and commits it with the atlas, so the site CI builds from `main` ships it.
  The ids are the notes of the just-built player `atlas.json` that HEAD's committed
  `atlas.json` lacks (HEAD is the last publish, since publish runs only on `main`; unlike
  `.last-published.json` it is the same on both machines). Written only when the publish has
  changes, so a no-op publish keeps the list; a first publish writes `[]`. Not computed in CI:
  CI has no earlier atlas to compare with. Logic in `scripts/atlas/revealed.ts`.
- Player safety: the writer emits only ids of the current atlas and refuses anything else. The
  player allowlist (`playerFiles.ts`) keeps `revealed.json` only when it is exactly
  `{ ids: string[] }` and every id is a note of the `atlas.json` beside it; otherwise the prune
  plugin drops it and `check-player-files` fails it. So if a later build hides a note listed in
  the committed file, the live site loses the filter rather than the id.
- `.last-published.json` is off the allowlist: the prune drops it and `check-player-files` fails
  it (checked with a real `vite build`). The editor's diff (`PublishedDiffPanel`,
  `runPublishCheck`) still reads it from `public/atlas/`, unchanged.
- The hook (`useRecentlyRevealedIds`) fetches `atlas/revealed.json` and keeps the ids in the
  search index; a missing or malformed file leaves the filter off.
- v2: no `revealed.json` for campaign stores (nothing writes one); `.last-published.json` is
  only ever written to `public/atlas/`, which a campaign site does not copy, and the allowlist
  covers every player build anyway.
- Rewritten only when the player `atlas.json` changed (or no list is committed yet), so a
  publish players can't see (a DM-only note, a config edit) keeps the list. A `revealed.json`
  write failure returns `git-failed` instead of throwing.
- Known limits: the baseline is local HEAD, so a `main` behind origin lists too much (still
  only shipping ids; the push then fails as behind), and after a failed push the next publish
  lists only its own delta. Neither leaks anything.
