/** Clicking on the sea of a blended picture, for when its colour isn't found right (R-122). */
import { Marker } from "react-leaflet";
import { Button } from "@/components/ui/button";
import { toLatLng } from "@/atlas/canvas/canvasGeometry";
import type { Point } from "@/atlas/content/schema";
import type { LayerV2 } from "@/atlas/content/schemaV2";
import { POINT_ICON } from "../canvas/handleIcon";
import { ClickLayer } from "../canvas/ToolLayers";
import { seaClicks } from "../model/blend";
import { Hint, Panel } from "../panels/fields";

export function ClickSea({
  layer,
  size,
  onPick,
}: {
  layer: LayerV2;
  size: { width: number; height: number };
  onPick: (p: Point) => void;
}) {
  return (
    <>
      {seaClicks(layer).map((p, i) => (
        <Marker
          key={i}
          position={toLatLng(size.height, p)}
          icon={POINT_ICON}
          interactive={false}
          keyboard={false}
        />
      ))}
      <ClickLayer size={size} onPick={onPick} />
    </>
  );
}

export function ClickSeaPanel({ layer, onClose }: { layer: LayerV2; onClose: () => void }) {
  const count = layer.blend?.sea?.length ?? 0;
  return (
    <Panel title="Click on the sea" onClose={onClose}>
      <Hint>
        You see the whole picture while you click. Click on the open sea first, then on any other
        water that was cut out like land. Undo takes the last click back.
      </Hint>
      <p role="status" className="text-xs text-muted-foreground">
        {count === 0 ? "No clicks yet." : count === 1 ? "1 click." : `${count} clicks.`}
      </p>
      <Button className="w-full" onClick={onClose}>
        Done
      </Button>
    </Panel>
  );
}
