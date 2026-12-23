/** The labelled task bar (ADR-0006, E0). Only tasks that work are on it. */
import {
  ClipboardPaste,
  CloudFog,
  EyeOff,
  ImagePlus,
  List,
  ListTree,
  MapPin,
  PenLine,
  RefreshCw,
  Route,
  Users,
  Volume2,
} from "lucide-react";

export type Task =
  | "addMap"
  | "placePin"
  | "notes"
  | "drawRoute"
  | "drawArea"
  | "fog"
  | "sound"
  | "onMap"
  | "tree"
  | "campaigns"
  | "sync"
  | "pasteNotes";

/** A task added here is also in Find. */
export const TASKS = [
  { id: "addMap", label: "Add map", icon: ImagePlus },
  { id: "placePin", label: "Place pin", icon: MapPin },
  { id: "notes", label: "Write note", icon: PenLine },
  { id: "drawRoute", label: "Draw route", icon: Route },
  { id: "drawArea", label: "Hide area", icon: EyeOff },
  { id: "fog", label: "Fog", icon: CloudFog },
  { id: "sound", label: "Sound", icon: Volume2 },
  { id: "onMap", label: "On this map", icon: List },
  { id: "tree", label: "Map tree", icon: ListTree },
  { id: "campaigns", label: "Campaigns", icon: Users },
  { id: "sync", label: "Sync", icon: RefreshCw },
  { id: "pasteNotes", label: "Paste notes", icon: ClipboardPaste },
] as const;

/** Tasks that work on the map on screen. */
export const NEEDS_MAP: readonly Task[] = ["drawRoute", "drawArea", "fog", "sound", "onMap"];

export function TaskBar({
  active,
  onOcean,
  onPick,
}: {
  /** The open tool, a task here or not. */
  active: string | null;
  onOcean: boolean;
  onPick: (t: Task) => void;
}) {
  return (
    <nav
      aria-label="Tasks"
      className="flex w-24 shrink-0 flex-col gap-1 overflow-y-auto border-r bg-card p-2"
    >
      {TASKS.map(({ id, label, icon: Icon }) => {
        const off = onOcean && NEEDS_MAP.includes(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active === id}
            disabled={off}
            title={off ? "Open a map first" : undefined}
            onClick={() => onPick(id)}
            className={`flex flex-col items-center gap-1 rounded-md px-1 py-2.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 ${active === id ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}
          >
            <Icon className="h-5 w-5" aria-hidden />
            {label}
          </button>
        );
      })}
    </nav>
  );
}
