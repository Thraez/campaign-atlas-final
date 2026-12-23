# 0007. Private hosting: one Cloudflare Pages project per campaign, behind Access

Status: proposed (2026-12-23). The host, one project per campaign and the emailed PIN were decided in
ADR-0002; what is new here is how a site gets there and what stops a wrong one.

## Context

Real vault content waits until no stranger can open a player site or the repo (ADR-0002, R-01).
`atlas:publish` builds `dist-campaigns/<id>/` per campaign and stamps each site its scans passed on
(ADR-0004, R-42). GitHub Pages can't ask for a sign-in on a personal account.

## Decision

**One project per campaign, direct upload only.** `atlas.sites.json` maps a campaign id to a Pages
project. Two campaigns can't share one. A project connected to Git is refused, so Cloudflare never
builds or publishes by itself. All uploads go to the production branch; there are no previews.

**The upload takes a campaign id, never a folder** (`scripts/atlas/private-hosting/`). It sends only a
site whose stamp matches its bytes and today's list of scans, that holds its own campaign's
`atlas.json`, no other campaign's name, no editor and no DM text. It is sent from a copy checked against the
stamp. Everything else is refused.

**Closed before and after.** The first upload is an empty page. A real one is refused until every
address of the project (`<name>.pages.dev`, any own domain, and the newest upload's own
`<hash>.<name>.pages.dev`) sends a stranger to the Access sign-in page. The same is asked again after
the upload, for the page, the atlas, the search index, a picture, a sound and a script.

**It starts by hand.** `deploy-private.yml` runs on "Run workflow" only, from `main`, and only when
the owner has set the repository variable `PRIVATE_HOSTING` to `on`. It builds, scans and sends in
one job, without the test suite (plan.md, question 5). Only the last step gets the token.

**GitHub Pages stops at `hosting: private`.** A Pages site is open to everyone even when its repo is
private (a paid plan allows that), so `publish-atlas.yml` refuses `private` always. It used to refuse
only while the repo was public.

**How a site is served.** `_headers` and two `404.html` files are added to the copy, not to the
scanned site. Unknown paths get `index.html`; a missing file under `assets/` or `atlas/assets/` is a 404. Everything is asked for again each time, except `/assets/` (hashed names), kept a week. Nothing
is indexed, framed, or readable by other sites.

**The service worker of a campaign site asks the network for each page first**
(`scripts/pwaSignIn.ts`). With a stored page first, a player whose sign-in ran out would see the old
atlas for good and never be asked to sign in. The v1 site's worker is unchanged.

## Options rejected

- **Workers with static assets.** Cloudflare now recommends them for new sites. Pages still has
  everything needed here, and ADR-0002 chose it. Only `cloudflare.ts` and `_headers` would change.
- **Deploy on every merge.** Later, perhaps. One wrong setting would then publish by itself.
- **wrangler as a dependency.** It is large and only the upload needs it; npm fetches one exact
  version. 4.85.0 runs on this repo's Node 20; newer ones need Node 22.
- **A wrangler config file.** It describes one project; this repo has one per campaign.

## Consequences

- A campaign's players are a list of emails in Cloudflare, kept by the owner.
- A player who was let in keeps what their device stored, also after they are removed.
- Files over 25 MB, or more than 20,000 files, are refused before the upload. A large lossless map
  could meet the first; then it needs tiles (ADR-0008) or R2.
- On a very slow connection a campaign site waits for the network instead of showing the stored page.
