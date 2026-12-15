# R-44 A WebP map loses its EXIF and XMP on upload and in the wizard zip

Status: done (#176, 2026-12-03)
Blocked by: -
Size: S
Branch: `fix-webp-metadata`
Model: Opus (`scripts/`, the save endpoint)

From `docs/TODO.md` section 3 (small fixes without a ticket). Map pictures are lossless WebP since
PR #166. `cleanImageBytes` (`scripts/vite-plugin-atlas-save.ts`) strips metadata for every upload
the editor saves (`/__atlas/save`) and every image the Map Import Wizard zips
(`/__atlas/clean-asset`), but a WebP file saved as a `.webp` map is returned byte for byte
(`if (format === "webp") return buf;`), so its EXIF (GPS included) and XMP chunks reach
`public/atlas/assets/maps/` and the zip. A JPG map loses its metadata segments
(`scripts/atlas/jpegMetadata.ts`) and a PNG map is re-encoded losslessly, which drops it; WebP is
the one gap.

## Acceptance criteria

- A WebP map with EXIF and XMP comes out of both paths (editor save, wizard zip) without either:
  the `EXIF` and `XMP ` RIFF chunks are gone, sharp reads no `exif`/`xmp`, and the VP8X flags
  and RIFF size match what is left.
- No re-encode: the image chunks (`VP8 `/`VP8L`/`ALPH`/`ANIM`/`ANMF`) are copied byte for byte,
  the decoded pixels are identical, and the ICC profile (`ICCP`) is kept.
- A WebP whose EXIF orientation is other than normal is refused, as a JPG map is (the orientation
  can't be kept once the EXIF is gone).
- A malformed RIFF is refused; nothing is saved or zipped.
- Defence in depth as for JPG: if sharp still reads EXIF/XMP/IPTC after the strip, nothing is saved.

## Touches

New `scripts/atlas/webpMetadata.ts` and its test; `cleanImageBytes` in
`scripts/vite-plugin-atlas-save.ts`; the save and wizard-zip tests; `docs/TODO.md`.

## Done (2026-12-03)

- `stripWebpMetadata` (`scripts/atlas/webpMetadata.ts`) walks the RIFF chunks: VP8X (must be
  first, EXIF/XMP flags cleared), ICCP, ANIM, ALPH, VP8, VP8L are copied byte for byte; each ANMF
  frame keeps its 16-byte header and only its ALPH/VP8/VP8L sub-chunks (the spec lets a frame
  carry unknown chunks, and sharp doesn't read them). Everything else goes. A file with nothing to
  drop comes back unchanged.
- `cleanImageBytes` runs it for a WebP saved as a `.webp` map, then refuses if sharp still reads
  EXIF/XMP/IPTC. Rotated: `map-format-refused`; malformed: a 400, nothing written.
- Reviewed (Opus): frame-level chunks, VP8X order, the save-route malformed case and the unpadded
  last chunk were added after it.
