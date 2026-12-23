/** A world's own settings (R-66): its name, water, calendar and credits. */
import { useState } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { WorldCalendar } from "@/atlas/content/schema";
import type { WorldFileV2 } from "@/atlas/content/schemaV2";
import { DEFAULT_WATER } from "@/atlas/ocean/resolveWater";
import type { Command } from "../model/commands";
import { renameWorld, setAssetCredit, setCalendar, setCredits, setWater } from "../model/world";
import { useWorldFiles } from "../useWorldFiles";
import {
  CheckField,
  ColorField,
  Group,
  Hint,
  NumberField,
  Panel,
  Problem,
  RangeField,
  TextField,
} from "./fields";

type Run = (label: string, c: Command) => boolean;

export function WorldPanel({
  world,
  run,
  onKeys,
  onClose,
}: {
  world: WorldFileV2;
  run: Run;
  /** Open this world's player keys. */
  onKeys: () => void;
  onClose: () => void;
}) {
  const { id, name } = world.world;
  const water = world.water ?? {};
  const moving = water.enabled !== false;
  return (
    <Panel title={`World: ${name}`} onClose={onClose}>
      <TextField
        label="Name"
        value={name}
        onCommit={(v) => run("Rename world", renameWorld(id, v))}
      />
      <Button variant="secondary" size="sm" className="w-full" onClick={onKeys}>
        <KeyRound /> Player keys
      </Button>
      <Group title="Water around its maps">
        <CheckField
          label="The water moves"
          checked={moving}
          onChange={(enabled) => run("Change the water", setWater(id, { enabled }))}
        />
        {moving && (
          <>
            <RangeField
              label="Waves"
              value={water.intensity ?? DEFAULT_WATER.intensity}
              onCommit={(intensity) => run("Change the water", setWater(id, { intensity }))}
            />
            <RangeField
              label="Speed"
              value={water.speed ?? DEFAULT_WATER.speed}
              onCommit={(speed) => run("Change the water", setWater(id, { speed }))}
            />
            <ColorField
              label="Colour of the wave tops"
              value={water.crestColor}
              fallback="#9fc3d3"
              onCommit={(crestColor) => run("Change the water", setWater(id, { crestColor }))}
            />
          </>
        )}
        <Hint>The colour of the water itself is set on each map.</Hint>
      </Group>
      <Calendar key={id} world={id} calendar={world.calendar} run={run} />
      <Credits key={`credits ${id}`} world={world} run={run} />
    </Panel>
  );
}

function Calendar({
  world,
  calendar = { months: [] },
  run,
}: {
  world: string;
  calendar?: WorldCalendar;
  run: Run;
}) {
  const { months } = calendar;
  const change = (patch: Partial<WorldCalendar>) =>
    run("Change the calendar", setCalendar(world, { ...calendar, ...patch }));
  const setMonth = (i: number, patch: Partial<WorldCalendar["months"][number]>) =>
    change({ months: months.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const days = months.reduce((sum, m) => sum + m.days, 0);
  return (
    <Group title="Calendar">
      <Hint>
        With named months, the timeline reads "3 Longnight, 612 AS" and not "612, month 6, day 3".
      </Hint>
      <TextField
        label="What years are counted from"
        placeholder="AS"
        value={calendar.epochName ?? ""}
        onCommit={(epochName) => change({ epochName })}
      />
      <TextField
        label="Name of the calendar"
        placeholder="Not set"
        value={calendar.name ?? ""}
        onCommit={(name) => change({ name })}
      />
      <ol className="space-y-3">
        {months.map((m, i) => (
          <li key={i} className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <TextField
                label={`Month ${i + 1}`}
                value={m.name}
                onCommit={(name) => setMonth(i, { name: name.trim() })}
              />
            </div>
            <div className="w-16">
              <NumberField
                label="Days"
                value={m.days}
                onCommit={(d) => d !== undefined && setMonth(i, { days: d })}
              />
            </div>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label={`Remove ${m.name}`}
              title={`Remove ${m.name}`}
              onClick={() => change({ months: months.filter((_, j) => j !== i) })}
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ol>
      {months.length > 0 && (
        <Hint>
          {months.length === 1 ? "1 month" : `${months.length} months`}, {days} days in a year. A
          date in a note counts months by their number, so removing one shifts those after it.
        </Hint>
      )}
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() =>
          change({
            months: [
              ...months,
              { name: `Month ${months.length + 1}`, days: months.at(-1)?.days ?? 30 },
            ],
          })
        }
      >
        <Plus /> Add a month
      </Button>
    </Group>
  );
}

const CREDITS_SHOWN = 30;

function Credits({ world, run }: { world: WorldFileV2; run: Run }) {
  const { id } = world.world;
  const [open, setOpen] = useState(false);
  return (
    <Group title="Credits">
      <CheckField
        label="Show the credit on a picture"
        checked={world.credits?.badges !== false}
        onChange={(badges) => run("Change the credits", setCredits(id, { badges }))}
      />
      <CheckField
        label="A page with every credit"
        checked={world.credits?.page !== false}
        onChange={(page) => run("Change the credits", setCredits(id, { page }))}
      />
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Close the list of pictures" : "Credit each picture"}
      </Button>
      {open && <AssetCredits world={world} run={run} />}
    </Group>
  );
}

function AssetCredits({ world, run }: { world: WorldFileV2; run: Run }) {
  const { id } = world.world;
  const { files, problem } = useWorldFiles(id);
  const [query, setQuery] = useState("");
  const [bareOnly, setBareOnly] = useState(false);
  const credits = world.assetCredits ?? {};
  const all = [
    ...new Set([
      ...(files?.images ?? []),
      ...world.maps.flatMap((m) => m.layers.map((l) => l.src)),
      ...Object.keys(credits),
    ]),
  ].sort();
  const found = all.filter(
    (src) =>
      src.toLowerCase().includes(query.trim().toLowerCase()) && !(bareOnly && credits[src]?.credit),
  );
  const usedBy = (src: string) =>
    world.maps.filter((m) => m.layers.some((l) => l.src === src)).map((m) => m.name);
  return (
    <div className="space-y-3">
      {problem && <Problem>{problem}</Problem>}
      <Input
        className="h-9"
        aria-label="Find a picture"
        placeholder="Find a picture"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <CheckField label="Only those with no credit" checked={bareOnly} onChange={setBareOnly} />
      <ul className="space-y-4">
        {found.slice(0, CREDITS_SHOWN).map((src) => {
          const maps = usedBy(src);
          return (
            <li key={src} className="space-y-1">
              <TextField
                label={src.replace(/^images\//, "") + (maps.length ? ` (${maps.join(", ")})` : "")}
                placeholder="Art by"
                value={credits[src]?.credit ?? ""}
                onCommit={(credit) => run("Credit a picture", setAssetCredit(id, src, { credit }))}
              />
              {credits[src] && (
                <CheckField
                  label="Show it to players"
                  checked={credits[src].enabled}
                  onChange={(enabled) =>
                    run("Credit a picture", setAssetCredit(id, src, { enabled }))
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {found.length === 0 && <Hint>No picture matches.</Hint>}
      {found.length > CREDITS_SHOWN && (
        <Hint>{found.length - CREDITS_SHOWN} more. Type to narrow the list.</Hint>
      )}
      <Hint>Only the credits of pictures your players get are published.</Hint>
    </div>
  );
}
