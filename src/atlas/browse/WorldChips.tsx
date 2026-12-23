import type { World } from "@/atlas/content/schema";
import { FilterChip } from "@/atlas/FilterChip";
import { FILTER_GROUP } from "./FilterRow";

/** Filter by world, on an atlas that holds more than one. Goes in a `FilterRow`. */
export function WorldChips({
  worlds,
  active,
  onPick,
  allowAll = true,
}: {
  worlds: World[];
  active: string | null;
  onPick: (id: string | null) => void;
  /** The Timeline shows one world at a time: their calendars can't be compared. */
  allowAll?: boolean;
}) {
  if (worlds.length < 2) return null;
  return (
    <div role="group" aria-label="World" className={FILTER_GROUP}>
      {allowAll && (
        <FilterChip className="shrink-0" pressed={active === null} onClick={() => onPick(null)}>
          every world
        </FilterChip>
      )}
      {worlds.map((w) => (
        <FilterChip
          key={w.id}
          className="shrink-0"
          pressed={active === w.id}
          onClick={() => onPick(w.id)}
        >
          {w.name}
        </FilterChip>
      ))}
    </div>
  );
}
