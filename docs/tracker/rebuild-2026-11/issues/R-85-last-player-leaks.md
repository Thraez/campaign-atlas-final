# R-85 The last leaks to players, and a test that looks everywhere

Status: in-review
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

## Provisional calls

- A sound file that isn't one of those types stops the build. So does an M4A with chapters or a video in it.
- A Markdown comment is found by its empty target (`#` or `<>`) or by the name `//` or `comment`.
- A `publish:` with nothing after it hides the note.
- v1's site still ships its sound files with their tags. It goes away with the switchover (R-67).

## Known limits

- Raw HTML in a note ships in its text as written: `<span hidden>`, `title="…"`, `<template>`, `<script>`.
- A link broken over two lines (`[[Vex` and `|the king]]` on the next) isn't read as a link. It ships as the
  text it is.
- Ids ship as written, a map layer's too, and so does an area's colour: it may be any text.
- The marker test searches the stores, not the built sites. The scans search the sites.
