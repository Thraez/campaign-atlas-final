/** Draw route (ADR-0006): settings and the running distance while the line is drawn. */
import { Button } from "@/components/ui/button";
import type { MapScale, Point } from "@/atlas/content/schema";
import type { RouteFields as Fields } from "../model/commands";
import { distanceText, hasScale, travelText } from "../model/scale";
import { Hint, Panel } from "./fields";
import { RouteFields } from "./RouteFields";

export function RouteLength({
  points,
  scale,
  speed,
}: {
  points: Point[];
  scale: MapScale;
  speed: number | undefined;
}) {
  const time = travelText(points, scale, speed);
  return (
    <div>
      <p className="text-lg tabular-nums" aria-live="polite">
        {distanceText(points, scale)}
        {time && <span className="text-muted-foreground">, {time}</span>}
      </p>
      {!hasScale(scale) && (
        <Hint>
          This map has no scale yet. Set its width in the map's settings to get distances.
        </Hint>
      )}
    </div>
  );
}

export function DrawRoutePanel({
  mapName,
  scale,
  points,
  fields,
  onFields,
  onUndoPoint,
  onFinish,
  onNamed,
  onClose,
}: {
  mapName: string;
  scale: MapScale;
  points: Point[];
  fields: Fields;
  onFields: (patch: Partial<Fields>) => boolean;
  onUndoPoint: () => void;
  onFinish: () => void;
  /** Enter in the name's field. */
  onNamed: (name: string) => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Draw route" onClose={onClose}>
      <Hint>
        Click along the way on {mapName}, or on a pin to stop there. Double-click or press Enter to
        finish, Esc to cancel.
      </Hint>
      <RouteLength points={points} scale={scale} speed={fields.speed} />
      <RouteFields fields={fields} unit={scale.unitLabel} onChange={onFields} onNamed={onNamed} />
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
