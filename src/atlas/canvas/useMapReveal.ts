/**
 * A map reveals itself the first time a player enters it (R-115): once its pictures are in,
 * its chart paper, which until then lies over them, fades away (`REVEAL_FADE_MS`) and its
 * name comes and goes (`REVEAL_NAME_MS` in all). The looks are in `src/index.css`.
 *
 * - The paper fades, not the pictures: one fade however many pictures and small copies a map
 *   has, and nothing but paper is ever drawn over fog.
 * - Any tap, key, wheel or drag ends it at once, also while the pictures load. It only
 *   listens: the input still does its own job.
 * - A map entered by zooming keeps the handoff's crossfade. Only its name comes, once the
 *   zoom has stopped; input until then is part of the zoom.
 * - With reduced motion there is nothing, and turning it on ends a reveal.
 * - The map counts as seen from the moment the reveal starts, is ended, or is left out for
 *   reduced motion.
 *
 * PLAYER-SAFE: import nothing editor- or viewer-only.
 */
import { useCallback, useEffect, useState } from "react";
import { useReduceMotion } from "@/hooks/use-reduce-motion";

/** The paper's fade, and the name from start to gone. `src/index.css` has the same numbers. */
export const REVEAL_FADE_MS = 900;
export const REVEAL_NAME_MS = 2200;
/** Without input for this long a zoom has stopped: longer than Leaflet's zoom animation. */
export const ZOOM_STOPPED_MS = 300;

/** The maps a player has seen. The caller keeps the list. */
export interface SeenMaps {
  has(mapId: string): boolean;
  add(mapId: string): void;
}

/** What AtlasCanvas asks for: no `seen`, no reveals. */
export interface RevealRequest {
  seen?: SeenMaps;
  /** The map was entered by a zoom handoff. */
  byZoom: boolean;
}

/** `none`: the map opens as any other. `over`: a reveal has run or was ended while it ran. */
export type RevealPhase = "none" | "waiting" | "running" | "over";

const INPUT = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

/** The reveal of the map view that mounts this, and what to call when its pictures are in. */
export function useMapReveal(
  mapId: string,
  { seen, byZoom }: RevealRequest,
): { phase: RevealPhase; picturesIn: () => void } {
  const reduceMotion = useReduceMotion();
  const [phase, setPhase] = useState<RevealPhase>(() =>
    seen && !reduceMotion && !seen.has(mapId) ? "waiting" : "none",
  );
  const [ready, setReady] = useState(false);

  const end = useCallback(() => {
    seen?.add(mapId);
    setPhase((p) => (p === "running" ? "over" : p === "waiting" ? "none" : p));
  }, [seen, mapId]);

  useEffect(() => {
    if (reduceMotion) end();
  }, [reduceMotion, end]);

  useEffect(() => {
    if (phase !== "waiting" && phase !== "running") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      seen?.add(mapId);
      setPhase("running");
    };
    const zooming = phase === "waiting" && byZoom;
    const startWhenStill = () => {
      clearTimeout(timer);
      if (ready) timer = setTimeout(start, ZOOM_STOPPED_MS);
    };
    // A little spare: on a busy phone the name starts later than this timer.
    if (phase === "running") timer = setTimeout(end, REVEAL_NAME_MS + 300);
    else if (zooming) startWhenStill();
    else if (ready) start();

    const onInput = (e: Event) => {
      // The key that opened the map, still held down.
      if ((e as KeyboardEvent).repeat) return;
      if (zooming) startWhenStill();
      else end();
    };
    const opts = { capture: true, passive: true } as const;
    for (const type of INPUT) window.addEventListener(type, onInput, opts);
    return () => {
      clearTimeout(timer);
      for (const type of INPUT) window.removeEventListener(type, onInput, opts);
    };
  }, [phase, ready, byZoom, seen, mapId, end]);

  const picturesIn = useCallback(() => setReady(true), []);
  return { phase, picturesIn };
}
