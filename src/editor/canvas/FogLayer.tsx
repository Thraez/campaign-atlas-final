/** A campaign's fog on the map in view, and the brush that paints it (E7). */
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, Polygon, Polyline, useMap, useMapEvents } from "react-leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { CampaignMapV2 } from "@/atlas/content/schemaV2";
import { litRings } from "../model/fog";
import { useWindowDrag } from "./useWindowDrag";

interface Size {
  width: number;
  height: number;
}

export function FogView({
  size,
  fog,
  opacity,
}: {
  size: Size;
  fog: CampaignMapV2;
  opacity: number;
}) {
  const positions = useMemo(() => {
    const edge: Point[] = [
      [0, 0],
      [size.width, 0],
      [size.width, size.height],
      [0, size.height],
    ];
    return [edge, ...litRings(fog, size)].map((r) => r.map((p) => toLatLng(size.height, p)));
  }, [fog, size]);
  return (
    <Polygon
      positions={positions}
      interactive={false}
      pathOptions={{
        fillRule: "evenodd",
        fillColor: "#0b1620",
        fillOpacity: opacity,
        color: "#d9e4ec",
        weight: 1,
        opacity: 0.7,
      }}
    />
  );
}

export function FogBrush({
  size,
  radius,
  covers,
  onStroke,
}: {
  size: Size;
  /** In map pixels. */
  radius: number;
  covers: boolean;
  onStroke: (points: Point[]) => void;
}) {
  const map = useMap();
  const drag = useWindowDrag(size.height);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [stroke, setStroke] = useState<Point[]>([]);
  const [zoom, setZoom] = useState(map.getZoom());
  // Space held: drag moves the map, as it does without the brush.
  const panning = useRef(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const down = e.type === "keydown";
      // Over the map Space is ours, even while the last button pressed still
      // has the focus: it would be pressed again.
      const typing =
        e.target instanceof HTMLElement &&
        e.target.closest("input:not([type=range]), select, textarea");
      if (down && (typing || !map.getContainer().matches(":hover"))) return;
      if (down || panning.current) e.preventDefault();
      panning.current = down;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
    };
  }, [map]);

  useMapEvents({
    zoom: () => setZoom(map.getZoom()),
    mousemove: (e) => setPointer(fromLatLng(size.height, e.latlng)),
    mouseout: () => setPointer(null),
    mousedown: (e) => {
      if (panning.current) return;
      const points = [fromLatLng(size.height, e.latlng)];
      setStroke(points);
      drag(
        e,
        (p) => {
          points.push(p);
          setStroke([...points]);
          setPointer(p);
        },
        () => {
          setStroke([]);
          onStroke(points);
        },
      );
    },
  });

  const color = covers ? "#0b1620" : "#f4ead2";
  const at = (p: Point) => toLatLng(size.height, p);
  return (
    <>
      {stroke.length > 0 && (
        <Polyline
          positions={(stroke.length === 1 ? [stroke[0], stroke[0]] : stroke).map(at)}
          interactive={false}
          pathOptions={{
            color,
            weight: radius * 2 * map.getZoomScale(zoom, 0),
            opacity: 0.5,
            lineCap: "round",
            lineJoin: "round",
          }}
        />
      )}
      {pointer && (
        <Circle
          center={at(pointer)}
          radius={radius}
          interactive={false}
          pathOptions={{ color: "#f4ead2", weight: 1.5, fillColor: color, fillOpacity: 0.15 }}
        />
      )}
    </>
  );
}
