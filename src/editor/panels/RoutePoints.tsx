/** A route's points and stops as a list, and the DM's own words about it (R-71). */
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Point } from "@/atlas/content/schema";
import type { MapV2, RouteV2 } from "@/atlas/content/schemaV2";
import type { RouteEdits } from "../canvas/RouteItem";
import { stopsOf } from "../model/mapEdits";
import { routePoints } from "../model/routePoints";
import { Field, Group, Hint, SELECT } from "./fields";
import { PUBLIC_NOTE } from "./noteUi";

const FREE = "";

export function RoutePoints({
  map,
  route,
  pinName,
  edits,
}: {
  map: MapV2;
  route: RouteV2;
  pinName: (index: number) => string;
  edits: RouteEdits;
}) {
  const stops = stopsOf(map);
  const places = route.waypoints.map(
    (w) => routePoints(map, { ...route, waypoints: [w] })[0] as Point | undefined,
  );
  const count = route.waypoints.filter((w) => !Array.isArray(w)).length;
  const last = route.waypoints.length - 1;
  return (
    <Group title="Points and stops">
      <Hint>
        On the map, drag a point to move it, or onto a pin to make the route stop there. Drag a
        small dot to add a point, and right-click a point to remove it.
      </Hint>
      <details>
        <summary className="cursor-pointer rounded py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {route.waypoints.length} points,{" "}
          {count === 0 ? "no stops" : count === 1 ? "1 of them a stop" : `${count} of them stops`}
        </summary>
        <ol className="mt-2 space-y-1">
          {route.waypoints.map((w, i) => {
            const stop = Array.isArray(w) ? FREE : w.entityId;
            const where = i === 0 ? "Start" : i === last ? "End" : `Point ${i + 1}`;
            const [here, next] = [places[i], places[i + 1]];
            return (
              <li key={i} className="flex items-center gap-1">
                <span className="w-14 shrink-0 text-xs text-muted-foreground">{where}</span>
                <select
                  aria-label={`${where}: where it stops`}
                  className={`${SELECT} min-w-0`}
                  value={stop}
                  onChange={(e) => {
                    const note = e.target.value;
                    if (note) edits.set(route.id, i, { entityId: note });
                    else if (here) edits.set(route.id, i, here);
                  }}
                >
                  <option value={FREE}>No stop</option>
                  {stop && !stops.some((s) => s.note === stop) && (
                    <option value={stop}>{stop} (no pin here)</option>
                  )}
                  {stops.map((s) => (
                    <option key={s.note} value={s.note}>
                      {pinName(s.index)}
                    </option>
                  ))}
                </select>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  disabled={!here || !next}
                  aria-label={`Add a point after ${where}`}
                  title="Add a point after this one"
                  onClick={() =>
                    here &&
                    next &&
                    edits.insert(route.id, i, [(here[0] + next[0]) / 2, (here[1] + next[1]) / 2])
                  }
                >
                  <Plus />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  disabled={last < 2}
                  aria-label={`Remove ${where}`}
                  title="Remove this point"
                  onClick={() => edits.remove(route.id, i)}
                >
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ol>
      </details>
    </Group>
  );
}

export function RouteWords({
  value,
  isPublic,
  onCommit,
}: {
  value: string;
  isPublic: boolean;
  onCommit: (v: string) => boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Field label="Your own notes about it">
        {(id) => (
          <Textarea
            id={id}
            rows={3}
            value={draft ?? value}
            placeholder="Who watches the road, what happens at night"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              if (draft !== null && draft !== value) onCommit(draft);
              setDraft(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              setDraft(null);
            }}
          />
        )}
      </Field>
      <Hint>This is never put on the players' site.{isPublic && ` ${PUBLIC_NOTE}`}</Hint>
    </div>
  );
}
