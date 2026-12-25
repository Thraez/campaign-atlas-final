# R-120 The installed atlas updates itself when it is opened

Status: in progress
Blocked by: none
Size: S
Branch: `owner-decisions`

Isak chose this on 2026-12-25 (R-117, question 8). Today a player who keeps pressing "Later" can stay on an old version.

## What to build

- When the atlas is opened and a new version is ready, or is found in the first moments, it takes it by itself, before the
  player has done anything.
- Once the player has touched, typed or scrolled, it asks as now: "The atlas has changed. Refresh to see it."
- It never reloads twice in a row, never loses the page's address, and does nothing by itself without a connection.
- Not in the editor.

## Done when

Tried with two builds in a real browser: opened with an old version, the new one is there without a click. While reading, it
only asks. Still to try by hand: an iPhone and an Android phone.
