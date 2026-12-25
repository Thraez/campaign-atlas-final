// Strip a PNG's metadata without decoding it, and `stripImageMetadata`: the
// same for whichever of PNG, JPEG or WebP a file is (safety review, R-61).
//
// A player store copies its pictures byte for byte, and a PNG can carry text
// nobody sees on screen: tEXt/zTXt/iTXt (a title, a prompt, a comment), EXIF,
// a timestamp, or bytes after its end. This walks the chunks and copies the
// ones a decoder uses to show the pixels, unchanged; every other chunk could
// carry anything, so it is dropped.
//
// As for JPEG and WebP, a PNG whose EXIF says to rotate or flip it is refused
// rather than turned sideways by the strip.

import { exifOrientation, stripJpegMetadata } from "./jpegMetadata";
import { stripWebpMetadata } from "./webpMetadata";

export type StripImageResult =
  { ok: true; bytes: Buffer } | { ok: false; code: "malformed" | "rotated"; reason: string };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Image data, colour, transparency, pixel size and animation. */
const KEPT = new Set(
  (
    "IHDR PLTE IDAT IEND tRNS cHRM gAMA iCCP sBIT sRGB cICP mDCV cLLI bKGD hIST pHYs " +
    "acTL fcTL fdAT"
  ).split(" "),
);

const isPng = (b: Buffer) => b.subarray(0, 8).equals(SIGNATURE);

/**
 * The same PNG with its metadata chunks and anything after its end removed.
 * Never decodes. A file with nothing to drop comes back byte for byte.
 */
export function stripPngMetadata(buf: Uint8Array): StripImageResult {
  const malformed = (why: string): StripImageResult => ({
    ok: false,
    code: "malformed",
    reason: `not a readable PNG: ${why}`,
  });
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (!isPng(b)) return malformed("no PNG signature");
  const out: Buffer[] = [b.subarray(0, 8)];
  let hasImage = false;
  let i = 8;
  for (;;) {
    if (i + 12 > b.length) return malformed("it ends before its end chunk");
    const end = i + 12 + b.readUInt32BE(i);
    const type = b.toString("latin1", i + 4, i + 8);
    if (end > b.length) return malformed(`chunk "${type}" runs past the end`);
    if (i === 8 && type !== "IHDR") return malformed("IHDR isn't the first chunk");
    if (type === "eXIf") {
      const exif = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), b.subarray(i + 8, end - 4)]);
      const orientation = exifOrientation(exif);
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
    if (KEPT.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") break; // anything after it is not this image
  }
  if (!hasImage) return malformed("no image data");
  return { ok: true, bytes: Buffer.concat(out) };
}

/** The metadata-free copy of a PNG, JPEG or WebP; null for any other file. */
export function stripImageMetadata(bytes: Buffer): StripImageResult | null {
  if (isPng(bytes)) return stripPngMetadata(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return stripJpegMetadata(bytes);
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return stripWebpMetadata(bytes);
  }
  return null;
}
