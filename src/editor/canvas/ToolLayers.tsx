/** The click tools: Place pin, and Draw route's line while it is drawn. */
import { useEffect, useState } from "react";
import { Marker, Polyline, useMapEvents } from "react-leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import { POINT_ICON } from "./handleIcon";
import { ROUTE_COLOR } from "./MapItems";

/** Whether a point is on a map of this size. */
const onMap = (p: Point, size: { width: number; height: number }) =>
  p[0] >= 0 && p[1] >= 0 && p[0] <= size.width && p[1] <= size.height;

function useCrosshair() {
  const map = useMapEvents({});
  useEffect(() => {
    const el = map.getContainer();
    el.classList.add("editor-crosshair");
    return () => el.classList.remove("editor-crosshair");
  }, [map]);
}

export function ClickLayer({
  size,
  onPick,
}: {
  size: { width: number; height: number };
  onPick: (p: Point) => void;
}) {
  useCrosshair();
  useMapEvents({
    click: (e) => {
      const p = fromLatLng(size.height, e.latlng);
      if (onMap(p, size)) onPick(p);
    },
  });
  return null;
}

/** A click on the empty map. */
export function EmptyClickLayer({ onClick }: { onClick: () => void }) {
  useMapEvents({ click: onClick });
  return null;
}

export function DrawRouteLayer({
  size,
  points,
  color,
  dashed,
  onPoints,
  onFinish,
}: {
  size: { width: number; height: number };
  points: Point[];
  color: string | undefined;
  dashed: boolean;
  onPoints: (p: Point[]) => void;
  onFinish: () => void;
}) {
  useCrosshair();
  const [pointer, setPointer] = useState<Point | null>(null);
  const at = (p: Point) => toLatLng(size.height, p);
  const map = useMapEvents({
    click: (e) => {
      const p = fromLatLng(size.height, e.latlng);
      const last = points.at(-1);
      // A double click is two clicks on one spot, then the finish.
      const same = last && map.latLngToContainerPoint(at(last)).distanceTo(e.containerPoint) < 4;
      if (onMap(p, size) && !same) onPoints([...points, p]);
    },
    dblclick: onFinish,
    mousemove: (e) => setPointer(fromLatLng(size.height, e.latlng)),
  });
  useEffect(() => {
    map.doubleClickZoom.disable();
    return () => {
      map.doubleClickZoom.enable();
    };
  }, [map]);
  const style = { color: color ?? ROUTE_COLOR, weight: 3, dashArray: dashed ? "8 6" : undefined };
  return (
    <>
      <Polyline
        key={String(dashed)}
        positions={points.map(at)}
        interactive={false}
        pathOptions={style}
      />
      {pointer && points.length > 0 && (
        <Polyline
          positions={[at(points[points.length - 1]), at(pointer)]}
          interactive={false}
          pathOptions={{ color: ROUTE_COLOR, weight: 2, opacity: 0.6, dashArray: "3 6" }}
        />
      )}
      {points.map((p, i) => (
        <Marker key={i} position={at(p)} icon={POINT_ICON} interactive={false} keyboard={false} />
      ))}
    </>
  );
}
