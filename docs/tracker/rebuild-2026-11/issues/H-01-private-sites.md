# H-01 Cloudflare Pages, one project per campaign

Status: done (merged 2026-12-25)
Blocked by: R-19
Size: M
Branch: `phase6-hosting`
Model: Opus
Needs: the adversarial player-safety review (it decides what is sent to players)

Decision: [ADR-0007](../../../adr/0007-private-hosting-cloudflare-pages-access.md). The owner's steps:
[PRIVATE-HOSTING.md](../../../PRIVATE-HOSTING.md).

## Built

- `npm run atlas:deploy -- <check|placeholder|closed|send> --campaign <id> [--config <file>]`:
  `scripts/atlas/deploy.ts`, with the work in `scripts/atlas/private-hosting/`. `sites.ts`: which site may
  be sent. `upload.ts`: the folder that is sent, its headers, page fallback and limits.
  `cloudflare.ts`: the project, the stranger's look, wrangler. `deploy.ts`: the four actions.
- `atlas.sites.json`: campaign id to project name, empty until the owner fills it.
- `.github/workflows/deploy-private.yml`, "Send a private site": by hand only, from `main`, off until
  the variable `PRIVATE_HOSTING` is `on`. Secrets: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`.
- `publish-atlas.yml` now refuses `hosting: private` always. Nothing changes while it is `public`.
- Campaign sites only (not the v1 site): the service worker asks the network for each page first and
  stores no answer from another site (`scripts/pwaSignIn.ts`), and the manifest is fetched with the
  sign-in cookie.

## Refused, each with a test

No stamp; bytes changed or a file added after the scans; another campaign's site, also with its
stamp; a campaign the content doesn't list; a folder name; a DM site (editor or DM text), even
stamped; a stamp from another list of scans; a site older than the content; `_redirects`,
`_worker.js`, `404.html` and the like in the site; files too big; one project for two campaigns; a
project that builds from Git; any address a stranger can open.

## How the pieces fit

- **Publish chain (`publishPlan.ts`, `scanRegistry.ts`): not changed.** The deploy reads the sites and stamps the publish leaves.
- **R-67 (cutover).** `pagesCampaign` copies one stamped campaign site to `dist/` for GitHub Pages. This
  deploy reads `dist-campaigns/<id>/` and never `dist/`, so both can exist side by side. At H-04 leave
  `pagesCampaign` in place: it spares the plain build, and `publish-atlas.yml` refuses to publish it.
  `ATLAS_BASE` must stay unset in `deploy-private.yml` (these sites live at `/`).
- **R-64 (the editor's Publish screen).** The push goes to a branch; merging it changes no private site.
  The screen can add a last step, "Send to players", for the campaigns `readProjects(root)` lists,
  linking to `https://github.com/<owner>/<repo>/actions/workflows/deploy-private.yml` (its
  `compareUrl` already reads owner and repo). `deployableSite()` gives the reason in plain words when a
  local site can't be sent. The editor itself needs no token.

## Provisional calls

1. Sending is a click, not part of a merge.
2. wrangler is fetched by npm at an exact version (4.85.0) and is not a dependency.
3. `/assets/` is kept a week in the browser, everything else is asked for again.
4. All campaigns of the content must be built and stamped before one can be sent (`planServe`).

## Left

- Owner: steps 1 to 7 of the guide.
- Never run for real: wrangler, the Cloudflare API and the sign-in redirect are tested with fakes,
  written from the official docs. The first `placeholder` run is the real test.
- The real world can be sent only once it is v2 (R-67).
