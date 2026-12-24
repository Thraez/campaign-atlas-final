/**
 * On this map (R-71): everything on the map in view in one list, to search,
 * filter and jump to, and the notes that have no pin yet.
 */
import { useMemo, useState } from "react";
import {
  Eye,
  EyeOff,
  Image,
  MapPin,
  Pencil,
  Route,
  Square,
  Volume2,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { MapV2, PinV2 } from "@/atlas/content/schemaV2";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import type { EditorNote } from "../api";
import type { Selection } from "../canvas/MapItems";
import type { Mark } from "../canvas/MarkedShape";
import {
  itemsOnMap,
  matches,
  NO_FILTER,
  type ItemFilter,
  type ItemKind,
  type MapItem,
} from "../model/onMap";
import type { Verdicts } from "../model/verdicts";
import { Choice, Group, Hint, Panel, SelectField } from "./fields";
import { campaignName, typeName } from "./noteUi";

const KINDS: { kind: ItemKind; title: string; icon: LucideIcon }[] = [
  { kind: "pin", title: "Pins", icon: MapPin },
  { kind: "region", title: "Areas", icon: Square },
  { kind: "route", title: "Routes", icon: Route },
  { kind: "sound", title: "Sounds", icon: Volume2 },
  { kind: "map", title: "Maps inside it", icon: Image },
];
/** Rows of one kind before the DM is asked to narrow the list. */
const SHOWN = 100;

const same = (a: Selection, b: Selection | null) => JSON.stringify(a) === JSON.stringify(b);
const ROW =
  "flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function OnMapPanel({
  set,
  notes,
  map,
  world,
  unplaced,
  verdictsFor,
  campaign,
  picked,
  onShow,
  onGo,
  onEdit,
  onPlace,
  onMark,
  onClose,
}: {
  set: SourceSet;
  notes: ReadonlyMap<string, EditorNote>;
  map: MapV2;
  world: string;
  /** Notes without a pin on any map. */
  unplaced: readonly EditorNote[];
  verdictsFor: (campaign: string) => Verdicts;
  /** The campaign chosen at the top, or "". */
  campaign: string;
  picked: Selection | null;
  /** Ask to show these pins and their notes to a campaign's players. `done`: they are shown. */
  onShow: (pins: PinV2[], campaign: string, done: () => void) => void;
  /** Pick it and bring it into view. */
  onGo: (item: MapItem) => void;
  /** Open its settings. */
  onEdit: (item: MapItem) => void;
  onPlace: (note: string) => void;
  onMark: (m: Mark | null) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<ItemFilter>(NO_FILTER);
  const [noPin, setNoPin] = useState(false);
  // The pins themselves: a pin has no id, and its place in the list changes. One
  // that was changed since is another pin, and isn't ticked any more.
  const [ticks, setTicks] = useState<ReadonlySet<PinV2>>(new Set());
  // They were picked for the campaign chosen then: never carry them over to another.
  const [tickedFor, setTickedFor] = useState(campaign);
  if (tickedFor !== campaign) {
    setTickedFor(campaign);
    setTicks(new Set());
  }
  const change = (patch: Partial<ItemFilter>) => setFilter((f) => ({ ...f, ...patch }));

  const items = useMemo(
    () => itemsOnMap(set, notes, map, verdictsFor),
    [set, notes, map, verdictsFor],
  );
  const { campaigns } = set.atlas;
  const loose = useMemo(
    () =>
      noPin
        ? unplaced
            .filter((n) => n.world === world)
            .map((note) => ({
              name: note.title,
              note,
              hiddenFrom: campaigns.filter((c) => verdictsFor(c).note(note.id) !== null),
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
        : [],
    [noPin, unplaced, world, campaigns, verdictsFor],
  );
  // Only what would find something here.
  const here = (noPin ? loose : items).flatMap((x) => x.note ?? []);
  const types = [...new Set(here.map((n) => n.type))]
    .map((value) => ({ value, label: typeName(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const tags = [...new Set(here.flatMap((n) => n.tags))].sort((a, b) => a.localeCompare(b));
  // A filter on something that isn't here any more finds nothing, and can't be seen: leave it out.
  const used: ItemFilter = {
    ...filter,
    kind: noPin ? "" : filter.kind,
    type: types.some((t) => t.value === filter.type) ? filter.type : "",
    tag: tags.includes(filter.tag) ? filter.tag : "",
  };
  const found = items.filter((x) => matches(x, used));
  const foundLoose = loose.filter((x) => matches(x, used));
  const filtered = Object.values(used).some((v) => v !== "");
  const count = noPin ? foundLoose.length : found.length;
  const all = noPin ? loose.length : items.length;

  /** The campaigns a tick can be for. */
  const showTo = campaign ? [campaign] : campaigns;
  const ticked = (map.pins ?? []).filter((p) => ticks.has(p));
  const tick = (pin: PinV2, on: boolean) =>
    setTicks(new Set(on ? [...ticked, pin] : ticked.filter((p) => p !== pin)));
  const canTick = (x: MapItem) => showTo.some((c) => x.hiddenFrom.includes(c));

  const hiddenWords = (from: readonly string[]) =>
    from.length === 0
      ? null
      : from.length === campaigns.length
        ? "Hidden from all players"
        : `Hidden from ${from.map((c) => campaignName(set, c)).join(" and ")}`;
  const hiddenMark = (from: readonly string[]) => {
    const words = hiddenWords(from);
    return (
      words && (
        <span title={words} className="shrink-0">
          <EyeOff
            className={`h-3.5 w-3.5 ${from.length === campaigns.length ? "text-muted-foreground" : "text-primary"}`}
            aria-label={words}
            role="img"
          />
        </span>
      )
    );
  };

  return (
    <Panel title={`On ${map.name}`} onClose={onClose}>
      <Choice
        label="What to list"
        value={noPin ? "noPin" : "here"}
        options={[
          { value: "here", label: "On this map" },
          { value: "noPin", label: "Notes with no pin" },
        ]}
        onChange={(v) => setNoPin(v === "noPin")}
      />
      <div className="space-y-3">
        <Input
          className="h-9"
          aria-label="Find in this list"
          placeholder="Find by name"
          value={filter.query}
          onChange={(e) => change({ query: e.target.value })}
        />
        <div className="grid grid-cols-2 gap-3">
          {!noPin && (
            <SelectField
              label="Show"
              value={used.kind}
              options={[
                { value: "", label: "Everything" },
                ...KINDS.map((k) => ({ value: k.kind, label: k.title })),
              ]}
              onChange={(v) => change({ kind: v as ItemKind | "" })}
            />
          )}
          <SelectField
            label="Who sees it"
            value={used.sees}
            options={[
              { value: "", label: "Anyone" },
              ...campaigns.flatMap((c) => [
                { value: `seen ${c}`, label: `Seen by ${campaignName(set, c)}` },
                { value: `hidden ${c}`, label: `Hidden from ${campaignName(set, c)}` },
              ]),
            ]}
            onChange={(sees) => change({ sees })}
          />
          {types.length > 1 && (
            <SelectField
              label="Kind of note"
              value={used.type}
              options={[{ value: "", label: "Any" }, ...types]}
              onChange={(type) => change({ type })}
            />
          )}
          {tags.length > 0 && (
            <SelectField
              label="Tag"
              value={used.tag}
              options={[{ value: "", label: "Any" }, ...tags.map((t) => ({ value: t, label: t }))]}
              onChange={(tag) => change({ tag })}
            />
          )}
        </div>
        <div className="flex min-h-8 items-center justify-between">
          <p role="status" className="text-xs text-muted-foreground">
            {filtered ? `${count} of ${all}` : `${all} in all`}
          </p>
          {filtered && (
            <Button size="sm" variant="ghost" onClick={() => setFilter(NO_FILTER)}>
              <X /> Clear filters
            </Button>
          )}
        </div>
      </div>

      {noPin && (
        <Group title="Pick one to place it on the map">
          <ul>
            {foundLoose.slice(0, SHOWN).map(({ name, note, hiddenFrom }) => (
              <li key={note.path} className="flex">
                <button type="button" className={ROW} onClick={() => onPlace(note.id)}>
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="text-xs text-muted-foreground">{typeName(note.type)}</span>
                  {hiddenMark(hiddenFrom)}
                </button>
              </li>
            ))}
          </ul>
          <More all={foundLoose.length} />
        </Group>
      )}
      {!noPin &&
        KINDS.map(({ kind, title, icon: Icon }) => {
          const rows = found.filter((x) => x.kind === kind);
          if (rows.length === 0) return null;
          return (
            <Group key={kind} title={`${title} (${rows.length})`}>
              {kind === "pin" && ticked.length === 0 && rows.some(canTick) && (
                <Hint>Tick the hidden ones you want to show to players together.</Hint>
              )}
              <ul>
                {rows.slice(0, SHOWN).map((x) => {
                  const on = same(x.selection, picked);
                  const pin =
                    x.selection.kind === "pin" ? map.pins?.[x.selection.index] : undefined;
                  const mark = () => onMark({ points: x.points, open: x.kind === "route" });
                  return (
                    <li
                      key={x.key}
                      className={`flex items-center rounded ${on ? "bg-primary/20" : ""}`}
                      onMouseEnter={mark}
                      onMouseLeave={() => onMark(null)}
                    >
                      {pin && (canTick(x) || ticks.has(pin)) && (
                        <label className="flex h-8 w-7 shrink-0 cursor-pointer items-center justify-center">
                          <input
                            type="checkbox"
                            // Clear of the buttons that stay at the bottom.
                            className="h-4 w-4 scroll-mb-36 accent-primary"
                            aria-label={`Tick ${x.name}, to show it to players`}
                            checked={ticks.has(pin)}
                            onChange={(e) => tick(pin, e.target.checked)}
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        aria-pressed={on}
                        className={ROW}
                        onFocus={mark}
                        onBlur={() => onMark(null)}
                        onClick={() => onGo(x)}
                      >
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{x.name}</span>
                        {kind === "pin" && x.note && (
                          <span className="text-xs text-muted-foreground">
                            {typeName(x.note.type)}
                          </span>
                        )}
                        {hiddenMark(x.hiddenFrom)}
                      </button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        aria-label={kind === "map" ? `Open ${x.name}` : `Change ${x.name}`}
                        title={kind === "map" ? "Open this map" : "Open its settings"}
                        onClick={() => onEdit(x)}
                      >
                        <Pencil />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <More all={rows.length} />
            </Group>
          );
        })}
      {!noPin && ticked.length > 0 && (
        <div
          role="group"
          aria-label="Show the ticked pins"
          className="sticky -bottom-4 -mx-4 space-y-2 border-t bg-card px-4 py-3"
        >
          <div className="flex items-center justify-between">
            <p role="status">{ticked.length} ticked</p>
            <Button size="sm" variant="ghost" onClick={() => setTicks(new Set())}>
              <X /> Untick all
            </Button>
          </div>
          {showTo.map((c) => (
            <Button
              key={c}
              size="sm"
              variant={showTo.length > 1 ? "secondary" : "default"}
              className="w-full"
              title="You see first what players will get"
              onClick={() => onShow(ticked, c, () => setTicks(new Set()))}
            >
              <Eye /> <span className="truncate">Show to {campaignName(set, c)}…</span>
            </Button>
          ))}
        </div>
      )}
      {count === 0 && (
        <Hint>
          {filtered
            ? "Nothing here matches. Clear the filters to see everything."
            : noPin
              ? "Every note of this world has a pin on some map."
              : "Nothing is on this map yet. Use Place pin, Draw route or Hide area."}
        </Hint>
      )}
    </Panel>
  );
}

function More({ all }: { all: number }) {
  return all > SHOWN && <Hint>{all - SHOWN} more. Type a name to narrow the list.</Hint>;
}
