# R-94 Tests that stay useful and fast

Status: done (merged 2026-12-25)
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
- `npm run test:safety`: the tests of what players may see, by the list `scripts/dev/safety-tests.txt`. Run
  every now and then, once a few branches are joined, not at every commit or merge (Isak, 2026-12-24).
- The round's script writes down each test that is red in the full run and green alone.

## Done, second part (branch `phase6-tests-2`, not reviewed yet)

- No fixed waits in editor-page, soundscape-per-map, AtlasViewer.v2 and editor-preview. They wait for: the
  "Undone" message not being marked as leaving; the saved session; the card's timers run out on a faked
  clock; the preview job's first step running. Each new form was seen red with its guard broken.
  soundscape-per-map: red when the session is not saved, green when saving takes 1,000 ms instead of 300.
- AtlasViewer.v2: the pin that opens a map is waited for before it is clicked. One run went red without it.
- `editor-publish-attacks`: the four copies of the players' keys are one test with one sending push.
- `scan-fast-way`: 1,000 and 600 random texts instead of 4,000 and 2,500, plus three fixed texts. `npm run gate`
  sets `FAST_WAY_TIMES=10` for its test step.
- CSS and source text: the secrets page's heading test reads the drawn page, not the source file.

## Safety tests changed, and what went red

**editor-publish-attacks, the copies of the players' keys** (before: four tests, now one). `missed` lists by
name every copy whose push was not refused for the keys.

| Broken                                        | Named in the red test                              |
| --------------------------------------------- | -------------------------------------------------- |
| push.ts: no check of what git follows         | all four                                           |
| `KEYS` takes only `character-keys.yaml`       | `- Copy`, `.bak`                                   |
| `KEYS` minds letter case                      | `old/Character-Keys.yaml`                          |
| `KEYS` passes over folders inside `_dm/`      | `old/Character-Keys.yaml`                          |
| `KEYS` takes copies only, not the file itself | `character-keys.yaml`, `old/Character-Keys.yaml`   |
| `.gitignore` without the keys line            | all four (listed by `git status`, before any push) |

**scan-fast-way, the two random tests.** `secretSearch.ts` broken one way at a time, old and new form:

| Broken                                                       | Red in (new form) |
| ------------------------------------------------------------ | ----------------- |
| word pre-filter compares runs as written                     | hostile, JSON     |
| the short cut passes over `&`, `%`, backslash or non-ASCII   | hostile, JSON     |
| the short cut passes over `<`                                | hostile, JSON     |
| no JSON-escaped form of a name                               | hostile, JSON     |
| JSON keys not collected, or not decoded                      | JSON              |
| only the first of a JSON array, or no nested object, is read | JSON              |
| JSON values read without tags only, or not searched at all   | JSON              |
| JSON strings joined with nothing between them                | JSON              |

Every break the old form saw, the new form sees. The fewer texts alone missed four of them; the three fixed
texts are for those. Neither form sees: the pre-filter folding lower case only or dropping digits, or the short
cut passing over two spaces (the other two tests of the file were not tried against these).

## Kept, because each holds a past fault

- MapNoticeDock (`index.css`): P-01 overlays piling up and its review, Q-03 phone corners.
- frames-and-pictures, zoom transition: found in P-07's review.
- EntityPanel print rules: R-87, a blank page when printing.
- regionHover: R-79, areas did not light up.
- EditorMenu.guardrail: Q-03, the menu under the map.
- The secrets page's heading: R-87, too wide with large text.

Dropped: two lines in frames-and-pictures, "the label's font is Cinzel and it has letter spacing". They came with
the feature (P-07), no fault, and only repeated `index.css`. No whole test was dropped.

## Seconds, each file alone, two runs (other agents were working, so rough)

| File                   | Before      | After       |
| ---------------------- | ----------- | ----------- |
| editor-page            | 50.2 / 25.5 | 24.5 / 19.7 |
| soundscape-per-map     | 9.1 / 9.2   | 5.9 / 5.5   |
| AtlasViewer.v2         | 21.9 / 21.8 | 26.8 / 20.7 |
| editor-preview         | 79.2 / 47.5 | 38.9 / 36.8 |
| editor-publish-attacks | 92.5 / 93.0 | 80.9 / 73.9 |
| scan-fast-way          | 26.2 / 26.2 | 16.7 / 14.8 |

The waits saved about a second in all; most of the differences in the first four rows are the computer. The real
gains are the last two.

## Provisional calls

- "One push for the four copies" is one sending push for all four, then one refused push each. The refusal
  names no file, so a single refused push would stay red-proof for one copy only.
- "Ten times as many in the gate" is ten times the new everyday number, so the gate tries 2.5 times what every
  run tried before.

## Known limits

- Fixed waits remain in view-zoom-ceiling, world-yaml-conflict-recovers and atlas-save-plugin (not listed here).
  They are 25 to 80 ms each, so changing them saves next to nothing.
- The gate with ten times the random texts has not run as a whole yet. That comes with the bulk run.
- editor-publish-attacks is still slow: the other 21 tests are most of it.

## Left

4. The old editor's tests go with it (R-70). `player-import-graph` stays: point it at the new editor.
