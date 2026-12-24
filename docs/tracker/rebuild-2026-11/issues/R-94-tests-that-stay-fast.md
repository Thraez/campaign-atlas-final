# R-94 Tests that stay useful and fast

Status: in-review
Blocked by: nothing
Size: S
Branch: `phase6-test-practice`
Model: Opus

Isak, 2026-12-24: proper tests and workflows that don't waste time. The research and the audit are in
`docs/research/2026-12-*.md`, the rules in `docs/agents/testing.md`.

## Done

- The sanitizer is loaded when a Node test first uses it (`src/test/helpers/lazySanitizer.ts`). With the
  sanitizer broken on purpose, 5 of the 11 tests in `atlas-sanitize-html.test.ts` go red.
- The two limits on speed (dmMarkup, closeEntries) take the shortest of up to five runs.
- Merges without conflicts check the types. Before, git ran no hook at all for them.
- The round's script writes down each test that is red in the full run and green alone.

## Left

1. Asked Isak: the safety set of the audit's section 5 at each merge, about a minute.
2. Fixed waits in editor-page, soundscape-per-map, AtlasViewer.v2 and editor-preview: wait for a condition.
3. `editor-publish-attacks` (91 s): one push for the four copies of the players' keys, each named when it fails.
4. `scan-fast-way`: fewer random texts per run, ten times as many in the gate.
5. The old editor's tests go with it (R-70). `player-import-graph` stays: point it at the new editor.
6. Tests that repeat CSS or source text (the audit's section 3).
