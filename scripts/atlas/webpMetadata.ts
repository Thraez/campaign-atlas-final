// Strip a WebP's metadata without decoding it (ticket R-44).
//
// Maps are lossless WebP (maps:optimize) and are never re-encoded on save, so
// their EXIF (GPS included) and XMP rode along byte for byte. This walks the
// RIFF container instead and copies every chunk the decoder needs unchanged.
//
// Kept: VP8X (the extended header, its EXIF and XMP flags cleared; it must be
// the first chunk), ICCP (colour), ANIM (animation header), ALPH (alpha), VP8
// and VP8L (the image data), and ANMF frames, whose own sub-chunks are walked
// the same way (only ALPH, VP8 and VP8L stay: the spec lets a frame carry
// unknown chunks after its image, and sharp doesn't read them).
// Dropped: EXIF, XMP and any chunk not in that list: an unknown chunk could
// carry anything, and decoders skip it anyway.
//
// EXIF orientation: as for a JPG map (jpegMetadata.ts), a WebP whose EXIF
// says to rotate or flip it is refused rather than turned sideways by the
// strip; the DM rotates it in an image editor first.

import { exifOrientation } from "./jpegMetadata";

export type StripWebpResult =
  { ok: true; bytes: Buffer } | { ok: false; code: "malformed" | "rotated"; reason: string };

const TOP_LEVEL_KEPT = new Set(["VP8X", "ICCP", "ANIM", "ANMF", "ALPH", "VP8 ", "VP8L"]);
const FRAME_KEPT = new Set(["ALPH", "VP8 ", "VP8L"]);
const IMAGE = new Set(["VP8 ", "VP8L", "ANMF"]);
/** An ANMF payload starts with offsets, size, duration and flags: 16 bytes. */
const ANMF_HEADER = 16;
const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

type Refusal = Extract<StripWebpResult, { ok: false }>;
type Walked = { ok: true; chunks: Buffer[]; dropped: boolean; ids: string[] } | Refusal;

const malformed = (why: string): Refusal => ({
  ok: false,
  code: "malformed",
  reason: `not a readable WebP: ${why}`,
});

/** `payload` of an EXIF chunk, with the JPEG-style `Exif\0\0` header some writers add. */
function orientationOf(payload: Buffer): number | null {
  const prefixed = payload.toString("latin1", 0, 6) === "Exif\0\0";
  return exifOrientation(prefixed ? payload : Buffer.concat([Buffer.from("Exif\0\0"), payload]));
}

/** One chunk: fourcc, little-endian size, payload, a pad byte when the size is odd. */
function chunk(id: string, payload: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(id, 0, "latin1");
  head.writeUInt32LE(payload.length, 4);
  return Buffer.concat([head, payload, Buffer.alloc(payload.length & 1)]);
}

/**
 * The chunks in `b` from `start`, each whole and padded, minus any not in
 * `kept` (an ANMF's sub-chunks filtered too). `dropped` says whether anything
 * went.
 */
function walk(b: Buffer, start: number, kept: ReadonlySet<string>): Walked {
  const chunks: Buffer[] = [];
  const ids: string[] = [];
  let dropped = false;
  let i = start;
  while (i < b.length) {
    if (i + 8 > b.length) return malformed(`it ends inside a chunk header at offset ${i}`);
    const id = b.toString("latin1", i, i + 4);
    const size = b.readUInt32LE(i + 4);
    const dataEnd = i + 8 + size;
    // The last chunk's pad byte is sometimes left out; anything else is cut short.
    if (dataEnd > b.length) return malformed(`chunk "${id}" runs past the end`);
    const payload = b.subarray(i + 8, dataEnd);
    if (id === "EXIF") {
      const orientation = orientationOf(payload);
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
    if (!kept.has(id)) {
      dropped = true;
    } else if (id === "ANMF") {
      if (size < ANMF_HEADER) return malformed(`an animation frame is too short`);
      const frame = walk(payload, ANMF_HEADER, FRAME_KEPT);
      if (!frame.ok) return frame;
      if (!frame.ids.some((f) => IMAGE.has(f))) return malformed("an animation frame has no image");
      if (frame.dropped) dropped = true;
      chunks.push(chunk(id, Buffer.concat([payload.subarray(0, ANMF_HEADER), ...frame.chunks])));
      ids.push(id);
    } else {
      chunks.push(chunk(id, payload));
      ids.push(id);
    }
    i = dataEnd + (size & 1);
  }
  return { ok: true, chunks, dropped, ids };
}

/**
 * The same WebP with its metadata chunks removed, the VP8X flags and RIFF size
 * fixed to match, and every image chunk copied unchanged. Never decodes. A
 * file with nothing to drop comes back byte for byte.
 */
export function stripWebpMetadata(buf: Uint8Array): StripWebpResult {
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (
    b.length < 12 ||
    b.toString("latin1", 0, 4) !== "RIFF" ||
    b.toString("latin1", 8, 12) !== "WEBP"
  )
    return malformed("no RIFF WEBP header");
  if (b.readUInt32LE(4) !== b.length - 8) return malformed("its RIFF size disagrees with the file");

  const walked = walk(b, 12, TOP_LEVEL_KEPT);
  if (!walked.ok) return walked;
  if (!walked.ids.some((id) => IMAGE.has(id))) return malformed("no image data");
  if (walked.ids.indexOf("VP8X") > 0) return malformed("its VP8X header isn't the first chunk");
  if (!walked.dropped) return { ok: true, bytes: b };

  const body = Buffer.concat(walked.chunks); // a copy: the flag edit below leaves `buf` alone
  if (walked.ids[0] === "VP8X" && body.length >= 9) body[8] &= ~(VP8X_EXIF | VP8X_XMP) & 0xff;
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return { ok: true, bytes: Buffer.concat([head, body]) };
}
