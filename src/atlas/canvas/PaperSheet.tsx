/**
 * A blank chart sheet for a map without its pictures: a flat tone, a faint grid and a neat
 * line, drawn in SVG and coloured by `src/index.css`. Never a stand-in image. It fills the
 * map's box, in the map's own pixels.
 *
 * PLAYER-SAFE: no imports from the editor or viewer.
 */
import { EASED_CLASS } from "./pictureReveal";

export function PaperSheet({
  w,
  h,
  done,
  motion,
}: {
  w: number;
  h: number;
  /** The pictures are in: it goes. */
  done: boolean;
  motion: boolean;
}) {
  const step = Math.max(w, h) / 12;
  const lines: string[] = [];
  for (let x = step; x < w - step / 4; x += step) lines.push(`M${x} 0V${h}`);
  for (let y = step; y < h - step / 4; y += step) lines.push(`M0 ${y}H${w}`);
  const inset = step / 4;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={`atlas-chart-paper${done ? " is-done" : ""}${motion ? ` ${EASED_CLASS}` : ""}`}
    >
      <rect className="atlas-chart-paper__sheet" width={w} height={h} />
      <path
        className="atlas-chart-paper__grid"
        d={lines.join("")}
        vectorEffect="non-scaling-stroke"
      />
      <rect
        className="atlas-chart-paper__border"
        x={inset}
        y={inset}
        width={w - 2 * inset}
        height={h - 2 * inset}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
