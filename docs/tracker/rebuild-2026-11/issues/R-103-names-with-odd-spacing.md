# R-103 A hidden name with odd spacing is found too

Status: in-review
Blocked by: none
Size: S
Branch: `after-switch`
Model: Opus

Found by the independent review of R-84, which came late: R-84 went live with PR 185 while its ticket still said the
review was to come. The review tried 12,000 hostile texts and every letter: no short cut of R-84 loses a finding.
It found this, which is older:

- **Hidden names.** The players' text was read as a reader sees it (two spaces or a non-breaking one as one, no soft
  hyphens, `&amp;` as `&`), the hidden name was not. A DM note titled with two spaces was not found where a player
  note named it with one. The name is now read both ways, in every scan (`namesOf`, `secretSearch.ts`). The slow
  copy the scans are held to had the same gap and was changed by hand.
- **Files that can't be read.** `check-derived-secrets` and `check-no-secrets` skipped them and could say "clean".
  They stop now. A publish already stopped there, by the campaign isolation scan.
- **Encoded links** to a hidden note with a very short id (`#/%65ntity/ira`).

None of the notes in `content/` has such a name (looked through on 2026-12-25), so nothing got out this way.
