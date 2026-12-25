# R-105 Secrets for one character on a site GitHub builds

Status: done (merged 2026-12-25)
Blocked by: none
Size: M
Branch: `character-secrets`
Model: Opus

A note's secret "For one character" is locked with that player's key. The keys are only on the DM's computer
(`<world>/_dm/character-keys.yaml`, ignored by git), so the site GitHub built left those secrets out.

## Done when

- The build takes the same keys from the environment variable `ATLAS_CHARACTER_KEYS`. A world's file on disk wins
  over it. Missing or empty: as before. Not readable: the build stops, and shows no part of the value.
- `publish-atlas.yml` and `deploy-private.yml` fill it from a GitHub secret of that name, in the one step that
  builds and scans.
- `check-player-secrets` looks for the keys of the variable too, and for the hidden text as before.
- The Player keys panel copies the value (**Copy for GitHub**), and says where to paste it.
- Publish's "Worth a look" says what is still to do, and that the editor can't see whether GitHub has the keys.
- The guide has the owner's steps.

## Decided

- One value for the whole atlas, `{ world: { name: key } }` on one line, since GitHub holds one secret per name. A
  copy for one world would wipe the keys of the others.
- The file wins per world, not per name: a name taken out of the file is really gone.
- Nothing the variable holds is quoted, not even a character's or a world's name: the logs of a public repository
  are public.
- `atlas:publish` keeps the variable from the site builds (Vite). Only the player build and the scans need it.
- `atlas-pr-check.yml` doesn't get it. Its build leaves these secrets out, as before.
- A key under 8 letters isn't searched for in the output, as before. The editor makes longer ones.

This doesn't hide the text in the repository: while that is public, anyone can read it there. The guide says so.

## Left for the owner

Put the secret on GitHub (`docs/DM_GUIDE.md`, "Keep a secret for one character"), publish, and open one secret on
the real site with its key.
