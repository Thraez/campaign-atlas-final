/**
 * R-44: a WebP map loses its EXIF and XMP chunks without being re-encoded.
 */
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { stripWebpMetadata } from "./webpMetadata";

type Chunk = { id: string; data: Buffer };

/** The chunks of a RIFF WebP, checking the RIFF size on the way. */
function chunksOf(webp: Buffer): Chunk[] {
  expect(webp.toString("latin1", 0, 4)).toBe("RIFF");
  expect(webp.toString("latin1", 8, 12)).toBe("WEBP");
  expect(webp.readUInt32LE(4)).toBe(webp.length - 8);
  const out: Chunk[] = [];
  let i = 12;
  while (i < webp.length) {
    const size = webp.readUInt32LE(i + 4);
    out.push({ id: webp.toString("latin1", i, i + 4), data: webp.subarray(i + 8, i + 8 + size) });
    i += 8 + size + (size & 1);
  }
  expect(i).toBe(webp.length);
  return out;
}

function chunk(id: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.write(id, 0, "latin1");
  head.writeUInt32LE(data.length, 4);
  const pad = data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0);
  return Buffer.concat([head, data, pad]);
}

function riff(...chunks: Buffer[]): Buffer {
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), ...chunks]);
  const head = Buffer.alloc(8);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

const noisy = (w: number, h: number, channels: 3 | 4) => {
  const raw = Buffer.alloc(w * h * channels);
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251;
  if (channels === 4) for (let i = 3; i < raw.length; i += 4) raw[i] = 255;
  return sharp(raw, { raw: { width: w, height: h, channels } });
};

const XMP = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret-xmp/></x:xmpmeta>';
const XMPB = Buffer.from(XMP);

/** `buf` with the little-endian u32 at `at` set to `value`. */
function withSizeAt(buf: Buffer, at: number, value: number): Buffer {
  const out = Buffer.from(buf);
  out.writeUInt32LE(value, at);
  return out;
}

async function leakyWebp(): Promise<Buffer> {
  return noisy(24, 16, 4)
    .webp({ lossless: true })
    .withIccProfile("p3")
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 19/1 0/1" } })
    .withXmp(XMP)
    .toBuffer();
}

const rgba = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer();

describe("stripWebpMetadata", () => {
  it("drops EXIF and XMP, keeps ICC and the image chunk byte for byte", async () => {
    const input = await leakyWebp();
    const ids = chunksOf(input).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["VP8X", "ICCP", "EXIF", "XMP "]));
    const before = await sharp(input).metadata();
    expect(before.exif).toBeTruthy();
    expect(before.xmp).toBeTruthy();

    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    const out = chunksOf(r.bytes);
    expect(out.map((c) => c.id)).toEqual(ids.filter((id) => id !== "EXIF" && id !== "XMP "));
    const vp8x = out.find((c) => c.id === "VP8X")!.data;
    expect(vp8x[0] & 0x08).toBe(0); // EXIF flag
    expect(vp8x[0] & 0x04).toBe(0); // XMP flag
    expect(vp8x[0] & 0x20).toBe(0x20); // ICC flag kept
    const image = (cs: Chunk[]) => cs.find((c) => c.id === "VP8L")!.data;
    expect(image(out).equals(image(chunksOf(input)))).toBe(true);

    const meta = await sharp(r.bytes).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.icc).toBeTruthy();
    expect((await rgba(r.bytes)).equals(await rgba(input))).toBe(true);
    expect(r.bytes.toString("latin1")).not.toMatch(/GPS|secret/);
  });

  it("keeps an animated WebP's frames", async () => {
    const frames = Buffer.concat([
      await noisy(8, 8, 4).raw().toBuffer(),
      await noisy(8, 8, 4).negate({ alpha: false }).raw().toBuffer(),
    ]);
    const input = await sharp(frames, { raw: { width: 8, height: 16, channels: 4, pageHeight: 8 } })
      .webp({ lossless: true, loop: 0, delay: [100, 100] })
      .withExif({ IFD0: { Copyright: "secret-exif" } })
      .toBuffer();
    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    const out = chunksOf(r.bytes);
    expect(out.map((c) => c.id)).not.toContain("EXIF");
    expect(out.filter((c) => c.id === "ANMF")).toHaveLength(2);
    expect((await sharp(r.bytes).metadata()).pages).toBe(2);
    expect(r.bytes.toString("latin1")).not.toMatch(/secret/);
  });

  it("returns a simple (no VP8X) WebP unchanged", async () => {
    const input = await noisy(8, 8, 3).webp({ lossless: true }).toBuffer();
    expect(chunksOf(input).map((c) => c.id)).toEqual(["VP8L"]);
    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    expect(r.bytes.equals(input)).toBe(true);
  });

  it("drops chunks it doesn't know (they could carry anything)", async () => {
    const plain = chunksOf(await leakyWebp());
    const kept = plain.filter((c) => c.id !== "EXIF" && c.id !== "XMP ");
    const input = riff(
      ...kept.map((c) => chunk(c.id, c.data)),
      chunk("ZZZZ", Buffer.from("secret")),
    );
    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    expect(chunksOf(r.bytes).map((c) => c.id)).toEqual(kept.map((c) => c.id));
  });

  it("refuses a WebP whose EXIF orientation would be lost", async () => {
    const input = await noisy(8, 4, 3)
      .webp({ lossless: true })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect(chunksOf(input).map((c) => c.id)).toContain("EXIF");
    const r = stripWebpMetadata(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("rotated");
    expect(r.reason).toMatch(/orientation \(6\)/);
  });

  it.each([
    ["not RIFF", Buffer.from("not a webp at all, honest")],
    ["a chunk past the end", withSizeAt(riff(chunk("VP8L", Buffer.alloc(4))), 16, 99)],
    ["a cut-off chunk header", riff(chunk("VP8L", Buffer.alloc(4)), Buffer.from("VP8"))],
    [
      "a VP8X that isn't first",
      riff(chunk("VP8L", Buffer.alloc(4)), chunk("VP8X", Buffer.alloc(10)), chunk("XMP ", XMPB)),
    ],
    ["a frame with no image", riff(chunk("ANMF", Buffer.alloc(16)))],
    ["a frame shorter than its header", riff(chunk("ANMF", Buffer.alloc(8)))],
    [
      "a RIFF size that disagrees with the file",
      Buffer.concat([riff(chunk("VP8L", Buffer.alloc(4))), Buffer.alloc(4)]),
    ],
    ["no image chunk", riff(chunk("EXIF", Buffer.from("II*\0")))],
  ])("refuses a malformed file: %s", (_why, input) => {
    const r = stripWebpMetadata(input);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.code).toBe("malformed");
  });

  it("drops EXIF and unknown chunks hidden inside an animation frame", async () => {
    const frames = Buffer.concat([
      await noisy(8, 8, 4).raw().toBuffer(),
      await noisy(8, 8, 4).negate({ alpha: false }).raw().toBuffer(),
    ]);
    const anim = await sharp(frames, { raw: { width: 8, height: 16, channels: 4, pageHeight: 8 } })
      .webp({ lossless: true, loop: 0, delay: [100, 100] })
      .toBuffer();
    const top = chunksOf(anim);
    const leaky = top.map((c) =>
      c.id === "ANMF"
        ? chunk(
            "ANMF",
            Buffer.concat([
              c.data,
              chunk("EXIF", Buffer.from("II*\0secret-gps")),
              chunk("ZZZZ", Buffer.from("secret-odd")),
            ]),
          )
        : chunk(c.id, c.data),
    );
    const input = riff(...leaky);
    expect(input.toString("latin1")).toMatch(/secret-gps/);

    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    expect(r.bytes.toString("latin1")).not.toMatch(/secret/);
    // Each frame comes back exactly as the encoder wrote it.
    expect(r.bytes.equals(anim)).toBe(true);
  });

  it("reads a file whose last odd-sized chunk has no pad byte", async () => {
    const plain = chunksOf(await leakyWebp()).filter((c) => c.id !== "EXIF" && c.id !== "XMP ");
    const unpadded = Buffer.concat([
      riff(...plain.map((c) => chunk(c.id, c.data)), chunk("XMP ", Buffer.from("secret!"))),
    ]).subarray(0, -1);
    const input = withSizeAt(unpadded, 4, unpadded.length - 8);
    const r = stripWebpMetadata(input);
    if (!r.ok) throw new Error(r.reason);
    expect(chunksOf(r.bytes).map((c) => c.id)).toEqual(plain.map((c) => c.id));
    expect(r.bytes.toString("latin1")).not.toMatch(/secret/);
  });

  it("leaves its input untouched", async () => {
    const input = await leakyWebp();
    const copy = Buffer.from(input);
    const r = stripWebpMetadata(input);
    expect(r.ok).toBe(true);
    expect(input.equals(copy)).toBe(true);
  });
});
