/**
 * Safety review (R-61): a PNG loses its text, EXIF and trailing bytes without
 * being re-encoded.
 */
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { pngWithText } from "../../src/test/helpers/pngWithText";
import { stripImageMetadata, stripPngMetadata } from "./pngMetadata";

const plain = () =>
  sharp({ create: { width: 9, height: 7, channels: 4, background: "#83a4" } })
    .png()
    .toBuffer();
const rgba = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer();

describe("stripPngMetadata", () => {
  it("drops text and what follows the end, and nothing else", async () => {
    const png = await plain();
    const leaky = Buffer.concat([pngWithText(png, "the duke did it"), Buffer.from("trailer")]);
    const r = stripPngMetadata(leaky);
    expect(r.ok && r.bytes.equals(png)).toBe(true);
  });

  it("drops EXIF and keeps the pixels and colour profile", async () => {
    const leaky = await sharp(await plain())
      .withIccProfile("p3")
      .withExif({ IFD0: { ImageDescription: "the duke did it" } })
      .toBuffer();
    const r = stripPngMetadata(leaky);
    if (!r.ok) throw new Error("refused");
    const meta = await sharp(r.bytes).metadata();
    expect([meta.exif, !!meta.icc]).toEqual([undefined, true]);
    expect((await rgba(r.bytes)).equals(await rgba(leaky))).toBe(true);
  });

  it("refuses a picture stored sideways, and one cut short", async () => {
    const png = await plain();
    const turned = await sharp(png).withMetadata({ orientation: 6 }).png().toBuffer();
    expect(stripPngMetadata(turned)).toMatchObject({ ok: false, code: "rotated" });
    expect(stripPngMetadata(png.subarray(0, -4))).toMatchObject({ ok: false, code: "malformed" });
  });

  it("stripImageMetadata picks the stripper by the bytes", async () => {
    const png = await plain();
    for (const b of [png, await sharp(png).jpeg().toBuffer(), await sharp(png).webp().toBuffer()]) {
      expect(stripImageMetadata(b)?.ok).toBe(true);
    }
    expect(stripImageMetadata(Buffer.from("<svg/>"))).toBeNull();
  });
});
