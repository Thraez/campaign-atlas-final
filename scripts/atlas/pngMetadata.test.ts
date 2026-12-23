// @vitest-environment node
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { stripPngMetadata } from "./pngMetadata";

const base = () =>
  sharp({
    create: { width: 5, height: 3, channels: 4, background: { r: 9, g: 80, b: 7, alpha: 0.5 } },
  });

/** `png` with a chunk (bad CRC, which the walk doesn't read) before IEND. */
function withChunk(png: Buffer, type: string, data: string): Buffer {
  const c = Buffer.alloc(12 + data.length);
  c.writeUInt32BE(data.length, 0);
  c.write(type, 4, "latin1");
  c.write(data, 8, "latin1");
  return Buffer.concat([png.subarray(0, -12), c, png.subarray(-12)]);
}

describe("stripPngMetadata", () => {
  it("removes EXIF, text and trailing bytes, and keeps the pixels", async () => {
    const plain = await base().png().toBuffer();
    const exif = await base()
      .withExif({ IFD0: { ImageDescription: "at home" } })
      .png()
      .toBuffer();
    const dirty = Buffer.concat([withChunk(exif, "tEXt", "Author\0Someone"), Buffer.from("tail")]);
    const r = stripPngMetadata(dirty);
    if (!r.ok) throw new Error("expected ok");
    expect(r.bytes.includes("at home")).toBe(false);
    expect(r.bytes.includes("Someone")).toBe(false);
    expect(r.bytes.includes("tail")).toBe(false);
    expect((await sharp(r.bytes).metadata()).exif).toBeUndefined();
    expect(await sharp(r.bytes).raw().toBuffer()).toEqual(await sharp(plain).raw().toBuffer());
  });

  it("gives a file with nothing to drop back as it is", async () => {
    const plain = await base().png().toBuffer();
    expect(stripPngMetadata(plain)).toEqual({ ok: true, bytes: plain });
  });

  it("refuses a rotated picture, a cut-off one and something else", async () => {
    const turned = await base().withMetadata({ orientation: 3 }).png().toBuffer();
    expect(stripPngMetadata(turned)).toMatchObject({ ok: false, code: "rotated" });
    const plain = await base().png().toBuffer();
    expect(stripPngMetadata(plain.subarray(0, -6))).toMatchObject({ ok: false, code: "malformed" });
    expect(stripPngMetadata(Buffer.from("GIF89a..."))).toMatchObject({ ok: false });
  });
});
