# Delete the redundant audio prune plugin

Status: done
Area: player build (vite)
Payoff: low · Size: S

`prunePlayerFilesPlugin`'s allowlist already removes every source-named audio bed; its header
(`vite-plugin-prune-player-files.ts` ~17-19) says whichever plugin runs first removes them.
`vite.config.ts` (~179) still registers `prunePlayerAudioPlugin`.

## Acceptance criteria

- The plugin and its test are gone; a test shows the files plugin removes a source-named bed.

## Done (2026-12-03)

Deleted `scripts/vite-plugin-prune-player-audio.ts`, its test and its registration in `vite.config.ts`. `prunePlayerFilesPlugin` removes the source-named beds through the player allowlist; `src/test/sound/prunePlayerFilesAudio.test.ts` pins that (source-named beds and the manifest go, the hashed copies `atlas.json` names stay).
