/** The click tools: Place pin, and a line or shape while it is drawn. */
import { useEffect, useRef, useState } from "react";
import { Marker, Polygon, Polyline, useMapEvents } from "react-leaflet";
import type { LeafletMouseEvent } from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { Stop } from "../model/mapEdits";
import { POINT_ICON } from "./handleIcon";
import { ROUTE_COLOR } from "./RouteItem";
import { stopNear } from "./stopNear";
import { say } from "../shell/say";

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

/**
 * For the keyboard: while the map has the focus a cross marks the middle of the
 * screen, the arrows move the map under it, and `key` does there what a click does.
 */
function useMiddle(
  key: "Enter" | " ",
  size: { width: number; height: number },
  onPick: (p: Point) => void,
) {
  const map = useMapEvents({});
  const pick = useRef<(p: Point) => void>(onPick);
  useEffect(() => {
    pick.current = (p) => {
      if (onMap(p, size)) onPick(p);
      else say("The cross isn't on the map. Move the map with the arrow keys.");
    };
  });
  const { height } = size;
  useEffect(() => {
    const el = map.getContainer();
    const cross = document.createElement("div");
    cross.className = "editor-cross";
    cross.setAttribute("aria-hidden", "true");
    el.append(cross);
    const press = (e: KeyboardEvent) => {
      if (e.key !== key || e.target !== el || e.repeat) return;
      e.preventDefault();
      pick.current(fromLatLng(height, map.getCenter()));
    };
    el.addEventListener("keydown", press);
    return () => {
      cross.remove();
      el.removeEventListener("keydown", press);
    };
  }, [map, key, height]);
}

export function ClickLayer({
  size,
  onPick,
}: {
  size: { width: number; height: number };
  onPick: (p: Point) => void;
}) {
  useCrosshair();
  useMiddle("Enter", size, onPick);
  const map = useMapEvents({
    click: (e) => {
      const p = fromLatLng(size.height, e.latlng);
      if (onMap(p, size)) onPick(p);
    },
  });
  // A note is chosen: the keyboard goes on from the map.
  useEffect(() => map.getContainer().focus({ preventScroll: true }), [map]);
  return null;
}

/** A click on the empty map. */
export function EmptyClickLayer({ onClick }: { onClick: () => void }) {
  useMapEvents({ click: onClick });
  return null;
}

/** Click points along a line, or with `closed` around a shape. */
export function DrawPointsLayer({
  size,
  points,
  color = ROUTE_COLOR,
  dashed = false,
  closed = false,
  stops,
  onPoints,
  onFinish,
}: {
  size: { width: number; height: number };
  points: Point[];
  color?: string;
  dashed?: boolean;
  closed?: boolean;
  /** Pins the line can stop at: a click on one puts the point right on it. */
  stops?: readonly Stop[];
  onPoints: (p: Point[]) => void;
  onFinish: () => void;
}) {
  useCrosshair();
  const [pointer, setPointer] = useState<Point | null>(null);
  const at = (p: Point) => toLatLng(size.height, p);
  const snap = (e: LeafletMouseEvent): Point =>
    (stops && stopNear(map, size.height, stops, e.containerPoint)?.at) ??
    fromLatLng(size.height, e.latlng);
  const map = useMapEvents({
    click: (e) => {
      const p = snap(e);
      const last = points.at(-1);
      // A double click is two clicks on one spot, then the finish.
      const here = map.latLngToContainerPoint(at(p));
      const gap = (q: Point) => map.latLngToContainerPoint(at(q)).distanceTo(here);
      if (closed && points.length > 2 && gap(points[0]) < 10) return onFinish();
      if (onMap(p, size) && !(last && gap(last) < 4)) onPoints([...points, p]);
    },
    dblclick: onFinish,
    mousemove: (e) => setPointer(snap(e)),
  });
  useMiddle(" ", size, (p) => {
    const stop = stops && stopNear(map, size.height, stops, map.latLngToContainerPoint(at(p)));
    onPoints([...points, stop?.at ?? p]);
  });
  // Enter finishes a drawing and places a pin: with nothing to finish yet, say what adds a point.
  const fewest = closed ? 3 : 2;
  const tooFew = points.length < fewest;
  useEffect(() => {
    if (!tooFew) return;
    const el = map.getContainer();
    const press = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.target !== el || e.repeat) return;
      say(`Space puts a point at the cross. Enter finishes, from ${fewest} points on.`);
    };
    el.addEventListener("keydown", press);
    return () => el.removeEventListener("keydown", press);
  }, [map, tooFew, fewest]);
  useEffect(() => {
    map.doubleClickZoom.disable();
    return () => {
      map.doubleClickZoom.enable();
    };
  }, [map]);
  const style = { color, weight: 3, dashArray: dashed ? "8 6" : undefined };
  return (
    <>
      {closed && (
        <Polygon
          positions={(pointer ? [...points, pointer] : points).map(at)}
          interactive={false}
          pathOptions={{ stroke: false, fillColor: color, fillOpacity: 0.2 }}
        />
      )}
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
          pathOptions={{ color, weight: 2, opacity: 0.6, dashArray: "3 6" }}
        />
      )}
      {points.map((p, i) => (
        <Marker key={i} position={at(p)} icon={POINT_ICON} interactive={false} keyboard={false} />
      ))}
    </>
  );
}
