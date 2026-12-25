# R-113 The player site on an iPhone

Status: done (merged 2026-12-25)
Blocked by: none
Size: S
Branch: `safari-check`
Model: Opus

The player site had only been tried in Edge. On 2026-12-25 it was walked through in Safari's engine (as an iPhone and as
a Mac) and in Firefox, with the test world: start, Wander, a story, search, Browse, Timeline, Credits, Secrets. All of
it worked. An iPhone's screen edges can't be tried there, so Edge pretended to have them.

## Found and fixed

- **Under the clock.** With the atlas on the home screen, the menu, search and close buttons were behind the clock and
  the camera. With the phone on its side, nearly every button was behind the notch. Each page now keeps clear of them
  (`.atlas-page` in `src/index.css`), and so do the menu and a story opened to its full height.
- **The bottom row behind Safari's bar.** Pages were as high as the screen without that bar. They now follow what can
  be seen.
- **My notes zoomed the page.** An iPhone zooms in on a box with small letters. That box, and the one
  for a secret's password, have normal letters on a phone.
- **No sound after a phone call.** Safari calls that state "interrupted", and the sound was only started again after
  "suspended". It now starts again when the page comes back, or at the next tap.
- A touch screen no longer shows "Ctrl K".

Safari's engine on Windows drops a site's saved files at every reload, also for an empty test page. So the saved atlas
could only be tried without a network in Firefox and Edge, where it opens.

## Still to try on a real iPhone

Sound (also after a phone call), pinching, adding to the home screen, opening the saved atlas with no network, the
sign-in, and typing with the keyboard open. H-02 has them.
