/**
 * The first visit to the current map (R-115, `useMapReveal`): its name, and what the scene
 * needs to lay its paper over it. One per view: mount it with the view's key.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useMap } from "react-leaflet";
import type { MapTreeNode } from "../ocean/mapTree";
import { MAP_LABEL_CLASS, PIN_LABEL_CLASS } from "./PinLayer";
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
  return createPortal(<ArrivalName name={name} />, map.getContainer());
}

const GIVES_WAY = "gives-way";

/** The large name of the map. The name of a map in it that would stand in it gives way meanwhile. */
function ArrivalName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const own = el.getBoundingClientRect();
    const canvas = el.closest(".leaflet-container");
    const names = `.${MAP_LABEL_CLASS}, [data-carries] > .${PIN_LABEL_CLASS}`;
    const under = [...(canvas?.querySelectorAll(names) ?? [])].filter((label) => {
      const b = label.getBoundingClientRect();
      return b.left < own.right && b.right > own.left && b.top < own.bottom && b.bottom > own.top;
    });
    under.forEach((label) => label.parentElement!.classList.add(GIVES_WAY));
    return () => under.forEach((label) => label.parentElement!.classList.remove(GIVES_WAY));
  }, [name]);
  return (
    // The canvas's label already names the map for a screen reader.
    <div className="atlas-reveal-name" aria-hidden="true">
      <span ref={ref}>{name}</span>
    </div>
  );
}
