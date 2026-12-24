/** A world's own settings (R-66): its name, water, calendar and credits. */
import { useEffect, useRef } from "react";
import { Images, KeyRound, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WorldCalendar } from "@/atlas/content/schema";
import type { WorldFileV2 } from "@/atlas/content/schemaV2";
import { DEFAULT_WATER } from "@/atlas/ocean/resolveWater";
import type { Command } from "../model/commands";
import { renameWorld, setCalendar, setCredits, setWater } from "../model/world";
import {
  CheckField,
  ColorField,
  Group,
  Hint,
  NumberField,
  Panel,
  RangeField,
  TextField,
} from "./fields";

type Run = (label: string, c: Command) => boolean;

export function WorldPanel({
  world,
  run,
  at,
  onKeys,
  onPictures,
  inUse,
  onDelete,
  onClose,
}: {
  world: WorldFileV2;
  run: Run;
  /** The part to open on. */
  at?: "calendar";
  /** Open this world's player keys. */
  onKeys: () => void;
  /** Open the list of its pictures. */
  onPictures: () => void;
  /** Why it can't be deleted, or null. */
  inUse: string | null;
  onDelete: () => void;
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
      <Calendar key={id} world={id} calendar={world.calendar} run={run} first={at === "calendar"} />
      <Credits world={world} run={run} onPictures={onPictures} />
      <div className="space-y-2">
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          disabled={inUse !== null}
          onClick={onDelete}
        >
          <Trash2 /> Delete world
        </Button>
        {inUse && <Hint>{inUse} Only an empty world can be deleted.</Hint>}
      </div>
    </Panel>
  );
}

function Calendar({
  world,
  calendar = { months: [] },
  run,
  first,
}: {
  world: string;
  calendar?: WorldCalendar;
  run: Run;
  /** Asked for by a link: bring it into view, ready to fill in. */
  first: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!first) return;
    box.current?.scrollIntoView?.({ block: "start" });
    box.current?.querySelector("input")?.focus({ preventScroll: true });
  }, [first]);
  const { months } = calendar;
  const change = (patch: Partial<WorldCalendar>) =>
    run("Change the calendar", setCalendar(world, { ...calendar, ...patch }));
  const setMonth = (i: number, patch: Partial<WorldCalendar["months"][number]>) =>
    change({ months: months.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  const days = months.reduce((sum, m) => sum + m.days, 0);
  return (
    <div ref={box} className="scroll-mt-4">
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
    </div>
  );
}

function Credits({
  world,
  run,
  onPictures,
}: {
  world: WorldFileV2;
  run: Run;
  onPictures: () => void;
}) {
  const { id } = world.world;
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
      <Button variant="secondary" size="sm" className="w-full" onClick={onPictures}>
        <Images /> Pictures and their credits
      </Button>
    </Group>
  );
}
