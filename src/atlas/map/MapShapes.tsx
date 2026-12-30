/**
 * What lies on one map: its areas, its routes and its grid. On its own (`WrappedWorld`), or on
 * the canvas, where the shapes of every map in sight show, each where its map lies in the view
 * (R-123: `SceneLayer` says where, and how visible they are).
 *
 * The same shapes stay when only the place changes: a zoom handoff gives them new coordinates
 * and nothing else.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import { memo, useMemo, type ReactNode } from "react";
import type { LeafletEvent, LeafletEventHandlerFnMap, Path } from "leaflet";
import { Popup, Polyline } from "react-leaflet";
import type { Entity, MapDocument, Point, Region, Route } from "@/atlas/content/schema";
import { apply } from "../canvas/matrix";
import { gridLines } from "./geometry";
import { COPY_ATTRIBUTE, SHAPE_ATTRIBUTE, type MapPlace } from "./mapPlace";
import { isPressKey, nameShape } from "./shapeKeys";
import { RegionShape, RouteShape } from "./featureShapes";
import { DEFAULT_REGION_FILL_OPACITY, routeTooltipLines } from "./featureStyle";
import { stackBySize } from "./stackBySize";

export interface MapShapesProps {
  map: MapDocument;
  at: MapPlace;
  entityById: Map<string, Entity>;
  /** null: as the map has it. */
  showGrid: boolean | null;
  /** An area with a note is pressed. */
  onOpenRegion: (entityId: string, map: MapDocument, region: Region) => void;
  onPeek?: (entityId: string, ev: MouseEvent, mapId: string) => void;
  onPeekLeave?: () => void;
  /** Hover cards: true only for a fine pointer (touch can't hover). */
  peekEnabled?: boolean;
  rulerActive?: boolean;
  /** Extra popup content for a region with no note of its own: who and what is in it. */
  regionStory?: (region: Region, map: MapDocument) => ReactNode;
}

type LatLng = [number, number];
const placed = ({ place, viewHeight, dx }: MapPlace, points: readonly Point[]): LatLng[] =>
  points.map(([x, y]) => {
    const [vx, vy] = apply(place, [x + dx, y]);
    return [viewHeight - vy, vx];
  });

function tag(e: LeafletEvent, map: MapDocument, dx: number): SVGElement | undefined {
  const path = (e.target as Path).getElement?.() as SVGElement | undefined;
  path?.setAttribute(SHAPE_ATTRIBUTE, map.id);
  if (dx) path?.setAttribute(COPY_ATTRIBUTE, "");
  return path;
}

/** Worked out only once the popup opens. */
function Story(p: {
  of: NonNullable<MapShapesProps["regionStory"]>;
  region: Region;
  map: MapDocument;
}) {
  return p.of(p.region, p.map);
}

type Rest = Omit<MapShapesProps, "map" | "at" | "showGrid">;

function Area({
  region,
  map,
  at,
  entityById,
  onOpenRegion,
  onPeek,
  onPeekLeave,
  peekEnabled,
  rulerActive,
  regionStory,
}: Rest & { region: Region; map: MapDocument; at: MapPlace }) {
  const { ground, dx } = at;
  const ent = region.entityId ? entityById.get(region.entityId) : undefined;
  const entId = ent?.id;
  // Peek only for an entity the loaded atlas holds; anything else keeps
  // the name-only tooltip.
  const peekId = onPeek && peekEnabled ? entId : undefined;
  const positions = useMemo(() => placed(at, region.points), [at, region]);
  const eventHandlers = useMemo((): LeafletEventHandlerFnMap => {
    const add = (e: LeafletEvent) => {
      nameShape(e.target as Path, `${region.name}, area`);
      const path = tag(e, map, dx);
      if (!path) return;
      stackBySize(path, region.points, ground);
      // What the region lights up to under the mouse: always more than its own fill.
      const fill = region.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY;
      path.style.setProperty("--atlas-region-hover-fill", String(Math.min(1, fill + 0.17)));
    };
    if (rulerActive) return { add };
    const press: LeafletEventHandlerFnMap =
      entId !== undefined
        ? {
            click: () => onOpenRegion(entId, map, region),
            keydown: (e) => {
              if (isPressKey(e)) onOpenRegion(entId, map, region);
            },
          }
        : {
            // The popup says the name from here on.
            popupopen: (e) => (e.target as Path).closeTooltip(),
            // Leaflet's own Escape works from the map only.
            keydown: (e) => {
              if (e.originalEvent.key === "Escape") (e.target as Path).closePopup();
            },
          };
    const peek: LeafletEventHandlerFnMap =
      peekId !== undefined
        ? {
            mouseover: (e) => onPeek?.(peekId, e.originalEvent as MouseEvent, map.id),
            mouseout: () => onPeekLeave?.(),
          }
        : {};
    return { add, ...press, ...peek };
  }, [region, map, dx, ground, entId, peekId, rulerActive, onOpenRegion, onPeek, onPeekLeave]);
  return (
    <RegionShape
      region={region}
      entityType={ent?.type}
      positions={positions}
      className="atlas-region"
      hideTooltip={peekId !== undefined && !rulerActive}
      eventHandlers={eventHandlers}
    >
      {/* A region with a note opens its story instead, and one press on the ruler
          measures. */}
      {!ent && !rulerActive && (
        <Popup>
          <div className="text-sm font-medium">{region.name}</div>
          {regionStory && <Story of={regionStory} region={region} map={map} />}
        </Popup>
      )}
    </RegionShape>
  );
}

function Way({ route, map, at }: { route: Route; map: MapDocument; at: MapPlace }) {
  const points = route.resolvedPoints!;
  const { dx } = at;
  const positions = useMemo(() => placed(at, points), [at, points]);
  const eventHandlers = useMemo((): LeafletEventHandlerFnMap => {
    const { name, detail } = routeTooltipLines(route, points, map.scale);
    return {
      add: (e) => {
        nameShape(e.target as Path, detail ? `${name}, ${detail}` : name, "img");
        tag(e, map, dx);
      },
    };
  }, [route, points, map, dx]);
  return (
    <RouteShape
      route={route}
      points={points}
      positions={positions}
      scale={map.scale}
      eventHandlers={eventHandlers}
    />
  );
}

/** One shape for the whole grid: a hex grid has thousands of cells. */
function Grid({ map, at }: { map: MapDocument; at: MapPlace }) {
  const { grid, height } = map;
  const { dx } = at;
  const positions = useMemo(
    () =>
      gridLines(map, grid!).map((line) =>
        placed(
          at,
          (line as LatLng[]).map(([lat, lng]) => [lng, height - lat]),
        ),
      ),
    [map, grid, height, at],
  );
  const pathOptions = useMemo(
    () => ({ color: grid!.color ?? "rgba(255,255,255,0.08)", weight: 1, opacity: 1 }),
    [grid],
  );
  const eventHandlers = useMemo(
    () => ({ add: (e: LeafletEvent) => void tag(e, map, dx) }),
    [map, dx],
  );
  return (
    <Polyline
      positions={positions}
      interactive={false}
      pathOptions={pathOptions}
      eventHandlers={eventHandlers}
    />
  );
}

export const MapShapes = memo(function MapShapes({ map, at, showGrid, ...rest }: MapShapesProps) {
  return (
    <>
      {(map.regions ?? []).map((region) => (
        <Area key={region.id} region={region} map={map} at={at} {...rest} />
      ))}
      {(map.routes ?? []).map(
        (route) =>
          (route.resolvedPoints ?? []).length >= 2 && (
            <Way key={route.id} route={route} map={map} at={at} />
          ),
      )}
      {map.grid && (showGrid ?? map.grid.enabled !== false) && <Grid map={map} at={at} />}
    </>
  );
});
