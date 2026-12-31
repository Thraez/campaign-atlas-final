# Commands reference

Every script in `package.json` that a person runs, grouped by what you're trying to do. Hooks that
run by themselves (`predev`, `prepare`) are left out.

Run each one from the repo folder with the npm command shown; that works on the Mac and on
Windows. Some also have a **Windows-only** launcher in [`bin/`](bin/): double-click it to run the
command without opening a terminal. [`bin/README.md`](bin/README.md) explains how to pin them.

---

## 1. Daily authoring

### `npm run dev` · Windows: `bin/dev.cmd`

Starts the Vite dev server with the full editor and the local routes it saves through (`/__atlas/`). Open
`http://localhost:8080/atlas` for the player view or `/atlas/edit` for the editor. Leave it
running. When you open or reload `/atlas` after a change, it builds the DM atlas again first; if that
fails, you see the last good one and the terminal says why. It answers only on this computer, also with
`--host`: see `npm run preview` to show players.

### Open the editor · Windows: `bin/open-editor.cmd`, `bin/launch-editor.cmd`

`open-editor.cmd` opens `http://localhost:8080/atlas/edit` in the browser while `dev` is running.
`launch-editor.cmd` starts `dev` too. On the Mac, run `npm run dev` and open the address yourself.

### `npm run atlas:new -- --name "Friday Table"`

Starts an empty atlas, with one campaign of that name that sees nothing yet, in the folder
`atlas.config.json` names (`--config <file>` for another). The editor offers the same when that folder
is empty. A folder with files in it is left alone; with `--replace` it is moved whole to
`backups/content-<time>/`. Stop `dev` first.

### `npm run atlas:build` · Windows: `bin/atlas-build.cmd`

Re-reads `content/` and writes the atlas **with DM content** to `.local-atlas/` (gitignored; the
editor reads it from there). The dev server does this by itself when you open or
reload `/atlas` after a change, also one made outside the editor. Run it yourself to see the build report.

---

## 2. Publishing

### `npm run atlas:publish` · Windows: `bin/atlas-publish.cmd` ⭐

**Run this before pushing to `main`** (a push to `main` publishes the site). In order:

1. The strict player build: for each campaign its own store in `.atlas-campaigns/<id>/atlas/`, DM content
   stripped.
2. Per campaign: a public dir holding the app's static files and that campaign's store only, built by
   Vite (player mode) into `dist-campaigns/<id>/`. Nothing of `public/atlas/` or of another campaign
   goes in.
3. The safety scans below, on every campaign's store and site, the campaign-isolation scan included.
   A campaign whose build or scan fails fails the whole publish.
4. A stamp beside each site that passed (`dist-campaigns/<id>.scans-passed.json`, never shipped).
5. The site of the campaign that `"pagesCampaign"` in `atlas.config.json` names is copied into `dist/`, with
   a `404.html`. `dist/` is what the workflow uploads to GitHub Pages; a failed publish leaves none.

Exit 0 means it's safe to commit and push. Anything else: don't ship. Set `ATLAS_BASE` to the site's
path (`/campaign-atlas-final/`) when the result is meant for GitHub Pages.

Before step 1 it stops at a file too big to send, and names it. It also brings "Recently revealed" up to
date, as the editor's check does: it then says to commit `_atlas/revealed.json` with the rest. When the
publish fails, that file is put back.

### `npm run atlas:publish:next` (the test world, local only)

The same command with `-- --config atlas.next.config.json`: publishes every campaign of
`content-next/`. No workflow runs it and nothing it writes is deployed. It names no `pagesCampaign`, so its
`dist/` is a plain site build from `public/atlas/`, which it scans too. It writes to the same folders as
`atlas:publish`: the last one you ran is what is there.

### `npm run atlas:serve:next` (the test world's sites, local only)

Serves what `atlas:publish:next` built, unchanged: each campaign's `dist-campaigns/<id>/` on its
own port (base `/`, so it is the site a deploy would upload), plus a campaign picker ("Test site
only") on one more port. It prints the ports: the picker on 4300, campaigns on 4301, 4302, ... in
the order `content-next/` lists them; `-- --port <n>` moves the picker to `<n>` and the campaigns
after it. The preview pane's `atlas-campaigns-preview` (`.claude/launch.json`) runs it.

- It binds `127.0.0.1` only and answers only `localhost`/`127.0.0.1` hosts.
- A site port serves files of its own dir only: no `..` (raw or encoded), no backslashes, no link
  that leaves the dir, no directory listing; an unknown path gets the site's `index.html` (so a
  route like `/atlas/tag/v1.2` works), except a missing asset (under `assets/`, or ending in a file
  type the site serves, like `/x.png`), which is a 404.
- The picker lives in memory: it is never written into a site, and the command refuses to start
  if any site holds the picker or another campaign's name.
- It refuses, naming `atlas:publish:next`, when `dist-campaigns/` is missing, a campaign has no
  site, a site dir is a link, or anything under `content-next/` (a file, or a directory, so a
  deleted or renamed note counts) or `atlas.next.config.json` is newer than a site's
  `atlas/atlas.json`.
- It also refuses a site without a valid scans-passed stamp (`dist-campaigns/<id>.scans-passed.json`,
  beside the site, never shipped). `atlas:publish:next` writes one per site only after every scan
  passed, recording the scans and a hash of the site's `atlas.json` and of every file in it,
  taken right before the scans ran and checked again before stamping; a failed publish leaves
  none (and removes old ones), and a site changed after its scans no longer matches its stamp.
  While serving, every request rechecks the site's stamp and gets a 503 once it no longer matches.
- The picker links to `http://127.0.0.1:<port>/`, the address it binds.

### `npm run atlas:deploy` (a campaign's private site)

`npm run atlas:deploy -- <action> --campaign <id> [--config <file>]`. The usual way to run it is the
"Send a private site" workflow on GitHub; [docs/PRIVATE-HOSTING.md](docs/PRIVATE-HOSTING.md) has the
steps. `atlas.sites.json` says which Cloudflare project each campaign has.

- `check` (the default): says whether the built site may be sent. Sends nothing.
- `placeholder`: makes the project and uploads an empty page.
- `closed`: asks for the site as a stranger; fails unless every address asks to sign in.
- `send`: `check` and `closed`, then the upload, then `closed` again on the real files.

It takes a campaign, never a folder, and refuses (exit 2) a site without a scans-passed stamp for
exactly the bytes it holds, another campaign's site, a DM site, and any project strangers can open.
All but `check` need `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in the environment.

### `npm run atlas:build:player` · Windows: `bin/atlas-build-player.cmd`

The strict player build alone. Use it to see in `.atlas-campaigns/<id>/atlas/atlas.json` exactly what the
players of a campaign get.

### `npm run atlas:scan`

The scans alone: runs every scan below at once on what's already built. `-- --config
atlas.next.config.json` scans the test world's campaigns.

### `npm run atlas:tree`

Prints, for each campaign, the ocean and the map tree: each map's verdict (ships, or why not) and
its state, and per map how many pins, regions, routes and sound areas ship, of how many. It reads
only; it names hidden things, so its output is for the DM. On `content/` it shows the one map for
`main`. `npm run atlas:tree -- --config atlas.next.config.json` shows the test world
(`content-next/`, never published), where the two campaigns differ.

### `npm run build` · Windows: `bin/build.cmd`

A player-mode build of the app into `dist/`, to check that it builds. The editor and the save endpoint are
left out (`__INCLUDE_EDITOR__`). **It is not your site**: it takes the atlas from `public/atlas/`, which is
the last one from before schema v2. Your site is what `atlas:publish` puts in `dist/`.

### `npm run build:player`

The same build in Vite's `production` mode, by name.

### `npm run preview` · Windows: `bin/preview.cmd`

Serves `dist/` locally, to see what GitHub Pages will serve. Run it after `atlas:publish`.

To show the atlas to players on the same network, run `npm run preview -- --host` and give them the
"Network" address it prints. They get the published site and nothing else.

---

## 3. Safety scans

`atlas:scan` runs all of these. Run one alone when you want a fast answer. Each takes a folder
(`dist`, or a campaign's `dist-campaigns/<id>`); the Windows launchers pass `dist`.
Run alone, `atlas:audit-assets` looks at `public/atlas/assets`, the old folder; `atlas:scan` runs it on what
players get.

| Command                                    | Windows launcher                     | What it catches                                                 |
| ------------------------------------------ | ------------------------------------ | --------------------------------------------------------------- |
| `npm run atlas:check-secrets <dir>`        | `bin/atlas-check-secrets.cmd`        | DM sentinels and editor fingerprints. The most important guard. |
| `npm run atlas:check-derived <dir>`        | `bin/atlas-check-derived.cmd`        | DM content leaking through derived fields.                      |
| `npm run atlas:check-shape <atlas.json>`   | `bin/atlas-check-shape.cmd`          | A player atlas with the wrong structure or DM-only blocks.      |
| `npm run atlas:audit-assets`               | `bin/atlas-audit-assets.cmd`         | Referenced images and maps that don't exist; orphan files.      |
| `npm run atlas:check-image-privacy <dir>`  | `bin/atlas-check-image-privacy.cmd`  | Image metadata that shouldn't ship (GPS, author).               |
| `npm run atlas:check-fog <dir>`            | `bin/atlas-check-fog.cmd`            | Anything under fog that reached the player build.               |
| `npm run atlas:check-player-secrets <dir>` | `bin/atlas-check-player-secrets.cmd` | Unstripped `{{secret:}}` markers or character-secret plaintext. |

### `npm run atlas:publish:integrity-smoke`

Checks the scans themselves: feeds each one a planted leak and confirms it still fails. Run it
after changing a scan or the publish chain. `-- --config atlas.next.config.json` (after
`atlas:publish:next`) also runs each pair on a copy of every campaign's store and site.

---

## 4. Code checks

### `npm run verify`

`typecheck:all`, then `lint`, then `test:ci`: everything a change needs before it's done.

### `npm run typecheck:all`

TypeScript over the app (`npm run typecheck`) and over `scripts/` (`npm run typecheck:scripts`). Each
also runs alone.

### `npm run lint` · Windows: `bin/lint.cmd`

ESLint over the repo.

### `npm run format` and `npm run format:check`

Prettier over `src/` and `scripts/`: `format` rewrites the files, `format:check` only reports.
The pre-commit hook runs `format:check`.

### `npm run test:ci` · Windows: `bin/test.cmd`

The whole test suite in 4 shards (about 3 minutes). One unsharded `vitest run` runs out of
memory. A shard that only hits vitest's worker timeout, with every test passing, is re-run once.
`npm test` runs this too.

### `npm run test:watch` · Windows: `bin/test-watch.cmd`

Vitest in watch mode. Use it on a few files at a time (`npm run test:watch -- src/test/…`), not the
whole suite.

### `npm run test:coverage`

Vitest with a coverage report. Unsharded, so give it a folder or file.

---

## 5. Images, maps and audio

### `npm run images:optimize`

Converts PNG/JPEG images to WebP and updates the references. It replaces the originals. Safe to
run again. The encoding rules live in `src/atlas/assets/imageEncoding.ts`.

### `npm run maps:optimize`

Makes WebP twins of oversized map PNGs under `public/atlas/assets/maps` and points `world.yaml` at
them. Maps stay lossless; the PNG is kept. It works on the old place of the maps only: they are in
`content/<world>/_atlas/images/` now, and the editor makes the WebP itself when you add a map.

### `npm run audio:transcode`

Makes the `.ogg` and `.m4a` copies of the starter-ambience WAVs that ship to players. Needs
`ffmpeg`.

---

## 6. Snapshots and backups

### `npm run atlas:snapshot` · Windows: `bin/atlas-snapshot.cmd`

Saves a baseline of `public/atlas/`, for the old editor's list of changes. Nothing uses it now that the
content is schema v2; the editor compares with what is on GitHub.

### `npm run atlas:backup` · Windows: `bin/atlas-backup.cmd`

Zips the whole atlas, pictures and sounds included, into `backups/<timestamp>.zip`: `content/`, the
folder the editor works on, `public/atlas/assets/` and the config files. Add `-- --keep N` to keep only
the newest N. **Make a full copy (zip)** in the editor, under **Earlier versions**, does the same. The
zip holds DM secrets.

### `npm run atlas:restore`

Lists the backups and says what to type. `-- --restore <zip> --out <dir>` unpacks one into a new, empty
folder, checks that every file is there, and says what to copy where. It never touches the atlas.

---

## 7. Setup and other builds

### `npm install` · Windows: `bin/install.cmd`

Installs dependencies. Run it on a fresh clone and after `package.json` or the lock file changes.

### `npm run build:editor` · Windows: `bin/build-editor.cmd`

A production build **with** the editor. Rarely needed; never publish it.

### `npm run atlas:migrate-v2`

Migrates a content root from schema v1 to v2 (ADR-0003), **into a separate folder**. Never writes to the
content root. `content/` was migrated in R-67; what is left to use here is `--down`, for going back.

- No flags (or `--dry-run`): prints what it would write and writes nothing.
- `-- --out <dir>`: runs the check below first and, only if it passes, writes the migrated tree to
  `<dir>`. The folder must be new or empty, outside the content root and the vault (the saved `vaultPath`, which must be absolute, and any folder with `.obsidian/` in or above it). v2 input is
  left as is.
- `-- --check`: migrates into a temp folder and builds both: the v1 player output of the original
  against the v2 player output of the copy (campaign `main`), the DM builds (the copy must hold
  every item), and a v1 -> v2 -> v1 round trip. It prints any difference and fails on one.
- `-- --down --out <dir>`: v2 back to v1, refusing what v1 can't say (several campaigns, a child
  map, a campaign other than `main`, a sound missing from `public/`). It checks first that the v1
  copy shows players what the v2 original shows campaign `main`. What it can't carry over it hides and
  lists. It also puts pictures that only the world's folder has into `public/`, when players see them.
  Steps: [docs/WORKFLOWS.md](docs/WORKFLOWS.md), "Back to the old editor".

### `npm run build:dev`

A Vite build in development mode, for debugging the build.

---

## Cheat sheet

| I want to…                                 | Run                                           | Windows launcher              |
| ------------------------------------------ | --------------------------------------------- | ----------------------------- |
| Edit maps, pins, notes, fog                | `npm run dev`, open `/atlas/edit`             | `bin/launch-editor.cmd`       |
| Rebuild after editing markdown in Obsidian | `npm run atlas:build`                         | `bin/atlas-build.cmd`         |
| Ship to GitHub Pages                       | `npm run atlas:publish`, then commit and push | `bin/atlas-publish.cmd`       |
| Check a player build for DM leaks          | `npm run atlas:check-secrets dist`            | `bin/atlas-check-secrets.cmd` |
| Check every map and image exists           | `npm run atlas:audit-assets`                  | `bin/atlas-audit-assets.cmd`  |
| Start an atlas from nothing                | `npm run atlas:new -- --name "Friday Table"`  |                               |
| Back up before a risky edit                | `npm run atlas:backup`                        | `bin/atlas-backup.cmd`        |
| Check a change is done                     | `npm run verify`                              |                               |
| Set up a fresh clone                       | `npm install`                                 | `bin/install.cmd`             |

---

## Adding a command

1. Add the script to [`package.json`](package.json).
2. Add it to this file under the right group.
3. For a Windows launcher, copy any `.cmd` in [`bin/`](bin/) and change its `call npm run <name>`
   line ([`bin/README.md`](bin/README.md) has the template).
