# R-62 Campaigns, hidden areas and fog in the new editor (E13, E6, E7)

Status: done (merged 2026-12-25)
Blocked by: R-54 (stacked on its branch)
Size: L
Branch: `phase6-campaigns`
Model: Opus

First ticket of phase 6 (`ux-flows.md` flows d and e, screen E13), on `content-next/` at
`/atlas/edit-next`.

## Where things are

- `src/editor/model/commands.ts`: `addCampaign`, `updateCampaign`, `deleteCampaign`; `addRegion`,
  `updateRegion`, `deleteRegion`; `paintFog`, `setFogEdge`.
- `src/editor/model/fog.ts`: painting. A conceal always wins over a reveal in the file, so a stroke is
  added to or cut from the lit area as a whole, and the result is written back as reveals (outlines)
  and conceals (holes). Uses `clipper-lib` (Boost licence, editor only).
- `src/editor/model/areas.ts`: what an area hides, by the resolver's own geometry.
- `panels/CampaignsPanel.tsx`, `AreaPanels.tsx`, `FogPanel.tsx`; `canvas/Area.tsx`, `FogLayer.tsx`.

## Provisional calls (for Isak's look)

1. A campaign has no picture and no one-line text yet. Nothing players see would show them: a hosted
   site is one campaign's, and only the local test picker lists several.
2. "Everything hidden" first writes out each "player" that meant every campaign for the campaigns
   there were, so a new one really starts with nothing.
3. A campaign can be deleted (with a question first, and undo). The last one can't.
4. Hide area also draws an area players see: untick the campaigns that may see it.
5. Fog has a round brush and a shape tool. One click with the brush is the circle of the plan, and
   on a pin it is "reveal around a pin".
6. Fog is only painted on a map set to "Found, with fog"; a button there turns it on.
7. Deleting an area a sound followed keeps the sound, for the DM only.
8. Deleting an area that hid something says what each campaign now sees, with Undo, and doesn't ask
   first.
9. New areas and routes get neutral ids (`area-1`, `route-1`) and start without a name, because the
   build refuses a hidden name that turns up in what players see.

## Checked

Automated: `editor-campaigns-areas-fog.test.ts` (against the build's resolver) and
`editor-fog.test.ts` (against the build's `isLit`, 60 random strokes).

By hand in the browser (2026-12-23, Windows): draw a hidden area, add, move and remove corners; paint
fog with strokes and single clicks for one campaign; add a campaign, delete it with the question,
undo that.
