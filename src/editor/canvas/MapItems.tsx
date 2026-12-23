/**
 * What is on the map in view: pins and routes, which can be picked and
 * dragged, and areas, which are only shown until Hide area (E6) is built.
 * What the chosen campaign can't see is drawn faded.
 */
import { Fragment } from "react";
import { Marker, Polygon, Polyline, Tooltip } from "react-leaflet";
import type L from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RouteV2 } from "@/atlas/content/schemaV2";
import { pinIcon } from "@/atlas/map/pinIcon";
import { resolvePinStyle, type PinOverride } from "@/atlas/pins/presets";
import type { EditorNote } from "../api";
import type { Verdicts } from "../model/verdicts";
import { POINT_ICON } from "./handleIcon";

export type Selection =
  | { kind: "map"; mapId: string }
  | { kind: "pin"; mapId: string; index: number }
  | { kind: "route"; mapId: string; routeId: string };

export const ROUTE_COLOR = "#e8b04a";

/** A route's points; a stop at a note's pin is that pin's place. */
export function routePoints(map: MapV2, route: RouteV2): Point[] {
  return route.waypoints.flatMap((w) => {
    if (Array.isArray(w)) return [w];
    const pin = map.pins?.find((p) => p.note === w.entityId);
    return pin ? [[pin.x, pin.y] as Point] : [];
  });
}

export function MapItems({
  map,
  notes,
  verdicts,
  selection,
  still,
  onSelect,
  onMovePin,
  onMoveWaypoint,
}: {
  map: MapV2;
  notes: ReadonlyMap<string, EditorNote>;
  verdicts: Verdicts | null;
  selection: Selection | null;
  /** A tool is on: items are shown but take no clicks. */
  still: boolean;
  onSelect: (s: Selection) => void;
  onMovePin: (index: number, at: Point) => void;
  onMoveWaypoint: (routeId: string, index: number, at: Point) => void;
}) {
  const at = (p: Point) => toLatLng(map.height, p);
  const dropped = (e: L.LeafletEvent) => fromLatLng(map.height, (e.target as L.Marker).getLatLng());
  return (
    <>
      {map.regions?.map((r) => (
        <Polygon
          key={r.id}
          positions={r.points.map(at)}
          interactive={false}
          pathOptions={{
            color: r.color ?? "#9fb6c9",
            weight: 1,
            opacity: 0.6,
            fillOpacity: 0.08,
          }}
        />
      ))}
      {map.routes?.map((r) => {
        const picked = selection?.kind === "route" && selection.routeId === r.id;
        const line = routePoints(map, r).map(at);
        const pick = { click: () => onSelect({ kind: "route", mapId: map.id, routeId: r.id }) };
        return (
          <Fragment key={r.id}>
            <Polyline
              positions={line}
              interactive={false}
              pathOptions={{
                color: r.color ?? ROUTE_COLOR,
                weight: (r.weight ?? 3) + (picked ? 2 : 0),
                opacity: verdicts?.route(map.id, r.id) ? 0.35 : 0.95,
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
              eventHandlers={pick}
            >
              {!still && <Tooltip sticky>{r.name}</Tooltip>}
            </Polyline>
            {picked &&
              !still &&
              r.waypoints.map((w, i) =>
                Array.isArray(w) ? (
                  <Marker
                    key={i}
                    position={at(w)}
                    icon={POINT_ICON}
                    draggable
                    keyboard={false}
                    title="Drag to move this point"
                    eventHandlers={{ dragend: (e) => onMoveWaypoint(r.id, i, dropped(e)) }}
                  />
                ) : null,
              )}
          </Fragment>
        );
      })}
      {map.pins?.map((p, i) => {
        const note = notes.get(p.note);
        const name = p.label ?? note?.title ?? p.note;
        const picked = selection?.kind === "pin" && selection.index === i;
        const hidden = !!verdicts?.pin(map.id, i);
        return (
          <Marker
            key={`${p.note}-${i}-${still}`}
            position={at([p.x, p.y])}
            icon={pinIcon(resolvePinStyle(note?.type, p.pin as PinOverride | undefined), {
              dim: hidden,
              extraClass: `${picked ? "editor-pin-picked" : ""} ${hidden ? "editor-pin-hidden" : ""}`,
              ariaLabel: hidden ? `${name} (hidden)` : name,
            })}
            interactive={!still}
            draggable={!still}
            opacity={hidden ? 0.5 : 1}
            zIndexOffset={picked ? 1000 : 0}
            eventHandlers={{
              click: () => onSelect({ kind: "pin", mapId: map.id, index: i }),
              dragstart: () => onSelect({ kind: "pin", mapId: map.id, index: i }),
              dragend: (e) => onMovePin(i, dropped(e)),
            }}
          >
            <Tooltip key={String(picked)} permanent={picked} direction="top" offset={[0, -30]}>
              {name}
            </Tooltip>
          </Marker>
        );
      })}
    </>
  );
}
