/** Draw route (ADR-0006): settings and the running distance while the line is drawn. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { MapScale, Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { RouteFields as Fields } from "../model/commands";
import { distanceText, hasScale, travelText } from "../model/scale";
import { DrawByKeyboard, Hint, Panel } from "./fields";
import { MapWidth } from "./MapWidth";
import { RouteFields } from "./RouteFields";

export function RouteLength({
  points,
  map,
  speed,
  onScale,
}: {
  points: Point[];
  map: Pick<MapV2, "width" | "scale">;
  speed: number | undefined;
  onScale: (label: string, scale: MapScale) => boolean;
}) {
  const { scale } = map;
  const time = travelText(points, scale, speed);
  // Once asked for, the width stays: the unit can still be corrected, and the button
  // the mouse is on when the field is left does not move away from under it.
  const [asked, setAsked] = useState(false);
  if (!asked && !hasScale(scale)) setAsked(true);
  const distance = hasScale(scale) ? (
    <p className="text-lg tabular-nums" aria-live="polite">
      {distanceText(points, scale)}
      {time && <span className="text-muted-foreground">, {time}</span>}
    </p>
  ) : (
    <p className="text-lg">No distance yet.</p>
  );
  if (asked) {
    return (
      <div className="space-y-2">
        {distance}
        <Hint>Say how wide the whole map is to get distances and travel times.</Hint>
        <MapWidth map={map} onScale={onScale} />
      </div>
    );
  }
  return (
    <div>
      {distance}
      {!speed && <Hint>Type a speed to get the time.</Hint>}
    </div>
  );
}

export function DrawRoutePanel({
  map,
  points,
  fields,
  onFields,
  onScale,
  onUndoPoint,
  onFinish,
  onNamed,
  onClose,
}: {
  map: Pick<MapV2, "name" | "width" | "scale">;
  points: Point[];
  fields: Fields;
  onFields: (patch: Partial<Fields>) => boolean;
  /** Set how wide the map is. The line stays. */
  onScale: (label: string, scale: MapScale) => boolean;
  onUndoPoint: () => void;
  onFinish: () => void;
  /** Enter in the name's field. */
  onNamed: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Draw route" onClose={onClose}>
      <Hint>
        Click along the way on {map.name}, or on a pin to stop there. Double-click or press Enter to
        finish, Esc to cancel.
      </Hint>
      <DrawByKeyboard />
      <RouteLength points={points} map={map} speed={fields.speed} onScale={onScale} />
      <RouteFields
        fields={fields}
        unit={map.scale.unitLabel}
        onChange={onFields}
        onNamed={onNamed}
      />
      <div className="flex gap-2">
        <Button className="flex-1" disabled={points.length < 2} onClick={onFinish}>
          Finish route
        </Button>
        <Button variant="secondary" disabled={points.length === 0} onClick={onUndoPoint}>
          Remove last point
        </Button>
      </div>
    </Panel>
  );
}
