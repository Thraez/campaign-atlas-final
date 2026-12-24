/** Shows on the map which thing a list points at. */
import { CircleMarker, Polygon, Polyline } from "react-leaflet";
import { toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";

export interface Mark {
  points: Point[];
  /** A line, not a shape. */
  open?: boolean;
}

const LOOK = { color: "#ffffff", weight: 3, fillColor: "#ffffff", fillOpacity: 0.2 };

export function MarkedShape({ height, mark }: { height: number; mark: Mark }) {
  const at = mark.points.map((p) => toLatLng(height, p));
  if (at.length === 0) return null;
  if (at.length === 1) {
    return <CircleMarker center={at[0]} radius={20} interactive={false} pathOptions={LOOK} />;
  }
  if (mark.open) return <Polyline positions={at} interactive={false} pathOptions={LOOK} />;
  return <Polygon positions={at} interactive={false} pathOptions={LOOK} />;
}
