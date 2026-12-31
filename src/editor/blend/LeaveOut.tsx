/** Drawing a shape to leave out of a blended picture: a title, a legend, a compass (R-122). */
import { Polygon } from "react-leaflet";
import { Button } from "@/components/ui/button";
import { toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { LayerV2 } from "@/atlas/content/schemaV2";
import { DrawPointsLayer } from "../canvas/ToolLayers";
import { leftOutShapes } from "../model/blend";
import { DrawByKeyboard, Hint, Panel } from "../panels/fields";

const COLOR = "#f4ead2";
const DONE = { color: COLOR, weight: 2, dashArray: "4 4", fillColor: COLOR, fillOpacity: 0.35 };

/** The shape being drawn, and those left out already. */
export function DrawLeaveOut({
  layer,
  size,
  points,
  onPoints,
  onFinish,
}: {
  layer: LayerV2;
  size: { width: number; height: number };
  points: Point[];
  onPoints: (p: Point[]) => void;
  onFinish: () => void;
}) {
  return (
    <>
      {leftOutShapes(layer).map((shape, i) => (
        <Polygon
          key={i}
          positions={shape.map((p) => toLatLng(size.height, p))}
          interactive={false}
          pathOptions={DONE}
        />
      ))}
      <DrawPointsLayer
        size={size}
        points={points}
        color={COLOR}
        closed
        onPoints={onPoints}
        onFinish={onFinish}
      />
    </>
  );
}

export function LeaveOutPanel({
  points,
  onUndoPoint,
  onFinish,
  onClose,
}: {
  points: Point[];
  onUndoPoint: () => void;
  onFinish: () => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Leave a shape out" onClose={onClose}>
      <Hint>
        You see the whole picture while you draw. Click around the title, legend or compass. Click
        the first point again, double-click or press Enter to finish; Esc cancels.
      </Hint>
      <DrawByKeyboard />
      <div className="flex gap-2">
        <Button className="flex-1" disabled={points.length < 3} onClick={onFinish}>
          Leave it out
        </Button>
        <Button variant="secondary" disabled={points.length === 0} onClick={onUndoPoint}>
          Remove last point
        </Button>
      </div>
    </Panel>
  );
}
