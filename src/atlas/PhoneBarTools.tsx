import type { ReactNode } from "react";
import { Grid3x3, Ruler, Wind } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setCalmMode, useCalmMode } from "@/hooks/use-reduce-motion";
import { OfflineMenu } from "@/atlas/OfflineStatus";

const ROW = "w-full justify-start gap-3 px-3 font-normal";

/**
 * The controls the phone top bar hands to the menu drawer (R-38): grid, distance
 * ruler, calm mode, offline options and the pin legend. Same actions and labels as the desktop
 * bar's buttons, as full-width rows. (The campaign name is the drawer's title.)
 */
export function PhoneBarTools({
  grid,
  rulerActive,
  onToggleRuler,
  noRuler,
  close,
  legend,
}: {
  /** Present when the map has a grid. */
  grid?: { on: boolean; toggle: () => void };
  rulerActive: boolean;
  /** Absent where there is no scale to measure by: the ocean, or a map without one. */
  onToggleRuler?: () => void;
  /** Why it is absent. */
  noRuler?: string;
  close: () => void;
  /** What the pins on the map in view stand for; the map itself has no room for it. */
  legend?: ReactNode;
}) {
  const calm = useCalmMode();
  return (
    <>
      {legend}
      {grid && (
        <Button
          variant={grid.on ? "secondary" : "ghost"}
          className={ROW}
          onClick={grid.toggle}
          aria-pressed={grid.on}
        >
          <Grid3x3 className="h-4 w-4" aria-hidden="true" />
          Grid
        </Button>
      )}
      <Button
        variant={rulerActive ? "secondary" : "ghost"}
        className={`${ROW} h-auto min-h-10 whitespace-normal`}
        disabled={!onToggleRuler}
        onClick={() => {
          onToggleRuler?.();
          close();
        }}
        aria-pressed={rulerActive}
      >
        <Ruler className="h-4 w-4" aria-hidden="true" />
        <span className="text-left">
          Measure distance
          {!onToggleRuler && noRuler && (
            <span className="block text-xs text-muted-foreground">{noRuler}</span>
          )}
        </span>
      </Button>
      <Button
        variant={calm ? "secondary" : "ghost"}
        // Two lines, so it is as tall as it needs.
        className={`${ROW} h-auto whitespace-normal`}
        onClick={() => setCalmMode(!calm)}
        title="Calm mode: no map flights, waves, transitions or sound"
        aria-pressed={calm}
      >
        <Wind className="h-4 w-4" aria-hidden="true" />
        <span className="flex-1 text-left">
          Calm mode
          <span className="block text-xs text-muted-foreground">
            No map flights, waves or sound
          </span>
        </span>
        <span className="text-xs text-muted-foreground">{calm ? "On" : "Off"}</span>
      </Button>
      <OfflineMenu row />
    </>
  );
}
