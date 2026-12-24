# R-100: The way back from schema v2

Status: open
Depends on: R-67 (the switch), R-70 (the old editor's page)

## Why

If the new editor disappoints, the DM must be able to go back. It was tried on a copy on 2026-12-24:
both pull requests merged, ordinary edits made on v2, then back. It works, every edit was kept and
nothing hidden became visible. But `atlas:migrate-v2 --down` refused ordinary edits, twice.

## The way back, as it worked

Clean tree first. The hashes are in `git log --merges --first-parent`.

```
npm run atlas:backup
git revert --no-edit -m 1 <merge of the old editor's removal>
npm run atlas:migrate-v2 -- --down --out ../v1-content
git revert --no-edit -m 1 <merge of the switch>      # conflicts in world.yaml
mv content ../v2-content
cp -r ../v1-content content
git add -A content
git revert --continue
npm run atlas:build:player
```

Then commit `public/atlas`. Until that build it still holds what players could see before the switch,
so a note hidden since then is still in it: never publish before the build and its scans.
Reverting alone, without `--down`, is right only when nothing was edited since the switch.

## To do

`--down` writes nothing when it refuses, which is right. These refusals are in the DM's way:

1. A note for players with a picture in its text: `search-index.json [2].bodyText` differs only by the
   picture's file name. A false alarm with no way past it.
2. A note for players that links to a hidden one: refused as a leak without naming the note, where v2
   warns and takes the name out. Name the note and the link; or take the name out, as v2 does.
3. A hidden note whose pin is still set to players: say which pin, and that hiding the pin solves it.
4. A note with a `notes:` entry (who sees it, per campaign): say what goes back and what can't.
5. A picture that is only in the world's folder: copy it to where v1 looks.

Known and accepted: a hidden pin on a visible note is dropped with a warning; links from a pin to a map
and a map's own zoom don't exist in v1.

Done when the try above passes with those five edits made, as a test on invented content, and the
commands stand in `docs/WORKFLOWS.md`.

Not tried: a browser, saving in either editor, a full publish, a second campaign, fog, areas, routes.
