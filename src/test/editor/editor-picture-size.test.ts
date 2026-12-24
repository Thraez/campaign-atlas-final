// @vitest-environment node
/** The size a picture's first bytes say, against what sharp reads (R-82). */
import sharp from "sharp";
import { expect, it } from "vitest";
import { pixelsOf } from "@/editor/model/bigPicture";

const picture = () =>
  sharp({ create: { width: 301, height: 77, channels: 4, background: { r: 9, g: 80, b: 7, alpha: 0.5 } } }); // prettier-ignore

it.each([
  ["png", () => picture().png()],
  ["jpeg", () => picture().jpeg()],
  ["progressive jpeg with EXIF", () => picture().withExif({ IFD0: { Copyright: "x".repeat(5000) } }).jpeg({ progressive: true })], // prettier-ignore
  ["lossy webp", () => picture().removeAlpha().webp()],
  ["lossless webp", () => picture().webp({ lossless: true })],
  ["webp with alpha", () => picture().webp()],
])("%s", async (_, make) => {
  const bytes = await make().toBuffer();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(pixelsOf(view)).toEqual({ width: 301, height: 77 });
});
