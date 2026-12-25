# R-52 Player-local storage is kept per campaign

Status: done (merged 2026-12-25)
Blocked by: -
Size: S
Branch: `fix-r46-r52-remade`
Model: Opus

Remade 2026-12-23 from its line in `docs/TODO.md`: the first version was never pushed, and the
checkout that held it is gone.

## Done

- `src/lib/playerScope.ts`: notes, visited places, the character key and unlocked secrets get a key
  per campaign (`<key>:c=<id>`). The atlas loader sets the campaign as soon as the atlas names it.
  A v1 site has none and keeps today's keys, so nothing is lost on the live site.
- Sound and calm mode are device preferences and stay shared.
- Tests: `src/test/lib-player-scope.test.tsx`.
