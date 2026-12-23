/**
 * What is on the map in view: pins, routes and areas, which can be picked and
 * dragged. What the chosen campaign doesn't get is faded, or striped if it is
 * an area, whatever the reason: its own setting, its note, fog, or a hidden area
 * it reaches into. While none is chosen, what is hidden from every campaign is
 * marked, so nothing looks safer than it is.
 */
import { Fragment } from "react";
import { Marker, Polygon, Polyline, Tooltip } from "react-leaflet";
import type L from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RegionV2 } from "@/atlas/content/schemaV2";
import { isPlayerVisible } from "@/atlas/content/visibility";
import { pinIcon } from "@/atlas/map/pinIcon";
import { resolvePinStyle, type PinOverride } from "@/atlas/pins/presets";
import type { EditorNote } from "../api";
import { hiddenFromCount, type HiddenFrom, type Verdicts } from "../model/verdicts";
import { routePoints } from "../model/routePoints";
import { soundName, soundPoints } from "../model/sound";
import { Area } from "./Area";
import { POINT_ICON } from "./handleIcon";

export type Selection =
  | { kind: "map"; mapId: string }
  | { kind: "pin"; mapId: string; index: number }
  | { kind: "route"; mapId: string; routeId: string }
  | { kind: "region"; mapId: string; regionId: string }
  | { kind: "sound"; mapId: string; soundId: string };

export const ROUTE_COLOR = "#e8b04a";
export const SOUND_COLOR = "#7fd1ae";

/** By the area's own setting alone, until the real answer is worked out. */
const byItself = (r: RegionV2, campaigns: readonly string[]): HiddenFrom =>
  hiddenFromCount(
    campaigns.filter((c) => !isPlayerVisible(visibilityFor(r.visibility, c))).length,
    campaigns.length,
  );

export function MapItems({
  map,
  notes,
  campaigns,
  verdicts,
  hiddenFrom,
  selection,
  still,
  sounds,
  onSelect,
  onMovePin,
  onMoveWaypoint,
  onReshape,
  onReshapeSound,
}: {
  map: MapV2;
  notes: ReadonlyMap<string, EditorNote>;
  campaigns: readonly string[];
  /** What the chosen campaign gets, or null when none is chosen. */
  verdicts: Verdicts | null;
  /** While none is chosen: from how many campaigns something is hidden. */
  hiddenFrom: ((why: (v: Verdicts) => string | null) => HiddenFrom) | null;
  selection: Selection | null;
  /** A tool is on: items are shown but take no clicks. */
  still: boolean;
  /** Show every sound area, not just the picked one. */
  sounds: boolean;
  onSelect: (s: Selection) => void;
  onMovePin: (index: number, at: Point) => void;
  onMoveWaypoint: (routeId: string, index: number, at: Point) => void;
  /** False: refused, so the area keeps its shape. */
  onReshape: (regionId: string, points: Point[]) => boolean;
  onReshapeSound: (soundId: string, points: Point[]) => boolean;
}) {
  const at = (p: Point) => toLatLng(map.height, p);
  const dropped = (e: L.LeafletEvent) => fromLatLng(map.height, (e.target as L.Marker).getLatLng());
  return (
    <>
      {map.regions?.map((r) => {
        const picked = selection?.kind === "region" && selection.regionId === r.id;
        const why = (v: Verdicts) => v.region(map.id, r.id);
        const from = verdicts
          ? why(verdicts) === null
            ? "none"
            : "all"
          : (hiddenFrom?.(why) ?? byItself(r, campaigns));
        return (
          <Area
            key={`${r.id}-${still}-${picked}`}
            height={map.height}
            region={r}
            hidden={from === "all"}
            partly={from === "some"}
            picked={picked}
            still={still}
            onSelect={() => onSelect({ kind: "region", mapId: map.id, regionId: r.id })}
            onReshape={(points) => onReshape(r.id, points)}
          />
        );
      })}
      {map.sound?.map((s) => {
        const picked = selection?.kind === "sound" && selection.soundId === s.id;
        const points = soundPoints(map, s);
        if (points.length < 3 || !(picked || sounds)) return null;
        // One that goes with an area has that area's corners: they move there.
        const fixed = still || (picked && s.regionId !== undefined);
        return (
          <Area
            key={`sound ${s.id}-${fixed}-${picked}`}
            height={map.height}
            region={{ id: s.id, name: `${soundName(s)} (sound)`, color: SOUND_COLOR, points }}
            hidden={false}
            picked={picked}
            still={fixed}
            onSelect={() => onSelect({ kind: "sound", mapId: map.id, soundId: s.id })}
            onReshape={(next) => onReshapeSound(s.id, next)}
          />
        );
      })}
      {map.routes?.map((r) => {
        const picked = selection?.kind === "route" && selection.routeId === r.id;
        const line = routePoints(map, r).map(at);
        const hidden = verdicts
          ? !!verdicts.route(map.id, r.id)
          : hiddenFrom?.((v) => v.route(map.id, r.id)) === "all";
        const pick = { click: () => onSelect({ kind: "route", mapId: map.id, routeId: r.id }) };
        return (
          <Fragment key={r.id}>
            <Polyline
              positions={line}
              interactive={false}
              pathOptions={{
                color: r.color ?? ROUTE_COLOR,
                weight: (r.weight ?? 3) + (picked ? 2 : 0),
                opacity: !hidden ? 0.95 : verdicts ? 0.35 : 0.6,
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
              {!still && <Tooltip sticky>{hidden ? `${r.name} (hidden)` : r.name}</Tooltip>}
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
        const faded = !!verdicts?.pin(map.id, i);
        const hidden = faded || hiddenFrom?.((v) => v.pin(map.id, i)) === "all";
        const mark = faded ? "editor-pin-hidden" : hidden ? "editor-pin-unseen" : "";
        return (
          <Marker
            key={`${p.note}-${i}-${still}`}
            position={at([p.x, p.y])}
            icon={pinIcon(resolvePinStyle(note?.type, p.pin as PinOverride | undefined), {
              dim: faded,
              extraClass: `${picked ? "editor-pin-picked" : ""} ${mark}`,
              ariaLabel: hidden ? `${name} (hidden)` : name,
            })}
            interactive={!still}
            draggable={!still}
            opacity={faded ? 0.5 : 1}
            zIndexOffset={picked ? 1000 : 0}
            eventHandlers={{
              click: () => onSelect({ kind: "pin", mapId: map.id, index: i }),
              dragstart: () => onSelect({ kind: "pin", mapId: map.id, index: i }),
              dragend: (e) => onMovePin(i, dropped(e)),
            }}
          >
            <Tooltip key={String(picked)} permanent={picked} direction="top" offset={[0, -30]}>
              {hidden ? `${name} (hidden)` : name}
            </Tooltip>
          </Marker>
        );
      })}
    </>
  );
}
