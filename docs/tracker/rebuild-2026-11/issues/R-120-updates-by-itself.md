# R-120 The installed atlas updates itself when it is opened

Status: done, phones not tried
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

## How it was built

`src/autoUpdate.ts` decides, `src/pwa.ts` does it. A new version is taken by itself only when all of this holds: no
touch, key or wheel yet, less than 10 seconds since the page opened, a connection, no other tab of the atlas open,
and the page isn't itself the result of such a reload. Otherwise it asks as before. When another tab takes the new
version, a page that is being read stays and asks. That holds on every page: the map shows the notice among its own
(`UpdateNotice`), the others at the bottom (`PageUpdateNotice` in `src/App.tsx`). If it then opens a part it had not loaded, it reloads.

## Provisional calls

- "Later" counts for the page it was pressed on. Going from the map to Browse, or back, asks again.

- "The first moments" is 10 seconds. A download that takes longer only asks, also on an untouched page.
- With two tabs open nothing happens by itself, so that neither reader loses their place.
- A phone that brings the app back from the background has not opened it again, so nothing changes until it asks or
  the app is closed.

## Checked

`src/test/autoUpdate.test.ts` and `src/test/atlas/pageUpdateNotice.test.tsx`. With two builds in headless Chrome, a
tab on Browse asked, and stayed when a tab on the map took the new version. Two builds of an invented campaign in headless Chrome, both as a public site and as
one behind a sign-in: opened with the old version, the new one was there with one reload and no
click; a page that had been clicked only asked; a second tab asked, and its **Refresh** left the first tab's page in
place; the address stayed. Opened without a connection it did not reload. After that offline try Chrome was slow to
hand over to the new worker (about 40 seconds), and the page then asked instead of reloading.

Still to try by hand: an iPhone and an Android phone.
