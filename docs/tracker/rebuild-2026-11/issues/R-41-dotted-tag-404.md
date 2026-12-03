# R-41 A dotted tag loads on a direct link

Status: done
Blocked by: -
Size: S
Branch: `rebuild-r41-dotted-tag`
Model: Opus (scripts/ and the security path)
Needs: the adversarial player-safety review

Found by the R-36 Phase 3 playtest (2026-11-11, `previews/r36/notes.md`, gitignored).

Follow-up from R-34's review. `atlas:serve:next` returns 404 for a direct load of
`/atlas/tag/<tag>` when the tag has a dot (e.g. `v1.2`), because a missing name with an extension
is treated as a missing asset. No tag in `content-next/` has a dot today, so nothing shows yet.

## Acceptance criteria

- `/atlas/tag/v1.2` gets the site's `index.html` on the local server, like any other route.
- A missing asset (`/assets/x.js`) still gets a 404 (R-34's rule).
- Fix by limiting the 404 rule to asset folders or known extensions. Check what the hosted site
  (GitHub Pages) does with the same URL and note it.
- Test in `scripts/atlas/serveCampaigns.test.ts`.

## Touches

`scripts/atlas/serveCampaigns.ts`, its test.

## Done (2026-12-03)

The 404 rule now covers only assets: a missing path under `assets/` or ending in a file type the
server serves (`CONTENT_TYPES`). Any other missing path, dotted or not, gets `index.html`.

Hosted site: GitHub Pages has no such split. `publish-atlas.yml` copies `index.html` to `404.html`,
and Pages answers every missing path with it at status 404, so `/atlas/tag/v1.2` renders there
(status 404) and a missing asset gets the HTML page, also at 404.

Trade-off, pinned by a test: a route whose last part ends in a served file type (a tag named
`foo.json`) still gets a 404 locally, where the hosted site renders it.
