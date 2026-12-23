/**
 * The map being aligned (ADR-0006, E4 and E5), see-through over what it sits
 * on: drag it to move, a corner to scale (Shift frees the proportions of a
 * frame, Alt scales from the centre), the top handle to turn (15 degree steps; Alt frees it). Each drag
 * reports once, when it ends. The canvas leaves the map out while this is on.
 *
 * `mode` "draw" draws a new rectangle instead; "match" collects two pairs of
 * points: a place on the map, then where it belongs.
 */
import { useEffect, useRef, useState } from "react";
import { Marker, Polygon, Polyline, SVGOverlay, useMapEvents } from "react-leaflet";
import { fromLatLng, toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import {
  corners,
  dragCorner,
  drawnRect,
  matchPoints,
  moveBy,
  turnHandle,
  turnTo,
  type Rect,
} from "../model/rect";
import { CORNER_ICON, POINT_ICON, TARGET_ICON, TURN_ICON } from "./handleIcon";
import { useWindowDrag } from "./useWindowDrag";

export type AlignMode = "drag" | "draw" | "match";

const HANDLE_GAP_PX = 28;

export function AlignLayer({
  map,
  imageUrl,
  rect: saved,
  view,
  mode,
  opacity,
  mayStretch,
  mayTurn = true,
  onChange,
  onModeDone,
  onMatchStep,
}: {
  map: MapV2;
  imageUrl: (src: string) => string;
  rect: Rect;
  view: { width: number; height: number };
  mode: AlignMode;
  opacity: number;
  /** A frame may lose its map's proportions (Shift); an ocean placement can't. */
  mayStretch: boolean;
  /** A picture on a map can't be turned: the viewer draws it straight. */
  mayTurn?: boolean;
  onChange: (r: Rect) => void;
  onModeDone: () => void;
  onMatchStep: (n: number) => void;
}) {
  const [draft, setDraft] = useState<Rect | null>(null);
  const latest = useRef<Rect>(saved);
  const [points, setPoints] = useState<Point[]>([]);
  const drag = useWindowDrag(view.height);
  const at = (p: Point) => toLatLng(view.height, p);
  const rect = draft ?? saved;

  useEffect(() => {
    setPoints([]);
  }, [mode]);

  const leaflet = useMapEvents({
    zoomend: () => setZoom(leaflet.getZoom()),
    mousedown: (e) => {
      if (mode !== "draw") return;
      const from = fromLatLng(view.height, e.latlng);
      drag(
        e,
        (to) => show(drawnRect(from, to, map.width / map.height)),
        (moved) => {
          finish(moved && latest.current.width > 0.5);
          if (moved) onModeDone();
        },
      );
    },
    click: (e) => {
      if (mode !== "match") return;
      const next = [...points, fromLatLng(view.height, e.latlng)];
      if (next.length < 4) {
        setPoints(next);
        onMatchStep(next.length);
        return;
      }
      const r = matchPoints(saved, next[0], next[1], next[2], next[3]);
      setPoints([]);
      onMatchStep(0);
      if (r) onChange(r);
      onModeDone();
    },
  });
  const [zoom, setZoom] = useState(() => leaflet.getZoom());

  const show = (r: Rect) => {
    latest.current = r;
    setDraft(r);
  };
  const finish = (changed: boolean) => {
    setDraft(null);
    if (changed) onChange(latest.current);
  };

  const cs = corners(rect);
  const turn = turnHandle(rect, HANDLE_GAP_PX / 2 ** zoom);
  const top: Point = [(cs[0][0] + cs[1][0]) / 2, (cs[0][1] + cs[1][1]) / 2];
  const busy = mode !== "drag";
  const c: Point = [rect.x + rect.width / 2, rect.y + rect.height / 2];

  return (
    <>
      <SVGOverlay
        bounds={[at([0, view.height]), at([view.width, 0])]}
        attributes={{
          viewBox: `0 0 ${view.width} ${view.height}`,
          preserveAspectRatio: "none",
          overflow: "visible",
          "data-align-map": map.id,
        }}
        interactive={false}
      >
        <g transform={`rotate(${rect.rotation} ${c[0]} ${c[1]})`} opacity={opacity}>
          <svg
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.height}
            viewBox={`0 0 ${map.width} ${map.height}`}
            preserveAspectRatio="none"
          >
            {map.layers.map((l) => (
              <image
                key={l.id}
                href={imageUrl(l.src)}
                x={l.x}
                y={l.y}
                width={l.width}
                height={l.height}
                opacity={l.opacity ?? 1}
                preserveAspectRatio="none"
              />
            ))}
          </svg>
        </g>
      </SVGOverlay>
      <Polygon
        key={busy ? "still" : "drag"}
        positions={cs.map(at)}
        interactive={!busy}
        className="editor-align-body"
        pathOptions={{ color: "#f5a93b", weight: 2, fillOpacity: 0 }}
        eventHandlers={{
          mousedown: (e) => {
            const from = fromLatLng(view.height, e.latlng);
            drag(e, (to) => show(moveBy(saved, to[0] - from[0], to[1] - from[1])), finish);
          },
        }}
      />
      {!busy && (
        <>
          {mayTurn && (
            <>
              <Polyline
                positions={[at(top), at(turn)]}
                interactive={false}
                pathOptions={{ color: "#f5a93b", weight: 2 }}
              />
              <Marker
                position={at(turn)}
                icon={TURN_ICON}
                title="Turn"
                keyboard={false}
                eventHandlers={{
                  mousedown: (e) => drag(e, (to, m) => show(turnTo(saved, to, !m.altKey)), finish),
                }}
              />
            </>
          )}
          {cs.map((p, i) => (
            <Marker
              key={i}
              position={at(p)}
              icon={CORNER_ICON}
              title="Scale"
              keyboard={false}
              eventHandlers={{
                mousedown: (e) =>
                  drag(
                    e,
                    (to, m) =>
                      show(dragCorner(saved, i, to, !(mayStretch && m.shiftKey), m.altKey)),
                    finish,
                  ),
              }}
            />
          ))}
        </>
      )}
      {points.map((p, i) => (
        <Marker
          key={i}
          position={at(p)}
          icon={i % 2 ? TARGET_ICON : POINT_ICON}
          interactive={false}
          keyboard={false}
        />
      ))}
      {points.length >= 2 && (
        <Polyline
          positions={[at(points[0]), at(points[1])]}
          interactive={false}
          pathOptions={{ color: "#f5a93b", weight: 2, dashArray: "4 4" }}
        />
      )}
    </>
  );
}
