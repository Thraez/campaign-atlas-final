import L from "leaflet";
import "./mapTools.css";

const icon = (cls: string, size: number) =>
  L.divIcon({ className: `editor-handle ${cls}`, iconSize: [size, size] });

export const CORNER_ICON = icon("editor-handle--corner", 14);
export const TURN_ICON = icon("editor-handle--turn", 18);
export const POINT_ICON = icon("editor-handle--point", 14);
export const TARGET_ICON = icon("editor-handle--target", 16);
export const MIDPOINT_ICON = icon("editor-handle--middle", 10);
/** Moves a whole area. */
export const MOVE_ICON = L.divIcon({
  className: "editor-handle editor-handle--move",
  iconSize: [26, 26],
  html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/></svg>',
});
/** Round the point where a route stops at a pin. */
export const STOP_ICON = icon("editor-handle--stop", 16);
