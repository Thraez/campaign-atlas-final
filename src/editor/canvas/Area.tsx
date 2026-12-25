/**
 * One area on the map in view. Picked, it shows its corners: drag one to move
 * it, drag a small one between two to add a corner, right-click one to take
 * it away. The handle in the middle moves the whole area.
 */
import { useMemo, useState } from "react";
import { Marker, Polygon, Tooltip } from "react-leaflet";
import type L from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { RegionV2 } from "@/atlas/content/schemaV2";
import { DEFAULT_REGION_FILL_OPACITY } from "@/atlas/map/featureStyle";
import { boundsOf, shift } from "../model/shift";
import { MIDPOINT_ICON, MOVE_ICON, POINT_ICON } from "./handleIcon";
import { stackBySize } from "@/atlas/map/stackBySize";

export const AREA_COLOR = "#9fb6c9";
/** The fill of a hidden area; the pattern is drawn by `AreaHatch`. */
const HATCH_ID = "editor-area-hatch";

export function AreaHatch() {
  return (
    <svg aria-hidden className="absolute h-0 w-0">
      <pattern id={HATCH_ID} width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M-2 10L10 -2M-2 2L2 -2M6 10L10 6" stroke="#0b1620" strokeWidth="2.5" />
      </pattern>
    </svg>
  );
}

export function Area({
  size,
  region,
  hidden,
  partly = false,
  picked,
  still,
  onSelect,
  onReshape,
}: {
  /** The map's, in pixels. */
  size: { width: number; height: number };
  region: RegionV2;
  /** Hidden from the players looked at: striped. */
  hidden: boolean;
  /** Hidden from some campaigns, not from all: a dashed edge only. */
  partly?: boolean;
  picked: boolean;
  still: boolean;
  onSelect: () => void;
  onReshape: (points: Point[]) => boolean;
}) {
  const { height } = size;
  // The shape while a corner is dragged.
  const [draft, setDraft] = useState<Point[] | null>(null);
  const points = draft ?? region.points;
  const at = (p: Point) => toLatLng(height, p);
  // The same objects from render to render: a new one would put a corner back
  // where it was while it is being dragged.
  const handles = useMemo(
    () =>
      region.points.map((p, i) => {
        const next = region.points[(i + 1) % region.points.length];
        return {
          corner: toLatLng(height, p),
          middle: toLatLng(height, [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2]),
        };
      }),
    [region.points, height],
  );
  const middle = useMemo(() => {
    const b = boundsOf(region.points);
    return [b.x + b.width / 2, b.y + b.height / 2] as Point;
  }, [region.points]);
  const grip = useMemo(() => toLatLng(height, middle), [height, middle]);
  const moved = (e: L.LeafletEvent) => {
    const [x, y] = where(e);
    return shift(region.points, [x - middle[0], y - middle[1]], size);
  };
  const where = (e: L.LeafletEvent) => fromLatLng(height, (e.target as L.Marker).getLatLng());
  const put = (i: number, p: Point) => region.points.map((q, j) => (j === i ? p : q));
  const insert = (i: number, p: Point) => [
    ...region.points.slice(0, i + 1),
    p,
    ...region.points.slice(i + 1),
  ];
  const done = (next: Point[]) => {
    onReshape(next);
    setDraft(null);
  };
  const color = region.color ?? AREA_COLOR;
  return (
    <>
      <Polygon
        positions={points.map(at)}
        interactive={!still}
        bubblingMouseEvents={false}
        pathOptions={{
          color,
          weight: picked ? 3 : 1.5,
          opacity: picked ? 1 : (region.strokeOpacity ?? 0.8),
          dashArray: hidden || partly ? "6 5" : undefined,
          fillColor: hidden ? `url(#${HATCH_ID})` : color,
          fillOpacity: hidden ? 0.55 : (region.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY),
        }}
        eventHandlers={{
          add: (e) => {
            const path = (e.target as L.Polygon).getElement();
            if (path) stackBySize(path, region.points);
          },
          click: onSelect,
        }}
      >
        {!still && !picked && (
          <Tooltip sticky>
            {hidden
              ? `${region.name} (hidden)`
              : partly
                ? `${region.name} (hidden from some campaigns)`
                : region.name}
          </Tooltip>
        )}
      </Polygon>
      {picked &&
        !still &&
        handles.map(({ corner, middle }, i) => {
          return [
            <Marker
              key={`middle ${i} ${middle}`}
              position={middle}
              icon={MIDPOINT_ICON}
              draggable
              keyboard={false}
              title="Drag to add a corner"
              eventHandlers={{
                drag: (e) => setDraft(insert(i, where(e))),
                dragend: (e) => done(insert(i, where(e))),
              }}
            />,
            <Marker
              key={`corner ${i} ${corner}`}
              position={corner}
              icon={POINT_ICON}
              draggable
              keyboard={false}
              title="Drag to move this corner, right-click to remove it"
              eventHandlers={{
                drag: (e) => setDraft(put(i, where(e))),
                dragend: (e) => done(put(i, where(e))),
                contextmenu: () => onReshape(region.points.filter((_, j) => j !== i)),
              }}
            />,
          ];
        })}
      {picked && !still && (
        <Marker
          key={`whole ${grip}`}
          position={grip}
          icon={MOVE_ICON}
          draggable
          keyboard={false}
          zIndexOffset={2000}
          title="Drag to move the whole area"
          eventHandlers={{
            drag: (e) => setDraft(moved(e)),
            dragend: (e) => {
              const next = moved(e);
              // At the map's edge the area stops before the pointer does.
              (e.target as L.Marker).setLatLng(grip);
              done(next);
            },
          }}
        />
      )}
    </>
  );
}
