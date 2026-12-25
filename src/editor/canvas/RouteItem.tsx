/**
 * One route on the map in view. Picked, it shows its points: drag one to move
 * it, or onto a pin to stop there; drag a small one between two to add a
 * point; right-click one to take it away.
 */
import { Fragment, useMemo, useState } from "react";
import { Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import type L from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RouteV2, WaypointV2 } from "@/atlas/content/schemaV2";
import type { Stop } from "../model/mapEdits";
import { routePoints } from "../model/routePoints";
import { MIDPOINT_ICON, POINT_ICON, STOP_ICON } from "./handleIcon";
import { stopNear } from "./stopNear";

export const ROUTE_COLOR = "#e8b04a";
const HIDDEN_COLOR = "#f4ead2";

export interface RouteEdits {
  set: (routeId: string, index: number, w: WaypointV2) => void;
  /** Put a point in after the one at `index`. */
  insert: (routeId: string, index: number, w: WaypointV2) => void;
  remove: (routeId: string, index: number) => void;
}

export function RouteItem({
  map,
  route: r,
  stops,
  picked,
  still,
  hidden,
  faded,
  edits,
  onSelect,
}: {
  map: MapV2;
  route: RouteV2;
  stops: readonly Stop[];
  picked: boolean;
  still: boolean;
  /** Players don't get it: the chosen campaign's, or any campaign's while none is chosen. */
  hidden: boolean;
  /** A campaign is chosen, and doesn't get it. */
  faded: boolean;
  edits: RouteEdits;
  onSelect: () => void;
}) {
  const leaflet = useMap();
  // The line while a point is dragged.
  const [draft, setDraft] = useState<Point[] | null>(null);
  const at = (p: Point) => toLatLng(map.height, p);
  // A stop whose pin is gone has no place, so the line and the points differ.
  const places = useMemo(
    () =>
      r.waypoints.map((w) => routePoints(map, { ...r, waypoints: [w] })[0] as Point | undefined),
    [map, r],
  );
  // The same objects from render to render, as in `Area`.
  const handles = useMemo(
    () =>
      places.map((p, i) => {
        const next = places[i + 1];
        return {
          point: p && toLatLng(map.height, p),
          middle: p && next && toLatLng(map.height, [(p[0] + next[0]) / 2, (p[1] + next[1]) / 2]),
        };
      }),
    [places, map.height],
  );
  const line = (draft ?? places.filter((p) => p !== undefined)).map(at);

  const spot = (e: L.LeafletEvent) => {
    const to = (e.target as L.Marker).getLatLng();
    const stop = stopNear(leaflet, map.height, stops, leaflet.latLngToContainerPoint(to));
    return { stop, place: stop?.at ?? fromLatLng(map.height, to) };
  };
  const drawn = (i: number, p: Point, extra: boolean) =>
    places.flatMap((q, j) => {
      const own = q ? [q] : [];
      if (j !== i) return own;
      return extra ? [...own, p] : [p];
    });
  const dropped = (e: L.LeafletEvent, change: (w: WaypointV2) => void) => {
    const { stop, place } = spot(e);
    change(stop ? { entityId: stop.note } : place);
    setDraft(null);
  };

  return (
    <>
      {/* Stripes across it, as on a hidden area. */}
      {hidden && (
        <Polyline
          positions={line}
          interactive={false}
          className="editor-route-hidden"
          pathOptions={{
            color: HIDDEN_COLOR,
            weight: (r.weight ?? 3) + 8,
            opacity: faded ? 0.5 : 0.9,
            dashArray: "2 8",
            lineCap: "butt",
          }}
        />
      )}
      <Polyline
        positions={line}
        interactive={false}
        pathOptions={{
          color: r.color ?? ROUTE_COLOR,
          weight: (r.weight ?? 3) + (picked ? 2 : 0),
          opacity: faded ? 0.35 : hidden ? 0.6 : 0.95,
          dashArray: r.dashed ? "8 6" : undefined,
        }}
      />
      {/* A wide unseen line, so a thin route is easy to hit. */}
      <Polyline
        key={still ? "still" : "live"}
        positions={line}
        interactive={!still}
        bubblingMouseEvents={false}
        pathOptions={{ weight: 16, opacity: 0 }}
        eventHandlers={{ click: onSelect }}
      >
        {!still && <Tooltip sticky>{hidden ? `${r.name} (hidden)` : r.name}</Tooltip>}
      </Polyline>
      {picked &&
        !still &&
        handles.map(({ point, middle }, i) => (
          <Fragment key={i}>
            {middle && (
              <Marker
                key={`middle ${middle}`}
                position={middle}
                icon={MIDPOINT_ICON}
                draggable
                keyboard={false}
                title="Drag to add a point"
                eventHandlers={{
                  drag: (e) => setDraft(drawn(i, spot(e).place, true)),
                  dragend: (e) => dropped(e, (w) => edits.insert(r.id, i, w)),
                }}
              />
            )}
            {point && Array.isArray(r.waypoints[i]) && (
              <Marker
                key={`point ${point}`}
                position={point}
                icon={POINT_ICON}
                draggable
                keyboard={false}
                title="Drag to move this point, or onto a pin to stop there. Right-click to remove it"
                eventHandlers={{
                  drag: (e) => setDraft(drawn(i, spot(e).place, false)),
                  dragend: (e) => dropped(e, (w) => edits.set(r.id, i, w)),
                  contextmenu: () => edits.remove(r.id, i),
                }}
              />
            )}
            {point && !Array.isArray(r.waypoints[i]) && (
              <Marker
                position={point}
                icon={STOP_ICON}
                interactive={false}
                keyboard={false}
                zIndexOffset={1000}
              />
            )}
          </Fragment>
        ))}
    </>
  );
}
