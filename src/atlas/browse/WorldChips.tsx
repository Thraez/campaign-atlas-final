import type { World } from "@/atlas/content/schema";
import { FilterChip } from "@/atlas/FilterChip";

/** Filter by world, on an atlas that holds more than one. */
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
    <div
      role="group"
      aria-label="World"
      className="flex flex-wrap items-center gap-1 px-3 md:px-4 py-2 border-b border-border/50"
    >
      {allowAll && (
        <FilterChip pressed={active === null} onClick={() => onPick(null)}>
          all worlds
        </FilterChip>
      )}
      {worlds.map((w) => (
        <FilterChip key={w.id} pressed={active === w.id} onClick={() => onPick(w.id)}>
          {w.name}
        </FilterChip>
      ))}
    </div>
  );
}
