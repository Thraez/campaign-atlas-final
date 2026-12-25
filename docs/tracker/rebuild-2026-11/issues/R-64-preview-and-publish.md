# R-64 Player preview and Publish in the new editor (E11, E12)

Status: done (merged 2026-12-25)
Blocked by: R-62 (stacked on its branch)
Size: L
Branch: `phase6-publish`
Model: Opus

`ux-flows.md` flows h and i, on `content-next/` at `/atlas/edit-next`: "Preview as players" and
"Publish" in the top bar.

## Where things are

- `src/editor/publish/`: `PreviewScreen`, `PublishScreen`, their shared parts, and `useJob`, which
  follows a job on the server. The screens cover the editor, which stays mounted underneath, so
  camera and selection are kept.
- `scripts/atlas/editor-routes/publish.ts`: the routes. Each POST starts a job; `GET job` follows it.
- `scripts/atlas/editor-publish/`:
  - `jobs.ts`: one job at a time, holding the build lock until its last process has ended.
  - `child.ts`: Node child processes without `npx` or a shell. A stop ends them, and so does the dev
    server closing.
  - `preview.ts`: the preview. `check.ts`: the publish chain. `push.ts`: the commit and push.
  - `published.ts`: a build of what `origin/main` holds, to compare with.
  - `content.ts`, `explain.ts`: from a failed build or scan to words, file, line and a thing to select.
  - `warnings.ts`: what stops nothing.
- `scripts/atlas/scanReport.ts`: the scans one at a time, each reported to the process that started
  them. `publish-orchestrator.ts` uses it only when it has a message channel; the command line is as
  it was.
- `src/atlas/publish/campaignChanges.ts`: what changes for players between two player builds.

## How the preview works

The dev server runs the app in development with the editor in it, so it can't show what players get.
The real player app is built once with Vite and kept in `.local-atlas/player-preview/` until `src/`,
`scripts/` or a config changes. After that a preview is the campaign's own strict build, a copy of the
app with that campaign's name and data, and all 16 scans on both. It is served on `127.0.0.1` on a free
port of its own, so the editor and other campaigns are other origins. Every request checks that the
site is still what was scanned. Nothing is served when a build or scan fails.

Measured on a busy machine: 33 s the first time (24 s of it the app), then 9 to 12 s.

## Provisional calls (for Isak's look)

1. "Last published" is the content folder on `origin/main`: merging there publishes. The check
   fetches it. When there is no connection it compares with the last known one.
2. The commit goes on a `publish/<date>-<time>` branch, and the DM's checkout moves to that branch.
   Later changes go on the same branch until it is merged.
3. The push refuses when the branch has any commit that touches something outside the content folder.
4. The repo's pre-commit hook runs on that commit and can take minutes. This part can't be stopped.
5. The messages quote a hidden name when a scan found one. Only the DM's own computer sees them.
6. A link to a hidden note and a name collision stop the publish, because the strict build refuses
   them. The link warning is for links to notes that don't exist.
7. A note without a pin has no "Show in editor": its file and line are shown.
8. The service worker is left out of the preview: the app starts none in a frame.
9. `revealed.json` is still not written for v2 sites, so search on them has no "recently revealed"
   list. The changes this screen computes could feed it.
10. Leaving a screen while a preview or check runs stops it.

## Checked

Automated: `editor-preview.test.ts` (one real app build, both test campaigns, end to end),
`editor-publish.test.ts` (routes, chain, failure mapping, and git with a bare remote on disk),
`campaign-changes.test.ts`, `publish-screens.test.tsx`.

By hand, without the screens: the whole real chain through `runCheck` on `content-next/`, green in
104 s with real scans, stamps and a comparison with `origin/main`.

Not checked: the screens in a browser, and a push to GitHub.
