# R-85 The last leaks to players, and a test that looks everywhere

Status: done (merged 2026-12-25)
Size: M
Branch: `phase6-safety-final`

A reviewer put a marker word in every hidden field of an invented atlas and searched what players get.
Every finding was run again first; all were real.

## Fixed

| What reached players                                                                                                                                   | Now                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Warnings about hidden notes: folder and file names, secret ids, quoted settings                                                                        | A player `atlas.json` has no build report at all. The log and the DM build keep it.                                           |
| How many notes are hidden and DM blocks cut; an empty sound list on a map whose sounds are all hidden                                                  | Gone with the report; a map with nothing to hear says nothing about sound.                                                    |
| `[[links]]` to hidden notes in a summary, race, credit, type, date, alias, tag, profile, relationship, teaser, pin label, or a map, area or route name | "…", as in a note's text. Publish lists them, and the search for hidden names covers them.                                    |
| A sound file's title, artist, comment and cover                                                                                                        | Taken out of Ogg (Vorbis, Opus), M4A, MP3, AAC and WAV without touching the sound. A file that can't be read stops the build. |
| An SVG map's comments and hidden layers                                                                                                                | An SVG map stops the build. PNG, JPEG and WebP go on as before.                                                               |
| A DM block in a title, inside the note's id and web address                                                                                            | The id is made from the title without it. A title that is only a DM block stops the build.                                    |
| `[//]: # (…)`, `[comment]: <> (…)`, `<?…?>`, `<!X …>`                                                                                                  | Taken out like `<!-- … -->`.                                                                                                  |
| `publish: no`, `publish: "false"`, `publish:` with nothing after it                                                                                    | Only `true` publishes. Anything else hides the note, and the build says so. Sync carries it over.                             |
| `::: dm`, `:::dm Title`, `> :::dm`, `::::dm`, and a callout inside a DM block                                                                          | Read as DM blocks, with callouts inside counted.                                                                              |
| `%%` in code that pairs with a `%%` outside it                                                                                                         | Stops the build.                                                                                                              |

Also: a map picture of 5 to 25 MB no longer stops a publish. The size warning now starts at 25 MB for maps.

`check-campaign-isolation` fails on a sound file that still has tags.

## Tests

- `src/test/build/hidden-markers.test.ts`: over 600 markers in both campaigns' stores, then about 40 single
  cases. It reads the field list of schema v2 (`KEYS`), so a new field without a place in
  `src/test/helpers/markerWorld.ts` fails.
- `src/test/audio-metadata.test.ts`, and new cases for DM markup, `publish`, ids and Sync.
- A test sound of `content-next/` gave the same sound in Chrome before and after its tags were taken out.

## After the independent review

Five findings, all run again and all real. Each fix has a case that fails without it.

- A Markdown comment named `//` or `comment` over two or more lines lost only its first line. It now goes whole,
  wherever it leads, with `\)` or brackets in it, and up to the blank line when it isn't closed.
- A `:::` ended a `::::dm` block. A closing line now needs at least the colons of the line it closes.
- A `:::dm` block in a file with Windows line endings counted as never closed.
- The test for a comment over two lines only looked for its first line. It now compares the whole text.
- In a summary, teaser, name or label, a callout inside a `:::dm` block ended it. Such a text is now read line by
  line too.

The sound tag stripper, its scan and the marker test were read as well: nothing to change.

## After the last review

Eight findings, all run again and all real. `dmMarkup.ts` no longer takes one syntax out after the other: it
finds every hidden part in the text as written, joins those inside each other, and stops the build when two overlap.
Each fix has a case that fails without it.

- A comment that began in a `:::dm` block and ended after it shipped its rest. It now stops the build, and in a
  short text the publish. So does any other pair that overlaps, and a comment that never closes.
- A Markdown comment goes whole with quotes, apostrophes, deeper brackets, an address with brackets or on the next
  line, or a `%%` or HTML comment in it. `<#>` is an address that leads nowhere too.
- In a short text, `:::dm` followed by another `:::word` stays as written, so the publish scan stops on it.
- `:::` and `dm` with a non-breaking space between them is a DM block.
- `%%` in code indented by four spaces that pairs with one elsewhere stops the build.
- What the publish scan would stop on, such as `<?php` in a code block, now stops the build and the note check first.
- 100 KB of backticks or of marks that never close took seconds. It now takes a few milliseconds.

## Provisional calls

- A Markdown comment ends at a closing mark that is the last thing on its line. One still open at the blank line
  stops the build, where it used to go up to the blank line without a word.
- A `%%` pair over more lines with one end indented by four spaces is sure only when both ends stand equally deep and
  nothing less deep lies between them. A hidden part that begins in a nested list and ends outside it stops the build.
- `<!--`, `<?` or `<!NAME` without its end stops the build inside a hidden part and in code as well.

- After a DM block, a closing line that closes nothing stops the build: the block may have ended too soon. In a short
  text the whole text stays as written, so the publish scan finds the `:::dm` and stops.

- A sound file that isn't one of those types stops the build. So does an M4A with chapters or a video in it.
- A Markdown comment is found by its empty target (`#` or `<>`) or by the name `//` or `comment`.
- A `publish:` with nothing after it hides the note.
- v1's site still ships its sound files with their tags. It goes away with the switchover (R-67).

## Merge with phase6-all (b6297b70, with R-81)

Conflicts in `scripts/build-atlas.ts` (imports) and `src/atlas/content/readNote.ts` (its comment). What each side did stays:

- **From R-85**: no build report for players, "…" for links to hidden things in every short text and on maps, ids
  without DM blocks, `publish` only when it is `true`, the sound and SVG checks.
- **From R-81**: a hidden note answers to both lists of other names, a link to a DM-only vault note stops the
  publish (exit 8), Sync takes such links out, and the log says how many links it couldn't compare. R-81 kept that
  line out of the players' report by hand; there is no such report now.

Three gaps opened between the two, each closed with a case in `vault-names-on-github.test.ts`:

- R-85 takes a link to a DM-only vault note out of a map's names and labels, but only where the list of those
  names is. GitHub would have shipped it. It now stops the publish, as in a note.
- The teaser of a secret: R-85 reads its links, R-81 didn't. Sync now takes such a name out of a teaser, and the
  check on notes Sync never looked through reads teasers too. What is behind the lock stays as written.
- The log's count of links it couldn't compare now has those on maps in it.

`readNote`, `vaultNames`, `explain`, `takeOutNames`, `noteLinks`, the projection and the changed parts of
`build-atlas` were read again after the merge. The merge was not tried in a browser.

## Merge with phase6-all (794d971d, with R-78)

No conflicts, and no file was changed on both sides. Nothing in R-78 reads the build report that players no longer get.
Then 81e9d87f, with R-82. Git joined the two files both sides changed, and both were read again:

- `editor-publish/explain.ts`: R-85's words for a hidden link in a name on a map, and R-82's for a map picture that is
  too big with its fog on.
- `editor-publish.test.ts`: the cases of both.

Then 1bff7853, with R-83 (pins that open maps). Its `opensMap` has its markers now: one pin opens a map nobody gets,
one a map only alpha gets, and no word of either ships where it may not.

Types, lint and this branch's own tests pass on the merged code. The full test run comes when the round is merged.

## Known limits

- `[//]: # words without brackets` hides one line. Obsidian shows such a text, so the DM can see it isn't hidden.
- On GitHub, a map name with a link to a note that doesn't exist only gives the line in the log. A push by hand
  past Publish could ship such a name.

- Raw HTML in a note ships in its text as written: `<span hidden>`, `title="…"`, `<template>`, `<script>`.
- A link broken over two lines (`[[Vex` and `|the king]]` on the next) isn't read as a link. It ships as the
  text it is.
- Ids ship as written, a map layer's too, and so does an area's colour: it may be any text.
- The marker test searches the stores, not the built sites. The scans search the sites.
