# R-109: the fog check knows which map a baked picture belongs to

Status: done (merged 2026-12-25)

`planMapImages` refuses a store file that looks like a fogged map's original. Two faults in it:

1. **A cleared map could block a publish.** With its fog cleared everywhere, a map's baked picture can be the
   original byte for byte. The check then refused the map's own picture.
2. **A leak.** The comparison by pixels skipped every picture that fog was baked into, whichever map it came from.
   When two maps in a campaign share a picture, one cleared and one still fogged, the cleared map's copy showed
   what the other hides, and nothing stopped the build.

## Done

- Each baked picture is remembered with the layer it was baked for. Only that layer's original may look the same.
  Any other fogged map with the same picture still stops the build.
- Tests in `src/test/build/campaign-fog.test.ts`: the cleared map ships; the shared picture is refused, with the
  same bytes and with other bytes. All three failed before the change.

A partly cleared copy of a shared picture is still not caught, as with crops and resizes
(`docs/VISIBILITY_AND_PLAYER_SAFETY.md`, "One store per campaign").
