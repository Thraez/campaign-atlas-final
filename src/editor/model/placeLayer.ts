/** Where a picture lies on its map, by the buttons of the pictures panel. */
import type { LayerV2 } from "@/atlas/content/schemaV2";

interface Size {
  width: number;
  height: number;
}
export type Box = Pick<LayerV2, "x" | "y" | "width" | "height">;

const middle = (map: Size, { width, height }: Size): Box => ({
  x: (map.width - width) / 2,
  y: (map.height - height) / 2,
  width,
  height,
});

const times = ({ width, height }: Size, k: number): Size => ({
  width: width * k,
  height: height * k,
});

export const centred = (map: Size, b: Box): Box => middle(map, b);
/** As wide as the map, or as high, with its own proportions, in the middle. */
export const fitWidth = (map: Size, b: Box): Box => middle(map, times(b, map.width / b.width));
export const fitHeight = (map: Size, b: Box): Box => middle(map, times(b, map.height / b.height));

/** As it was when it was added: whole, unstretched, no larger than the map, in the middle. */
export const asAdded = (map: Size, image: Size): Box =>
  middle(map, times(image, Math.min(1, map.width / image.width, map.height / image.height)));

/** Larger or smaller around its own centre. */
export const scaled = (b: Box, k: number): Box => ({
  x: b.x + (b.width * (1 - k)) / 2,
  y: b.y + (b.height * (1 - k)) / 2,
  ...times(b, k),
});

/** A picture's own size in pixels, which the map's file doesn't hold. */
export function imageSize(url: string): Promise<Size> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("That picture can't be read."));
    img.src = url;
  });
}
