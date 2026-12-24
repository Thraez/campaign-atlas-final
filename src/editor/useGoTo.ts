/** Open a map with one thing on it picked, in the middle of the screen (Find, R-82). */
import type { RefObject } from "react";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { CanvasCamera } from "@/atlas/canvas/AtlasCanvas";
import type { Point } from "@/atlas/content/schema";
import { cameraFor } from "./canvas/cameraFor";
import type { Selection } from "./canvas/MapItems";

export function useGoTo(
  stage: RefObject<HTMLElement | null>,
  open: (mapId: string) => void,
  show: (to: Selection, at: CanvasCamera) => void,
) {
  return (to: Selection, map: MapV2, points: readonly Point[]) => {
    open(map.id);
    show(to, cameraFor(points, map, "fit", stage.current));
  };
}
