# R-101 What only fails on GitHub's Linux

Status: done (merged 2026-12-25)
Blocked by: nothing. It blocks the publish of `main`: the tests there fail since PR 185
Size: S
Branch: `fix-linux-tests`
Model: Opus

All tests passed on Windows. On GitHub four failed on every try, and one by chance:

- **A world's folder in other letters.** The save route let `Quessaly` be made beside `quessaly`, because only
  Windows and macOS see one folder there. Such an atlas can't be opened on them. The route now looks at the names.
- **The players' keys.** `.gitignore` missed `Character-Keys.yaml` on Linux. The Publish check refused it already.
- **Earlier versions.** At the edge of the 60 days a calendar day could be split between "one a day" and "one a
  month", so which version stayed depended on how often it ran. A day now goes over whole.
- **A test's repository** had no name for its commits.
- **By chance:** a test of the old editor pressed Ctrl+S a moment before the editor listened for it.

There is no Linux on the PC. Checked with `TZ=UTC`, no global git settings, `core.ignorecase=false`, and without
Windows' own answer in the save route.
