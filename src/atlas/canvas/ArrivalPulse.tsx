/**
 * Q-05: arriving by a breadcrumb or Reset gives the frame you land on one soft
 * pulse (`.atlas-arrival-pulse` in src/index.css): the outline brightens,
 * widens and fades over `ARRIVAL_PULSE_MS`. In a map view that is the map's
 * own edge; on the ocean (the Ocean crumb, Reset there) the top-level maps the
 * fit lands on.
 *
 * Only the canvas's glide lands this way (`CanvasGlide`): `ArrivalWatch`
 * notes a move that starts while `GlideControl.flying` is set, and the zoomend
 * and moveend that land it are the arrival (a resize's lone moveend is not).
 * Every other move (a user zoom or pan, a wheel handoff, a settle, the cut
 * before a crumb's glide) starts with `flying` clear and drops the note, and
 * so does any user input on the map, so a glide stopped by a drag or a wheel
 * never pulses. Calm mode and the OS setting draw nothing, and turning one on
 * clears a pulse for good (AtlasCanvas).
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
    // A glide (flyTo, flyToBounds) always lands with zoomend and then moveend
    // (Leaflet's `_moveEnd(true)`). A resize mid-flight (`invalidateSize`,
    // KeepCanvasSized) fires moveend alone: that is not the landing.
    let landed = false;
    const zoomStart = () => {
      inFlight = glide.current.flying;
      paired = true;
      landed = false;
    };
    const moveStart = () => {
      if (paired) paired = false;
      else inFlight = glide.current.flying;
      landed = false;
    };
    const zoomEnd = () => {
      landed = inFlight;
    };
    const end = () => {
      paired = false;
      if (!inFlight || !landed) return;
      inFlight = false;
      landed = false;
      onArriveRef.current();
    };
    const drop = () => {
      inFlight = false;
      landed = false;
    };
    map.on("zoomstart", zoomStart);
    map.on("movestart", moveStart);
    map.on("zoomend", zoomEnd);
    map.on("moveend", end);
    const el = map.getContainer();
    for (const ev of INPUT_EVENTS) el.addEventListener(ev, drop, { capture: true, passive: true });
    return () => {
      map.off("zoomstart", zoomStart);
      map.off("movestart", moveStart);
      map.off("zoomend", zoomEnd);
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
