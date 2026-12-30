/**
 * One copy of the player map's world: image layers, regions, routes, grid and
 * pins, shifted `dx` map units sideways (wrapping maps draw three copies).
 *
 * Memoised: the viewer page re-renders on every pan, search keystroke and hover
 * peek, and none of those change what's drawn here. With the page's props
 * stable, the copy skips the render; when only pin state changes (the open pin,
 * visited places) the shapes are reused and `PlacementMarkers` touches only the pins
 * that changed.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import { memo, useMemo, type ReactNode } from "react";
import type { LeafletEvent, Path } from "leaflet";
import { Popup, Polyline } from "react-leaflet";
import type { Entity, MapDocument, MapPlacement, Region } from "@/atlas/content/schema";
import { gridLines } from "./geometry";
import { isPressKey, nameShape } from "./shapeKeys";
import { RegionShape, RouteShape } from "./featureShapes";
import { DEFAULT_REGION_FILL_OPACITY } from "./featureStyle";
import { routeTooltipLines } from "./featureStyle";
import { stackBySize } from "./stackBySize";
import { PlacementMarkers, type PinWays } from "./PlacementMarkers";
import { MapImageLayers } from "./MapImageLayers";

export interface WrappedWorldProps {
  dx: number;
  map: MapDocument;
  placements: MapPlacement[];
  entityById: Map<string, Entity>;
  showGrid: boolean | null;
  onOpenEntity: (id: string, fly?: boolean) => void;
  visited: Set<string>;
  openId: string | null;
  onPinPeek?: (id: string, ev: MouseEvent) => void;
  onPinPeekLeave?: () => void;
  /** Region hover cards: true only for a fine pointer (touch can't hover). */
  peekEnabled?: boolean;
  rulerActive?: boolean;
  /**
   * Draw the map's image layers (default). `AtlasCanvas` draws them itself, so a
   * caller passing this as the canvas's children sets it to false (R-31).
   */
  showImageLayers?: boolean;
  /** Draw the pins (default). `AtlasCanvas` has its own (`pins`). */
  showPins?: boolean;
  /** Extra popup content for a region with no note of its own: who and what is in it. */
  regionStory?: (region: Region) => ReactNode;
  ways?: PinWays;
}

export const WrappedWorld = memo(function WrappedWorld({
  dx,
  map,
  placements,
  entityById,
  showGrid,
  onOpenEntity,
  visited,
  openId,
  onPinPeek,
  onPinPeekLeave,
  peekEnabled,
  rulerActive,
  showImageLayers = true,
  showPins = true,
  regionStory,
  ways,
}: WrappedWorldProps) {
  const H = map.height;
  const shapes = useMemo(
    () => (
      <>
        {showImageLayers && <MapImageLayers map={map} dx={dx} />}

        {(map.regions ?? []).map((region) => {
          const ent = region.entityId ? entityById.get(region.entityId) : undefined;
          // Peek only for an entity the loaded atlas holds; anything else keeps
          // the name-only tooltip.
          const peekId = ent && onPinPeek && peekEnabled ? ent.id : undefined;
          const add = (e: LeafletEvent) => {
            const shape = e.target as Path;
            nameShape(shape, `${region.name}, area`);
            const path = shape.getElement?.();
            if (!path) return;
            stackBySize(path, region.points);
            // What the region lights up to under the mouse: always more than its own fill.
            const fill = region.fillOpacity ?? DEFAULT_REGION_FILL_OPACITY;
            (path as SVGElement).style.setProperty(
              "--atlas-region-hover-fill",
              String(Math.min(1, fill + 0.17)),
            );
          };
          return (
            <RegionShape
              key={`${region.id}-${dx}`}
              region={region}
              entityType={ent?.type}
              positions={region.points.map(([x, y]) => [H - y, x + dx] as [number, number])}
              className="atlas-region"
              hideTooltip={peekId !== undefined && !rulerActive}
              eventHandlers={
                rulerActive
                  ? { add }
                  : {
                      add,
                      ...(ent
                        ? {
                            click: () => onOpenEntity(ent.id, false),
                            keydown: (e) => {
                              if (isPressKey(e)) onOpenEntity(ent.id, false);
                            },
                          }
                        : {
                            // The popup says the name from here on.
                            popupopen: (e) => (e.target as Path).closeTooltip(),
                            // Leaflet's own Escape works from the map only.
                            keydown: (e) => {
                              if (e.originalEvent.key === "Escape") (e.target as Path).closePopup();
                            },
                          }),
                      ...(peekId
                        ? {
                            mouseover: (e) => onPinPeek?.(peekId, e.originalEvent as MouseEvent),
                            mouseout: () => onPinPeekLeave?.(),
                          }
                        : {}),
                    }
              }
            >
              {/* A region with a note opens its story instead, and one press on the ruler
                  measures. */}
              {!ent && !rulerActive && (
                <Popup>
                  <div className="text-sm font-medium">{region.name}</div>
                  {regionStory?.(region)}
                </Popup>
              )}
            </RegionShape>
          );
        })}

        {(map.routes ?? []).map((route) => {
          const points = route.resolvedPoints ?? [];
          if (points.length < 2) return null;
          const { name, detail } = routeTooltipLines(route, points, map.scale);
          return (
            <RouteShape
              key={`${route.id}-${dx}`}
              route={route}
              points={points}
              positions={points.map(([x, y]) => [H - y, x + dx] as [number, number])}
              scale={map.scale}
              eventHandlers={{
                add: (e) =>
                  nameShape(e.target as Path, detail ? `${name}, ${detail}` : name, "img"),
              }}
            />
          );
        })}

        {map.grid &&
          (showGrid ?? map.grid.enabled !== false) &&
          gridLines(map, map.grid).map((line, i) => (
            <Polyline
              key={`grid-${dx}-${i}`}
              positions={line.map((p) => {
                const [lat, lng] = p as [number, number];
                return [lat, lng + dx] as [number, number];
              })}
              pathOptions={{
                color: map.grid!.color ?? "rgba(255,255,255,0.08)",
                weight: 1,
                opacity: 1,
                interactive: false,
              }}
            />
          ))}
      </>
    ),
    [
      map,
      dx,
      H,
      entityById,
      rulerActive,
      onOpenEntity,
      showGrid,
      onPinPeek,
      onPinPeekLeave,
      peekEnabled,
      showImageLayers,
      regionStory,
    ],
  );

  return (
    <>
      {shapes}
      {showPins && (
        <PlacementMarkers
          dx={dx}
          H={H}
          wrapWidth={map.wrapX ? map.width : 0}
          placements={placements}
          entityById={entityById}
          onOpenEntity={onOpenEntity}
          visited={visited}
          openId={openId}
          onPinPeek={onPinPeek}
          onPinPeekLeave={onPinPeekLeave}
          ways={ways}
        />
      )}
    </>
  );
});
