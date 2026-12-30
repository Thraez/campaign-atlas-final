/**
 * How a region and a route look on the map: stroke, fill and hover tooltip.
 *
 * One module for both the player viewer (`WrappedWorld.tsx`) and the
 * editor layers (RegionLayer, RouteLayer), so what the DM checks in the editor
 * is what players see. The editor only adds its own click handling, a
 * selection highlight, edit handles and draft shapes on top.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing
 * editor-only here (no editor pages, draft hooks, save endpoints).
 */
import { useMemo, type ReactNode } from "react";
import { Polygon, Polyline, Tooltip } from "react-leaflet";
import type { LeafletEventHandlerFnMap } from "leaflet";
import type { MapScale, Point, Region, Route } from "@/atlas/content/schema";
import {
  regionColor,
  regionPathOptions,
  routePathOptions,
  routeTooltipLines,
} from "./featureStyle";

type LatLng = [number, number];

interface RegionShapeProps {
  region: Region;
  /** Linked entity's type, for the default colour. */
  entityType?: string;
  positions: LatLng[];
  /** Editor: draw the selection emphasis. */
  selected?: boolean;
  /** Editor: hide the hover tooltip (the shape is being edited). */
  hideTooltip?: boolean;
  eventHandlers?: LeafletEventHandlerFnMap;
  /** Viewer: a class for the shape's path. Leaflet reads it once, when it draws the shape. */
  className?: string;
  /** Extra layer children, e.g. the viewer's click popup. */
  children?: ReactNode;
}

export function RegionShape({
  region,
  entityType,
  positions,
  selected,
  hideTooltip,
  eventHandlers,
  className,
  children,
}: RegionShapeProps) {
  // The same object while nothing in it changes: Leaflet writes all of it again for a new one.
  const pathOptions = useMemo(
    () => regionPathOptions(region, regionColor(region, entityType), { selected }),
    [region, entityType, selected],
  );
  return (
    <Polygon
      className={className}
      positions={positions}
      pathOptions={pathOptions}
      eventHandlers={eventHandlers}
    >
      {/* Hover label so users don't rely on fill color alone to identify
          a region (WCAG 1.4.1). */}
      {!hideTooltip && (
        <Tooltip sticky direction="top" opacity={0.95}>
          <div className="text-xs font-medium">{region.name}</div>
        </Tooltip>
      )}
      {children}
    </Polygon>
  );
}

interface RouteShapeProps {
  route: Route;
  /** Resolved route points in map coordinates (for the distance label). */
  points: Point[];
  positions: LatLng[];
  scale: MapScale | undefined;
  selected?: boolean;
  hideTooltip?: boolean;
  eventHandlers?: LeafletEventHandlerFnMap;
}

export function RouteShape({
  route,
  points,
  positions,
  scale,
  selected,
  hideTooltip,
  eventHandlers,
}: RouteShapeProps) {
  const { name, detail } = routeTooltipLines(route, points, scale);
  const pathOptions = useMemo(() => routePathOptions(route, { selected }), [route, selected]);
  return (
    <Polyline positions={positions} pathOptions={pathOptions} eventHandlers={eventHandlers}>
      {!hideTooltip && (
        <Tooltip sticky direction="top" opacity={0.95}>
          <div className="text-xs">
            <div className="font-medium">{name}</div>
            {detail && <div className="opacity-80">{detail}</div>}
          </div>
        </Tooltip>
      )}
    </Polyline>
  );
}
