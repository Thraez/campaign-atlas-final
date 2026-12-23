/**
 * Tools for looking, on the corner of the canvas (R-71): the ruler, what is
 * drawn while the DM works, and the small map. They change nothing in the
 * atlas, so they aren't in Undo.
 */
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff, Ruler } from "lucide-react";
import { AtlasMinimap } from "@/atlas/AtlasMinimap";
import type { MapDocument, MapLayer } from "@/atlas/content/schema";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type Shown = "pictures" | "areas" | "routes" | "pins";
const PARTS: { id: Shown; label: string; hidden: string }[] = [
  { id: "pictures", label: "Map pictures", hidden: "Pictures" },
  { id: "areas", label: "Areas", hidden: "Areas" },
  { id: "routes", label: "Routes", hidden: "Routes" },
  { id: "pins", label: "Pins", hidden: "Pins" },
];

export interface ViewChoice {
  /** Not drawn while the DM works. */
  off: ReadonlySet<Shown>;
  smallMap: boolean;
}
export const SHOW_ALL: ViewChoice = { off: new Set(), smallMap: false };

export function ViewTools({
  ruler,
  view,
  onRuler,
  onView,
}: {
  ruler: boolean;
  view: ViewChoice;
  onRuler: () => void;
  onView: (v: ViewChoice) => void;
}) {
  const off = PARTS.filter((p) => view.off.has(p.id));
  const toggle = (id: Shown) => {
    const next = new Set(view.off);
    if (!next.delete(id)) next.add(id);
    onView({ ...view, off: next });
  };
  // The menu stays open: there may be more to tick.
  const stay = (e: Event) => e.preventDefault();
  return (
    <div className="absolute right-3 top-3 z-map-control flex gap-2">
      <Button
        size="sm"
        variant={ruler ? "default" : "secondary"}
        className="shadow"
        aria-pressed={ruler}
        title="Measure the distance between two points"
        onClick={onRuler}
      >
        <Ruler /> Ruler
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant={off.length > 0 ? "default" : "secondary"}
            className="shadow"
            title="Choose what is drawn while you work"
          >
            {off.length > 0 ? <EyeOff /> : <Eye />}
            {off.length === 0
              ? "Show"
              : off.length === 1
                ? `${off[0].hidden} off`
                : `${off.length} things off`}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel>Show while you work</DropdownMenuLabel>
          {PARTS.map((p) => (
            <DropdownMenuCheckboxItem
              key={p.id}
              checked={!view.off.has(p.id)}
              onCheckedChange={() => toggle(p.id)}
              onSelect={stay}
            >
              {p.label}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={view.smallMap}
            onCheckedChange={(smallMap) => onView({ ...view, smallMap: smallMap === true })}
            onSelect={stay}
          >
            Small map in the corner
          </DropdownMenuCheckboxItem>
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            This is for your screen only. It changes nothing for players.
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** The player site's small map, laid beside the canvas: inside it, a click would also hit the map. */
export function SmallMap({
  map,
  layers,
  stage,
}: {
  map: MapDocument;
  layers: MapLayer[];
  stage: RefObject<HTMLElement>;
}) {
  return stage.current && createPortal(<AtlasMinimap map={map} layers={layers} />, stage.current);
}
