/** Hide area (E6): settings while an area is drawn, and what it takes with it. */
import { Button } from "@/components/ui/button";
import type { Point } from "@/atlas/content/schema";
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import { areaContents, type AreaContents, type MapItems } from "../model/areas";
import { allMaps } from "../model/commands";
import { soundName } from "../model/sound";
import { stillFound } from "../model/stillFound";
import type { Verdicts } from "../model/verdicts";
import { DrawByKeyboard, Group, Hint, Panel, TextField } from "./fields";

function names(
  set: SourceSet,
  notes: ReadonlyMap<string, EditorNote>,
  map: MapV2,
  c: AreaContents,
): string[] {
  const maps = new Map(allMaps(set).map(({ map: m }) => [m.id, m]));
  /** `on`: the map they are on, when it isn't the one looked at. */
  const itemsOf = (m: MapV2, items: MapItems, on = "") => ({
    pins: items.pins.map((i) => {
      const pin = m.pins![i];
      return `${pin.label ?? notes.get(pin.note)?.title ?? pin.note} (pin${on})`;
    }),
    others: [
      ...items.routes.map((id) => `${m.routes!.find((r) => r.id === id)!.name} (route${on})`),
      ...items.regions.map((id) => `${m.regions!.find((r) => r.id === id)!.name} (area${on})`),
      ...items.sounds.map(
        (id) =>
          `${soundName(
            m,
            m.sound!.find((s) => s.id === id)!,
          )} (sound${on})`,
      ),
    ],
  });
  const here = itemsOf(map, c);
  return [
    ...here.pins,
    ...c.maps.map((id) => `${maps.get(id)!.name} (map, with everything on it)`),
    ...here.others,
    ...c.further.flatMap((f) => {
      const m = maps.get(f.map)!;
      const { pins, others } = itemsOf(m, f, ` on ${m.name}`);
      return [...pins, ...others];
    }),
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
  /** What the campaigns it is hidden from see. */
  hides: readonly Verdicts[];
}) {
  const children = allMaps(set).map((m) => m.map);
  const contents = areaContents(map, children, area);
  const inside = names(set, notes, map, contents);
  const found = stillFound(set, map.id, contents.pins, hides, contents.further);
  return (
    <>
      {inside.length > 0 && (
        <Group title={hides.length > 0 ? "Hidden together with it" : "Inside it"}>
          <ul className="list-disc space-y-1 pl-4" aria-live="polite">
            {inside.map((n, i) => (
              <li key={`${i} ${n}`}>{n}</li>
            ))}
          </ul>
          <StillFound notes={notes} ids={found} />
        </Group>
      )}
      {hides.length > 0 && (
        <Hint>
          The map picture itself does not change: what is drawn there can still be seen. Use Fog to
          cover it.
        </Hint>
      )}
    </>
  );
}

/** Said where a place is hidden: its note is a thing of its own. */
export function StillFound({
  notes,
  ids,
}: {
  notes: ReadonlyMap<string, EditorNote>;
  ids: readonly string[];
}) {
  if (ids.length === 0) return null;
  return (
    <Hint>
      This hides pins, not notes. Players can still find by search or a link:{" "}
      <strong className="font-semibold">
        {ids.map((id) => notes.get(id)?.title ?? id).join(", ")}
      </strong>
      . Set such a note to DM only if they shouldn't read it.
    </Hint>
  );
}

export function DrawAreaPanel({
  set,
  notes,
  map,
  points,
  name,
  hiddenFrom,
  verdictsFor,
  onName,
  onNamed,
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
  verdictsFor: (campaign: string) => Verdicts;
  onName: (name: string) => boolean;
  /** Enter in the name's field. */
  onNamed: (name: string) => void;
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
      <DrawByKeyboard />
      <TextField label="Name" value={name} onCommit={onName} onEnter={onNamed} />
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
      <InsideList
        set={set}
        notes={notes}
        map={map}
        area={{ points }}
        hides={[...hiddenFrom].map(verdictsFor)}
      />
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
