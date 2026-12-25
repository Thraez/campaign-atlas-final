# R-53 The gate runs on Windows

Status: done (merged 2026-12-25)
Blocked by: -
Size: S
Branch: `fix-r46-r52-remade`
Model: Opus

`npm run gate` failed on an untouched `main` on Isak's Windows PC (2026-12-23), 20 tests plus one
file, none of them a product fault: links to files need Developer Mode there, two tests compared
paths with `/`, one relied on folder order, one on a read-only folder, one ran a shell launcher.

## Done

- `src/test/helpers/links.ts`: `linkDir` uses a junction on Windows; `CAN_LINK_FILES` skips the tests
  that need a link to a file where the account can't make one. They all still run on macOS and Linux.
- Paths, order and the launcher are handled the same way on every system.
