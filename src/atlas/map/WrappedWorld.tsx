/**
 * One copy of a map in the v1 viewer: image layers, regions, routes, grid and
 * pins, shifted `dx` map units sideways (wrapping maps draw three copies). The canvas of
 * v2 draws pictures and pins itself, and the shapes with `MapShapes` alone.
 *
 * Memoised: the viewer page re-renders on every pan, search keystroke and hover
 * peek, and none of those change what's drawn here. With the page's props
 * stable, the copy skips the render; when only pin state changes (the open pin,
 * visited places) the shapes are reused and `PlacementMarkers` touches only the pins
 * that changed.
 *
 * PLAYER-SAFE: the player bundle imports this file. Import nothing editor-only.
 */
import { memo, useCallback, useMemo, type ReactNode } from "react";
import type { Entity, MapDocument, MapPlacement, Region } from "@/atlas/content/schema";
import { ownPlace } from "./mapPlace";
import { MapShapes } from "./MapShapes";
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
  /** Extra popup content for a region with no note of its own: who and what is in it. */
  regionStory?: (region: Region, map: MapDocument) => ReactNode;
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
  regionStory,
  ways,
}: WrappedWorldProps) {
  const at = useMemo(() => ownPlace(map, dx), [map, dx]);
  const onOpenRegion = useCallback((id: string) => onOpenEntity(id, false), [onOpenEntity]);
  return (
    <>
      <MapImageLayers map={map} dx={dx} />
      <MapShapes
        map={map}
        at={at}
        entityById={entityById}
        showGrid={showGrid}
        onOpenRegion={onOpenRegion}
        onPeek={onPinPeek}
        onPeekLeave={onPinPeekLeave}
        peekEnabled={peekEnabled}
        rulerActive={rulerActive}
        regionStory={regionStory}
      />
      <PlacementMarkers
        dx={dx}
        H={map.height}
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
    </>
  );
});
