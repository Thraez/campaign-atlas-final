/** Where a whole area lies, in numbers: the same move as its middle handle (R-71). */
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import { boundsOf, shift } from "../model/shift";
import { Group, NumberField } from "./fields";

export function AreaPlace({
  map,
  points,
  onMove,
}: {
  map: MapV2;
  points: readonly Point[];
  onMove: (points: Point[]) => boolean;
}) {
  const { x, y } = boundsOf(points);
  const to = (left: number | undefined, top: number | undefined) =>
    left !== undefined && top !== undefined && onMove(shift(points, [left - x, top - y], map));
  return (
    <Group title="Where it lies">
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="From the left" value={x} onCommit={(v) => to(v, y)} />
        <NumberField label="From the top" value={y} onCommit={(v) => to(x, v)} />
      </div>
    </Group>
  );
}
