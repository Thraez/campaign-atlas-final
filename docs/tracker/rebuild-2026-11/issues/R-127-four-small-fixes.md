# R-127 Four small fixes: Forget, the open story's pin, the table window, a turned screen

Status: done (2026-12-31, #225), a real phone and a real second screen not tried
Blocked by: none
Size: S
Model: Opus

From `docs/TODO.md`, section 4.

## What is wrong

1. **Secrets page:** after **Forget on this device** the keyboard's focus falls to the page, as the button is gone.
2. **On a wide screen, pressing the pin of the open story** adds a Back step each time that seems to do nothing. R-126 fixed it
   for phones only. With the side panel folded away the press shows nothing at all.
3. **The table window:**
   - It goes dark when its connection breaks off while the text of the version on it has changed (on Hold, or while the next is
     built), and stays so until the next version. The server takes the window that comes back for one that has drawn nothing.
   - A card that was opened without its pin stays when its note gets a hidden pin, until the DM looks elsewhere.
4. **A dragged ocean turned from portrait to landscape and back** stays at the closer zoom. A wide screen can't show it from as far
   out, and the zoom one had was forgotten.

## Done when

1. The focus is in the key field after Forget, with a key or without one.
2. The pin of the story that shows changes nothing at any size. Folded away, the story comes back, without a Back step.
3. A window that comes back keeps the version it drew if that is still up, and is dark until the new one is drawn if not. Any other
   window is as dark as before. The card closes at once for a hidden pin, and stays for one that players get.
4. Turned back, the view is the one that one had, unless something moved the map in between.

## What was built

1. `CharacterSecretsPage.tsx`: the page is drawn without the key, then the field gets the focus.
2. `pressPin` in `AtlasViewer.tsx`: one rule for the sheet and the side panel.
3. `scripts/atlas/table/`: the window says which version it has drawn when it connects again (`host.ts`). The server believes it
   for its own run only. The page drops its picture when the first thing it hears on a new connection is another version.
   `checked` in `state.ts` closes the open card when its note has a hidden pin now (`afterChange`).
4. `OceanZoomLimit.tsx`: the zoom that a new size raised is kept until the map moves. The same for a map on the ocean.

## Decisions

- **The extra dark was not there for safety.** A changed text makes its version dark for a window that would still have to read it. One
  that comes back has read it, and shows what it showed a second before. The files stay refused (410), and a card whose text
  changed closes. A version that was taken down never comes back under its number. A page that is loaded anew is dark, as before.
- **A card opened by a pin that players have** stays when its note gets a hidden pin: that is the rule for opening one too (R-123).
- **Another pin of the same note** is still a Back step: the card can have another name.
