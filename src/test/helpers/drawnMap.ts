/**
 * An invented map picture, drawn here (R-122): a gold frame, a title plate in
 * the top left corner, an island in the middle, a cape that runs up to the
 * right side, and a name in the open sea.
 */
import sharp from "sharp";

export const DRAWN = {
  sea: "#1c3f5c",
  land: "#8a7348",
  frame: "#c9a227",
  plate: "#e8d9b0",
  ink: "#f0e6d0",
} as const;

/** The plate, as a shape for `leaveOut`. */
export const PLATE: [number, number][] = [
  [0, 0],
  [0.3, 0],
  [0.3, 0.2],
  [0, 0.2],
];

export async function drawnMap(
  opts: { width?: number; height?: number; sea?: string; land?: string; cape?: boolean } = {},
): Promise<Buffer> {
  const { width = 1000, height = 750, sea = DRAWN.sea, land = DRAWN.land, cape = true } = opts;
  return sharp(
    Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
      viewBox="0 0 1000 750" preserveAspectRatio="none">
      <rect width="1000" height="750" fill="${sea}"/>
      <ellipse cx="480" cy="420" rx="150" ry="110" fill="${land}"/>
      ${cape ? `<rect x="780" y="430" width="220" height="140" fill="${land}"/>` : ""}
      <rect x="200" y="600" width="60" height="5" fill="${DRAWN.ink}"/>
      <rect x="228" y="585" width="5" height="35" fill="${DRAWN.ink}"/>
      <rect x="40" y="35" width="230" height="95" fill="${DRAWN.plate}"/>
      <rect x="20" y="20" width="960" height="710" fill="none" stroke="${DRAWN.frame}" stroke-width="40"/>
    </svg>`),
  )
    .png()
    .toBuffer();
}
