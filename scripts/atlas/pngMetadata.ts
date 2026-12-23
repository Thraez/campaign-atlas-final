// Strip a PNG's metadata without decoding it (R-67), as `jpegMetadata.ts` and
// `webpMetadata.ts` do for their formats: the switchover copies every map and
// note picture, and a picture's pixels must come out byte for byte.
//
// Kept: the chunks a decoder needs, and those that change how the pixels look
// (colour, transparency, density, animation). Dropped: everything else (text,
// EXIF, the time it was saved, private chunks) and anything after IEND.
import { exifOrientation } from "./jpegMetadata";

export type StripPngResult =
  { ok: true; bytes: Buffer } | { ok: false; code: "malformed" | "rotated"; reason: string };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const KEPT = new Set(
  (
    "IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD hIST pHYs " +
    "acTL fcTL fdAT"
  ).split(" "),
);

const malformed = (why: string): StripPngResult => ({
  ok: false,
  code: "malformed",
  reason: `not a well-formed PNG: ${why}`,
});

/** The same PNG without its metadata chunks. A file with nothing to drop comes back as it is. */
export function stripPngMetadata(buf: Uint8Array): StripPngResult {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (!b.subarray(0, 8).equals(SIGNATURE)) return malformed("no PNG signature");
  const kept: Buffer[] = [SIGNATURE];
  let dropped = false;
  let hasImage = false;
  let i = 8;
  for (;;) {
    if (i + 12 > b.length) return malformed("it ends before IEND");
    const size = b.readUInt32BE(i);
    const type = b.toString("latin1", i + 4, i + 8);
    const end = i + 12 + size;
    if (end > b.length) return malformed(`chunk "${type}" runs past the end`);
    if (i === 8 && type !== "IHDR") return malformed("IHDR isn't the first chunk");
    if (type === "eXIf") {
      const payload = Buffer.concat([
        Buffer.from("Exif\0\0", "latin1"),
        b.subarray(i + 8, end - 4),
      ]);
      const orientation = exifOrientation(payload);
      if (orientation !== null && orientation !== 1) {
        return {
          ok: false,
          code: "rotated",
          reason:
            `its EXIF orientation (${orientation}) says to rotate or flip it, and that ` +
            `can't be kept once the metadata is removed`,
        };
      }
    }
    if (type === "IDAT") hasImage = true;
    if (KEPT.has(type)) kept.push(b.subarray(i, end));
    else dropped = true;
    i = end;
    if (type === "IEND") break;
  }
  if (!hasImage) return malformed("no image data");
  return { ok: true, bytes: dropped || i < b.length ? Buffer.concat(kept) : b };
}
