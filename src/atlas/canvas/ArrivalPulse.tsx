/**
 * Q-05: arriving by a breadcrumb or Reset gives the frame you land on one soft
 * pulse (`.atlas-arrival-pulse` in src/index.css): the outline brightens,
 * widens and fades over `ARRIVAL_PULSE_MS`. In a map view that is the map's
 * own edge; on the ocean (the Ocean crumb, Reset there) the top-level maps the
 * fit lands on.
 *
 * Only the canvas's glide lands this way (`CanvasGlide`): `ArrivalWatch`
 * notes a move that starts while `GlideControl.flying` is set, and the moveend
 * that ends it is the arrival. Every other move (a user zoom or pan, a wheel
 * handoff, a settle, the cut before a crumb's glide) starts with `flying`
 * clear and drops the note, and so does any user input on the map, so a glide
 * stopped by a drag or a wheel never pulses. Calm mode and the OS setting
 * glide nowhere and draw nothing.
 *
 * Reads the glide state, never writes it: the handoff and settle code don't
 * know this exists. `ZoomHandoff` clears `flying` in its own zoomstart
 * listener, so `ArrivalWatch` is mounted before it (AtlasCanvas) and keeps
 * one listener for the canvas's life, which Leaflet calls first; the movestart
 * Leaflet fires straight after that zoomstart keeps its reading.
 *
 * PLAYER-SAFE: draws only the outlines of maps already on screen; imports
 * nothing editor- or viewer-only.
 */
import { useEffect, useRef, type MutableRefObject } from "react";
import { Polygon, useMap } from "react-leaflet";
import type { LatLngTuple } from "./canvasGeometry";
import type { GlideControl } from "./canvasMotion";

export const ARRIVAL_PULSE_MS = 800;

/**
 * The pulse's style; the look is the stylesheet's. Its class and `interactive`
 * go on the Polygon itself: react-leaflet passes pathOptions to `setStyle`,
 * which ignores both.
 */
const PULSE_STYLE = {
  color: "#f4ead2",
  weight: 2,
  opacity: 0,
  fill: true,
  fillColor: "#f4ead2",
  fillOpacity: 0,
} as const;

/** DOM input on the map that means the user took over. */
const INPUT_EVENTS = ["pointerdown", "mousedown", "touchstart", "wheel", "keydown"] as const;

/** Calls `onArrive` when a glide lands (see above). */
export function ArrivalWatch({
  glide,
  onArrive,
}: {
  glide: MutableRefObject<GlideControl>;
  onArrive: () => void;
}) {
  const map = useMap();
  const onArriveRef = useRef(onArrive);
  useEffect(() => {
    onArriveRef.current = onArrive;
  });
  useEffect(() => {
    let inFlight = false;
    // Leaflet fires zoomstart and then movestart for one move, and ZoomHandoff
    // clears `flying` in between: the movestart that pairs a zoomstart keeps
    // the zoomstart's reading.
    let paired = false;
    const zoomStart = () => {
      inFlight = glide.current.flying;
      paired = true;
    };
    const moveStart = () => {
      if (paired) paired = false;
      else inFlight = glide.current.flying;
    };
    const end = () => {
      paired = false;
      if (!inFlight) return;
      inFlight = false;
      onArriveRef.current();
    };
    const drop = () => {
      inFlight = false;
    };
    map.on("zoomstart", zoomStart);
    map.on("movestart", moveStart);
    map.on("moveend", end);
    const el = map.getContainer();
    for (const ev of INPUT_EVENTS) el.addEventListener(ev, drop, { capture: true, passive: true });
    return () => {
      map.off("zoomstart", zoomStart);
      map.off("movestart", moveStart);
      map.off("moveend", end);
      for (const ev of INPUT_EVENTS) el.removeEventListener(ev, drop, { capture: true });
    };
  }, [map, glide]);
  return null;
}

/** The pulse itself: one outline per frame, gone after `ARRIVAL_PULSE_MS`. */
export function ArrivalPulse({
  outlines,
  onDone,
}: {
  outlines: LatLngTuple[][];
  onDone: () => void;
}) {
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  });
  useEffect(() => {
    const t = window.setTimeout(() => onDoneRef.current(), ARRIVAL_PULSE_MS);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <>
      {outlines.map((positions, i) => (
        <Polygon
          key={i}
          positions={positions}
          className="atlas-arrival-pulse"
          interactive={false}
          pathOptions={PULSE_STYLE}
        />
      ))}
    </>
  );
}
