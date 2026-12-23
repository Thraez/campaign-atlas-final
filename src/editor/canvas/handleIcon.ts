import L from "leaflet";

const icon = (cls: string, size: number) =>
  L.divIcon({ className: `editor-handle ${cls}`, iconSize: [size, size] });

export const CORNER_ICON = icon("editor-handle--corner", 14);
export const TURN_ICON = icon("editor-handle--turn", 18);
export const POINT_ICON = icon("editor-handle--point", 14);
export const TARGET_ICON = icon("editor-handle--target", 16);
export const MIDPOINT_ICON = icon("editor-handle--middle", 10);
