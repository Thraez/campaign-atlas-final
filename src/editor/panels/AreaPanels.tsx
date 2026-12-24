/** Hide area (E6): settings while an area is drawn, and what it takes with it. */
import { Button } from "@/components/ui/button";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { areaContents, type AreaContents } from "../model/areas";
import { allMaps } from "../model/commands";
import { soundName } from "../model/sound";
import { Group, Hint, Panel, TextField } from "./fields";

function names(
  set: SourceSet,
  notes: ReadonlyMap<string, EditorNote>,
  map: MapV2,
  c: AreaContents,
): string[] {
  const maps = new Map(allMaps(set).map(({ map: m }) => [m.id, m.name]));
  return [
    ...c.pins.map((i) => {
      const pin = map.pins![i];
      return `${pin.label ?? notes.get(pin.note)?.title ?? pin.note} (pin)`;
    }),
    ...c.maps.map((id) => `${maps.get(id)} (map, with everything on it)`),
    ...c.routes.map((id) => `${map.routes!.find((r) => r.id === id)!.name} (route)`),
    ...c.regions.map((id) => `${map.regions!.find((r) => r.id === id)!.name} (area)`),
    ...c.sounds.map((id) => `${soundName(map.sound!.find((s) => s.id === id)!)} (sound)`),
  ];
}

export function InsideList({
  set,
  notes,
  map,
  area,
  hides,
}: {
  set: SourceSet;
  notes: ReadonlyMap<string, EditorNote>;
  map: MapV2;
  area: { id?: string; points: readonly Point[] };
  /** Whether it is hidden from any campaign. */
  hides: boolean;
}) {
  const children = allMaps(set).map((m) => m.map);
  const inside = names(set, notes, map, areaContents(map, children, area));
  return (
    <>
      {inside.length > 0 && (
        <Group title={hides ? "Hidden together with it" : "Inside it"}>
          <ul className="list-disc space-y-1 pl-4" aria-live="polite">
            {inside.map((n, i) => (
              <li key={`${i} ${n}`}>{n}</li>
            ))}
          </ul>
          {hides && (
            <Hint>
              This hides the pins, not the notes: players can still find a note by search or a link.
            </Hint>
          )}
        </Group>
      )}
      {hides && (
        <Hint>
          The map picture itself does not change: what is drawn there can still be seen. Use Fog to
          cover it.
        </Hint>
      )}
    </>
  );
}

export function DrawAreaPanel({
  set,
  notes,
  map,
  points,
  name,
  hiddenFrom,
  onName,
  onHiddenFrom,
  onUndoPoint,
  onFinish,
  onClose,
}: {
  set: SourceSet;
  notes: ReadonlyMap<string, EditorNote>;
  map: MapV2;
  points: Point[];
  name: string;
  hiddenFrom: ReadonlySet<string>;
  onName: (name: string) => boolean;
  onHiddenFrom: (campaigns: Set<string>) => void;
  onUndoPoint: () => void;
  onFinish: () => void;
  onClose: () => void;
}) {
  return (
    <Panel title="Hide area" onClose={onClose}>
      <Hint>
        Click around the area on {map.name}. Click the first point again, double-click or press
        Enter to finish; Esc cancels.
      </Hint>
      <TextField label="Name" value={name} onCommit={onName} />
      <Group title="Hidden from">
        {set.atlas.campaigns.map((id) => (
          <label key={id} className="flex items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
              checked={hiddenFrom.has(id)}
              onChange={(e) => {
                const next = new Set(hiddenFrom);
                if (e.target.checked) next.add(id);
                else next.delete(id);
                onHiddenFrom(next);
              }}
            />
            {set.campaigns.get(id)?.name ?? id}
          </label>
        ))}
        <Hint>
          A campaign that isn't ticked sees the area on the map, with its name, and everything in
          it.
        </Hint>
      </Group>
      <InsideList set={set} notes={notes} map={map} area={{ points }} hides={hiddenFrom.size > 0} />
      <div className="flex gap-2">
        <Button className="flex-1" disabled={points.length < 3} onClick={onFinish}>
          Finish area
        </Button>
        <Button variant="secondary" disabled={points.length === 0} onClick={onUndoPoint}>
          Remove last point
        </Button>
      </div>
    </Panel>
  );
}
