# R-77 Product review: start from nothing, earlier versions, backups and the user docs

Status: done (merged 2026-12-25)
Size: L
Branch: `phase6-product`
Model: Opus

What stood between this atlas and one you could hand to another DM. The holes that had no ticket are
built here; the rest is listed below, worst first.

## What was built

**Start from nothing.** With no atlas in the content folder the editor shows "Start your atlas": one name,
one button. `npm run atlas:new -- --name "Friday Table"` does the same, and with `--replace` it moves an old
atlas whole to `backups/` first. Both refuse a folder with files in it.

**Earlier versions** (on the left, under The atlas). The editor keeps the atlas's text files before a save,
at most every half hour: all for two days, one a day for 60 days, then one a month. Pick a time, tick what
you want back, and it says what players would see because of it. It is one step, and Undo works. "Make a full
copy (zip)" is the same as `npm run atlas:backup`; `atlas:restore` lists the copies and says what to type.

**Campaign names and deleted campaigns** (R-79: `campaigns-name-blocks-publish`,
`campaigns-delete-leaves-site-unsaid`). See there for what each does now.

**User docs**: `README.md`, `docs/QUICK_START.md` and `docs/WORKFLOWS.md` are new and describe the atlas after
the switch (R-67). They are in a commit of their own. The old README is `docs/archive/README-old-editor.md`.

## Found by using it, and fixed

1. **A new atlas could not be published while its only map was hidden.** The editor calls every map's first
   layer `base`. With no map shipping, that word was a secret, and it is in the player app itself. So a new
   DM met a wall of "would have leaked", and a second campaign with everything hidden stopped every publish.
   `base` as a layer id is no longer in the list of secrets. The map's id, its name, its pictures and
   every other layer id still are (`resolveCampaign.ts`, tests beside it).
2. Bringing back a deleted map without what the campaigns see left it unfound, and nothing said so. Now
   the panel says it before you press the button.
3. On Windows a build stopped when a virus scanner had the new folder open. It now waits, up to 3 seconds.
4. First steps began with "Open a map" when there was none.
5. The warning about public files said "test world", also in a real atlas.
6. `npm run dev` built the old way, with errors, when there was no atlas yet.
7. Earlier versions said "Players see nothing new" while an old world or campaign name went back to their site.
   It now names these too, and a world's calendar, credits and water, the ocean, and where maps lie on it.

## Where things are

- `scripts/atlas/startAtlas.ts`, `new-atlas.ts`, `liveContent.ts` (which editor owns the live content).
- `scripts/atlas/editor-history/`, `editor-routes/history.ts`, `src/editor/history/`.
- `scripts/atlas/backup.ts`, `scripts/atlas/build/renameHeld.ts`.
- `src/editor/model/campaignNames.ts`, `panels/CampaignsPanel.tsx`; the publish check's part is in
  `scripts/atlas/editor-publish/check.ts` and `explain.ts`.

## Provisional calls (for Isak's look)

1. A campaign name equal to another's, or part of it ("Lantern" beside "Lantern Road"), is refused: that
   publish would always stop. A name that a place or note has only gives a warning, because alone it does
   no harm.
2. The campaign of the public site can't be deleted in the editor, only renamed. The setting that names it
   (`pagesCampaign`) is in `atlas.config.json`.
3. Earlier versions are on this computer only, not in git, and hold no pictures. A deleted picture comes back
   while the editor's trash has it.
4. A full copy holds DM secrets and isn't locked with a password.
5. "Earlier versions" is a button on the left. Before, only Find had it.
6. Earlier versions names the picture credits of a world that go back, also when players don't get that picture.
   One name too many is better than one too few.

7. **Two ways back** (R-82 did what is advised here). R-73 built "Older saved copies" (behind "Saved": per file, ten minutes apart, six
   kept) while this ticket built "Earlier versions" (the whole atlas, for months, one step, with what
   players would see). Both work and both are kept. One is enough for a DM. My advice: let "Saved" open
   Earlier versions, keep versions ten minutes apart for the last hours, and drop the saved copies.

## Known limits

- A full copy doesn't wait for a running sync. Made in the middle of one, it can hold half of it.
- `atlas:new --replace` needs the dev server stopped. It says so.
- Changing `pagesCampaign`, private hosting and the site list is still done in files.
- The player site of an empty atlas shows an empty ocean and "Pick a pin on the map".

## What still stands between this and a product to recommend

1. **Secrets in a public repository.** The site is safe, the files are not. Private hosting
   (`docs/PRIVATE-HOSTING.md`) takes ten parts in two services. Until that is easier, only a DM without secrets can use it as it comes.
2. **Publishing leaves the editor.** A pull request on GitHub is a strange last step for somebody who doesn't
   write software.
3. **Installing needs a terminal**, Node and Git. There is no app to double-click on a new computer.
4. **One computer at a time.** Sync's memory and earlier versions don't travel, and there is no button to fetch
   what another computer published.
5. **The open lines of R-79**, first the ones about notes: a synced lore note can still stop a publish.
6. **No way back for a DM alone** after a bad publish except GitHub's Revert button (WORKFLOWS.md says how).
7. **Languages.** All texts are in the code, in English. Fine for one table; a translation means a pass over
   every panel.

## Can it grow?

- **Worlds and maps:** yes. Nothing depends on a first world, and R-68 measured a big atlas. A world can't be
  deleted in the editor yet (R-79, `world-6`).
- **Campaigns:** yes. Each is one file. Every campaign adds one site build and its checks to a publish.
- **Kinds of notes:** the editor offers the kinds in the code and any kind a note already has in its file.
  An icon and a place under Browse for a new kind are a change in the code.
- **Another DM:** as a copy of the repository, yes: name, address and content are in config and content files.
  Two DMs in one atlas at the same time: no, on purpose (`docs/NON_GOALS.md`).

## Checked

Automated: `startAtlas`, `new-atlas`, `editor-start`, `editor-history-*`, `thin`, `renameHeld`,
`editor-campaign-names`, `editor-campaigns-panel`, `editor-publish`, `resolveCampaign`.

By hand in headless Chrome on `content-next` (2026-12-24, Windows): start from an empty folder; first map; pin
with a new note; show all three; preview after the first map while hidden, and with the pin; the publish check
with only a hidden map and with a new, empty campaign (all green; the commit button was not pressed);
delete a map and bring everything back (the same content afterwards, pictures too); full copy; the
name warnings and refusals; deleting a campaign; the locked campaign. The commands `atlas:new` (both ways),
`atlas:backup` and `atlas:restore` ran for real, and the unpacked copy was the same as the original.

Not checked: a Mac, a real publish of a new atlas, and the switch itself.
