/**
 * The first visit to the current map (R-115, `useMapReveal`): its name, and what the scene
 * needs to lay its paper over it. One per view: mount it with the view's key.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import type { MapTreeNode } from "../ocean/mapTree";
import { useMapReveal, type RevealPhase, type RevealRequest } from "./useMapReveal";

/** A map whose paper (or, blended, whose absence) lies over its pictures. */
export interface Cover {
  id: string;
  phase: RevealPhase;
  /** It has gone. */
  over: boolean;
}

export function CurrentReveal({
  node,
  reveal,
  done,
  onCover,
}: {
  node: MapTreeNode;
  reveal: RevealRequest;
  /** The map's pictures are in. */
  done: boolean;
  onCover: (cover: Cover | null) => void;
}) {
  const map = useMap();
  const { id, name } = node.map;
  const { phase, picturesIn } = useMapReveal(id, reveal);
  const { byZoom } = reveal;
  useEffect(() => {
    if (done) picturesIn();
  }, [done, picturesIn]);
  useLayoutEffect(() => {
    // A map one zoomed into is on screen already: nothing covers it.
    onCover(byZoom || phase === "none" ? null : { id, phase, over: phase === "over" });
    return () => onCover(null);
  }, [id, phase, byZoom, onCover]);
  if (phase !== "running") return null;
  return createPortal(
    // The canvas's label already names the map for a screen reader.
    <div className="atlas-reveal-name" aria-hidden="true">
      {name}
    </div>,
    map.getContainer(),
  );
}
