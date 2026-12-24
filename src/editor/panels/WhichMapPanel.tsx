/** A task that works on one map, picked on the ocean: which map? */
import type { MapV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { Button } from "@/components/ui/button";
import { Group, Hint, Panel } from "./fields";

export function WhichMapPanel({
  title,
  set,
  onOpen,
  onAddMap,
  onClose,
}: {
  /** The task's own name. */
  title: string;
  set: SourceSet;
  onOpen: (mapId: string) => void;
  onAddMap: () => void;
  onClose: () => void;
}) {
  return (
    <Panel title={title} onClose={onClose}>
      <WhichMap set={set} onOpen={onOpen} onAddMap={onAddMap} />
    </Panel>
  );
}

/** Every map, inside the one it sits in. */
export function WhichMap({
  set,
  onOpen,
  onAddMap,
}: {
  set: SourceSet;
  onOpen: (mapId: string) => void;
  onAddMap: () => void;
}) {
  const worlds = set.atlas.worlds.flatMap((id) => set.worlds.get(id) ?? []);
  if (worlds.every((w) => w.maps.length === 0)) {
    return (
      <>
        <Hint>This needs a map, and there is none yet.</Hint>
        <Button onClick={onAddMap}>Add map</Button>
      </>
    );
  }
  const branch = (maps: MapV2[], parent: string | undefined) => {
    const inside = maps.filter((m) => m.parent === parent);
    if (inside.length === 0) return null;
    return (
      <ul className={parent === undefined ? "" : "ml-3 border-l pl-2"}>
        {inside.map((m) => (
          <li key={m.id}>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start px-2"
              onClick={() => onOpen(m.id)}
            >
              <span className="truncate">{m.name}</span>
            </Button>
            {branch(maps, m.id)}
          </li>
        ))}
      </ul>
    );
  };
  return (
    <>
      <div className="space-y-1">
        <p className="font-medium">On which map?</p>
        <Hint>Choose it here, or click it on the ocean.</Hint>
      </div>
      {worlds.map(
        (w) =>
          w.maps.length > 0 && (
            <Group key={w.world.id} title={w.world.name}>
              {branch(w.maps, undefined)}
            </Group>
          ),
      )}
    </>
  );
}
