/**
 * What is on the map in view: pins, routes and areas, which can be picked and
 * dragged. What the chosen campaign can't see is drawn faded; an area that
 * hides what is inside it is hatched.
 */
import { useMemo } from "react";
import { Marker, Tooltip } from "react-leaflet";
import type L from "leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import { visibilityFor } from "@/atlas/content/resolveCampaign";
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RegionV2 } from "@/atlas/content/schemaV2";
import { isPlayerVisible } from "@/atlas/content/visibility";
import { pinIcon } from "@/atlas/map/pinIcon";
import { resolvePinStyle, type PinOverride } from "@/atlas/pins/presets";
import type { EditorNote } from "../api";
import type { Verdicts } from "../model/verdicts";
import { stopsOf } from "../model/mapEdits";
import { soundName, soundPoints } from "../model/sound";
import { Area } from "./Area";
import { ROUTE_COLOR, RouteItem, type RouteEdits } from "./RouteItem";
import type { Shown } from "./ViewTools";

export type Selection =
  | { kind: "map"; mapId: string }
  | { kind: "pin"; mapId: string; index: number }
  | { kind: "route"; mapId: string; routeId: string }
  | { kind: "region"; mapId: string; regionId: string }
  | { kind: "sound"; mapId: string; soundId: string };

export { ROUTE_COLOR };
export const SOUND_COLOR = "#7fd1ae";

/** An area hidden from only some campaigns counts as hiding while none is chosen. */
const shownToAll = (r: RegionV2, campaigns: readonly string[]) =>
  campaigns.every((c) => isPlayerVisible(visibilityFor(r.visibility, c)));

export function MapItems({
  map,
  notes,
  campaigns,
  verdicts,
  selection,
  still,
  sounds,
  off,
  routeEdits,
  onSelect,
  onMovePin,
  onReshape,
  onReshapeSound,
}: {
  map: MapV2;
  notes: ReadonlyMap<string, EditorNote>;
  campaigns: readonly string[];
  /** What the chosen campaign gets, or null when none is chosen. */
  verdicts: Verdicts | null;
  selection: Selection | null;
  /** A tool is on: items are shown but take no clicks. */
  still: boolean;
  /** Show every sound area, not just the picked one. */
  sounds: boolean;
  /** Not drawn while the DM works, unless it is picked. */
  off: ReadonlySet<Shown>;
  routeEdits: RouteEdits;
  onSelect: (s: Selection) => void;
  onMovePin: (index: number, at: Point) => void;
  /** False: refused, so the area keeps its shape. */
  onReshape: (regionId: string, points: Point[]) => boolean;
  onReshapeSound: (soundId: string, points: Point[]) => boolean;
}) {
  // Not at a pin that can't be seen just now.
  const stops = useMemo(() => (off.has("pins") ? [] : stopsOf(map)), [map, off]);
  const at = (p: Point) => toLatLng(map.height, p);
  const dropped = (e: L.LeafletEvent) => fromLatLng(map.height, (e.target as L.Marker).getLatLng());
  return (
    <>
      {map.regions?.map((r) => {
        const picked = selection?.kind === "region" && selection.regionId === r.id;
        if (off.has("areas") && !picked) return null;
        return (
          <Area
            key={`${r.id}-${still}-${picked}`}
            size={map}
            region={r}
            hides={verdicts ? verdicts.hides(map.id, r.id) : !shownToAll(r, campaigns)}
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
            size={map}
            region={{ id: s.id, name: `${soundName(s)} (sound)`, color: SOUND_COLOR, points }}
            hides={false}
            picked={picked}
            still={fixed}
            onSelect={() => onSelect({ kind: "sound", mapId: map.id, soundId: s.id })}
            onReshape={(next) => onReshapeSound(s.id, next)}
          />
        );
      })}
      {map.routes?.map((r) => {
        const picked = selection?.kind === "route" && selection.routeId === r.id;
        if (off.has("routes") && !picked) return null;
        return (
          <RouteItem
            key={r.id}
            map={map}
            route={r}
            stops={stops}
            picked={picked}
            still={still}
            faded={!!verdicts?.route(map.id, r.id)}
            edits={routeEdits}
            onSelect={() => onSelect({ kind: "route", mapId: map.id, routeId: r.id })}
          />
        );
      })}
      {map.pins?.map((p, i) => {
        const note = notes.get(p.note);
        const name = p.label ?? note?.title ?? p.note;
        const picked = selection?.kind === "pin" && selection.index === i;
        if (off.has("pins") && !picked) return null;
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
