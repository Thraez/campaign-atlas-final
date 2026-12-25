// @vitest-environment node
/**
 * The new editor's image upload never stores metadata (GPS included), and
 * refuses what it can't clean. PNG, plain JPEG, clashing names and paths are
 * in editor-v2-routes.test.ts; the byte walks themselves in the jpegMetadata
 * and webpMetadata unit tests. Here: what ends up on disk, or that nothing did.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import sharp, { type Sharp } from "sharp";

/** While on, the strips let everything through: only the check after them is left. */
const leaky = vi.hoisted(() => ({ on: false }));
vi.mock("../../../scripts/atlas/jpegMetadata", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/jpegMetadata")>();
  const stripJpegMetadata: typeof real.stripJpegMetadata = (b) =>
    leaky.on ? { ok: true, bytes: Buffer.from(b) } : real.stripJpegMetadata(b);
  return { ...real, stripJpegMetadata };
});
vi.mock("../../../scripts/atlas/webpMetadata", async (original) => {
  const real = await original<typeof import("../../../scripts/atlas/webpMetadata")>();
  const stripWebpMetadata: typeof real.stripWebpMetadata = (b) =>
    leaky.on ? { ok: true, bytes: Buffer.from(b) } : real.stripWebpMetadata(b);
  return { ...real, stripWebpMetadata };
});

import { pngWithText } from "../helpers/pngWithText";
import { createDevRouter } from "../../../scripts/vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { MAP_IMAGE_LIMIT_BYTES, uploadRoute } from "../../../scripts/atlas/editor-routes/image";

const REPO = process.cwd();
let root: string;
let before: string[];

const files = () =>
  fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => path.join(d.parentPath, d.name))
    .sort();

beforeAll(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "editor-upload-")));
  fs.cpSync(path.join(REPO, "content-next"), path.join(root, "content-next"), { recursive: true });
  fs.copyFileSync(
    path.join(REPO, "atlas.next.config.json"),
    path.join(root, "atlas.next.config.json"),
  );
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => {
  before = files();
});
afterEach(() => {
  leaky.on = false;
});

/** Upload through the real route (or `route`): the reply, and the one new file's bytes. */
async function upload(name: string, buf: Buffer, route = uploadRoute) {
  const router = createDevRouter([route], root);
  const server = http.createServer((req, res) => router(req, res, () => res.end()));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const r = await fetch(`${origin}${P.image}?world=skerrow&name=${name}`, {
      method: "POST",
      headers: { Origin: origin },
      body: new Uint8Array(buf),
    });
    return { status: r.status, body: await r.json() };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

async function stored(name: string, buf: Buffer): Promise<Buffer> {
  const { status, body } = await upload(name, buf);
  expect(body).not.toHaveProperty("error");
  expect(status).toBe(200);
  const added = files().filter((f) => !before.includes(f));
  expect(added).toEqual([path.join(root, "content-next", body.path)]);
  return fs.readFileSync(added[0]);
}

async function refused(name: string, buf: Buffer, status: number, why: RegExp) {
  const r = await upload(name, buf);
  expect(r).toMatchObject({ status, body: { error: "ImageRefused" } });
  expect(r.body.detail).toMatch(why);
  expect(files()).toEqual(before);
}

/** Noise, so a second lossy encode would show; a part is clear, with no colour under it. */
const noise = () => {
  const [width, height] = [48, 32];
  const raw = Buffer.from(Array.from({ length: width * height * 4 }, (_, i) => (i * 7919) % 251));
  for (let p = 0; p < raw.length; p += 4) {
    if (p % 16 === 0) raw.fill(0, p, p + 4);
    else raw[p + 3] = 255;
  }
  return sharp(raw, { raw: { width, height, channels: 4 } });
};
const TRACES = /GPS|secret|Exif|EXIF|XMP |xmpmeta/;
const withTraces = (img: Sharp) =>
  img
    .withIccProfile("p3")
    .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "59/1 19/1 0/1" } })
    .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret-xmp/></x:xmpmeta>')
    .toBuffer();
const pixels = (b: Buffer) => sharp(b).ensureAlpha().raw().toBuffer();

describe("an upload is stored without metadata and without loss", () => {
  it.each([true, false])("WebP, lossless: %s", async (lossless) => {
    const buf = await withTraces(noise().webp({ lossless, quality: 60 }));
    expect(buf.toString("latin1")).toMatch(TRACES);
    const out = await stored(`region-${lossless}.webp`, buf);
    expect(out.toString("latin1")).not.toMatch(TRACES);
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 48, height: 32 });
    expect([meta.exif, meta.xmp]).toEqual([undefined, undefined]);
    expect(meta.icc).toBeTruthy();
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    expect((await pixels(out)).equals(await pixels(buf))).toBe(true);
  });

  it("PNG: GPS, XMP and written comments go, the pixels stay", async () => {
    const traced = await withTraces(noise().png());
    const png = pngWithText(traced, "secret-comment");
    expect((await sharp(png).metadata()).exif).toBeDefined();
    expect(png.toString("latin1")).toMatch(/secret-comment/);
    const out = await stored("chart.png", png);
    expect(out.toString("latin1")).not.toMatch(TRACES);
    expect(out.toString("latin1")).not.toMatch(/tEXt|iTXt|zTXt|eXIf/);
    expect((await pixels(out)).equals(await pixels(png))).toBe(true);
  });

  it("JPEG: GPS and XMP go, the image data stays byte for byte", async () => {
    const buf = await withTraces(noise().flatten().jpeg({ quality: 70 }));
    expect(buf.toString("latin1")).toMatch(TRACES);
    const out = await stored("coast.jpg", buf);
    expect(out.toString("latin1")).not.toMatch(TRACES);
    const scan = (b: Buffer) => b.subarray(b.indexOf(Buffer.from([0xff, 0xda])));
    expect(scan(out).equals(scan(buf))).toBe(true);
    expect((await sharp(out).metadata()).icc).toBeTruthy();
  });

  it("a WebP with nothing to remove keeps every byte", async () => {
    const buf = await noise().webp({ quality: 60 }).toBuffer();
    expect((await stored("plain.webp", buf)).equals(buf)).toBe(true);
  });
});

describe("an upload that can't be cleaned is refused, and nothing is written", () => {
  it.each(["jpeg", "webp"] as const)("a turned %s", async (format) => {
    const img = noise().flatten().toFormat(format);
    const buf = await img.withMetadata({ orientation: 6 }).toBuffer();
    await refused("turned", buf, 400, /stored sideways/);
  });

  it("a broken WebP or JPEG", async () => {
    const webp = await noise().webp().toBuffer();
    const late = Buffer.concat([webp, Buffer.from("more")]);
    await refused("late.webp", late, 400, /not a readable WebP/);
    const jpeg = await noise().flatten().jpeg().toBuffer();
    await refused("cut.jpg", jpeg.subarray(0, -2), 400, /not a readable JPEG/);
  });

  it("a GIF, whatever its name says, and an animated WebP", async () => {
    await refused("still.png", await noise().gif().toBuffer(), 400, /PNG, JPEG or WebP, not gif/);
    const frames = sharp(await noise().png().toBuffer());
    const strip = await frames.extend({ bottom: 32, background: "#a33" }).raw().toBuffer();
    const moving = sharp(strip, { raw: { width: 48, height: 64, channels: 4, pageHeight: 32 } });
    await refused("moving.webp", await moving.webp().toBuffer(), 400, /animated/);
  });

  it.each(["jpeg", "webp"] as const)("a %s whose metadata survived the strip", async (format) => {
    const buf = await withTraces(noise().flatten().toFormat(format));
    leaky.on = true;
    await refused("leaky", buf, 500, /metadata survived/);
  });

  it("a file over the size limit", async () => {
    expect(uploadRoute.body).toEqual({ kind: "binary", maxBytes: MAP_IMAGE_LIMIT_BYTES });
    expect(MAP_IMAGE_LIMIT_BYTES).toBeLessThanOrEqual(256 * 1024 * 1024);
    // The same route with a limit this picture is just over.
    const buf = await noise().webp({ lossless: true }).toBuffer();
    const small = { ...uploadRoute, body: { kind: "binary", maxBytes: buf.length - 1 } } as const;
    expect(await upload("big.webp", buf, small)).toMatchObject({
      status: 413,
      body: { error: "PayloadTooLarge" },
    });
    expect(files()).toEqual(before);
  });
});
