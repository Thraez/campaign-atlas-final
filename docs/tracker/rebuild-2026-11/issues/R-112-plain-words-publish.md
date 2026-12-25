# R-112 The Publish screen in plain words

Status: done (merged 2026-12-25)
Blocked by: none
Size: S
Branch: `plain-words`
Model: Opus

The last step of publishing spoke of commits, pushes and branches. The owner asked on 2026-12-25 for plain, human words.

## What changed

- The button says **Send to GitHub**. After it, the screen lists the buttons to press on GitHub, by GitHub's own names.
- The messages for when sending fails say what happened and what to do. Git is named only where it has to be used.
- The Player keys panel is three short paragraphs instead of one long one, and says to choose **send** for private sites.
- The guides use the same words. They say a publish takes about ten minutes.

## Why a publish takes minutes

Measured on pull request 191: 7.5 minutes. Six of them are GitHub running every test again. Building, scanning and
sending the site takes under one.

Skipping the tests when only `content/` changed would bring it to about two minutes. The build and the safety scans would
still run. Not done: some minutes is fast enough for February (owner, 2026-12-25).

## Afterwards

Every text of the new editor and the player site was read once the same day. Most were plain already. Reworded: what a
player sees when loading saved notes goes wrong, the hint under My notes, Wander with nowhere left to go, an empty
credits page, and secrets on a page without https. The old editor's texts were left, because it goes away.
