/** The labelled task bar (ADR-0006, E0). Only tasks that work are on it. */
import { useEffect, useRef } from "react";
import {
  ClipboardPaste,
  CloudFog,
  EyeOff,
  ImagePlus,
  ListTree,
  MapPin,
  PenLine,
  RefreshCw,
  Route,
  Users,
  Volume2,
} from "lucide-react";
import { PICKED } from "../panels/fields";

export type Task =
  | "addMap"
  | "placePin"
  | "notes"
  | "drawRoute"
  | "drawArea"
  | "fog"
  | "sound"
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
  { id: "tree", label: "Map tree", icon: ListTree },
  { id: "campaigns", label: "Campaigns", icon: Users },
  { id: "sync", label: "Sync", icon: RefreshCw },
  { id: "pasteNotes", label: "Paste notes", icon: ClipboardPaste },
] as const;

/** Tasks that work on the map on screen. */
export const NEEDS_MAP: readonly Task[] = ["drawRoute", "drawArea", "fog", "sound"];

/** The bar's parts, in this order. A task that is in neither list is about the whole atlas. */
const ADDS: readonly Task[] = ["addMap", "placePin", "notes"];
const PARTS = [
  { title: "Add", has: (t: Task) => ADDS.includes(t) },
  { title: "On this map", has: (t: Task) => NEEDS_MAP.includes(t) },
  { title: "The atlas", has: (t: Task) => !ADDS.includes(t) && !NEEDS_MAP.includes(t) },
];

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
  // A panel that closes takes the keyboard's place on the page with it: it goes
  // back to the task that opened the panel.
  const nav = useRef<HTMLElement>(null);
  const last = useRef(active);
  useEffect(() => {
    if (!active && last.current && document.activeElement === document.body) {
      nav.current?.querySelector<HTMLElement>(`[data-task="${last.current}"]`)?.focus();
    }
    last.current = active;
  }, [active]);
  return (
    <nav
      ref={nav}
      aria-label="Tasks"
      className="editor-scroll flex w-24 shrink-0 flex-col gap-2 border-r bg-card p-2"
    >
      {PARTS.map(({ title, has }) => {
        const off = onOcean && has("fog");
        return (
          <div key={title} role="group" aria-label={title} className="space-y-0.5">
            <p
              id={off ? "open-a-map" : undefined}
              className={`px-1 text-center text-[11px] leading-tight ${off ? "text-foreground" : "text-muted-foreground"}`}
            >
              {off ? "Open a map first" : title}
            </p>
            {TASKS.filter((t) => has(t.id)).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                data-task={id}
                aria-pressed={active === id}
                aria-describedby={off ? "open-a-map" : undefined}
                disabled={off}
                title={off ? "Open a map first" : undefined}
                onClick={() => onPick(id)}
                className={`flex w-full flex-col items-center gap-0.5 rounded-md px-1 py-1.5 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 ${active === id ? PICKED : "enabled:hover:bg-secondary"}`}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {label}
              </button>
            ))}
          </div>
        );
      })}
    </nav>
  );
}
