/** The labelled task bar (ADR-0006, E0). Only tasks that work are on it. */
import { useEffect, useRef } from "react";
import {
  ClipboardPaste,
  CloudFog,
  EyeOff,
  History,
  ImagePlus,
  List,
  ListTree,
  MapPin,
  PenLine,
  RefreshCw,
  Route,
  ScanEye,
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
  | "onMap"
  | "tree"
  | "hiddenParts"
  | "campaigns"
  | "sync"
  | "pasteNotes"
  | "history";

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
  {
    id: "hiddenParts",
    label: "Hidden parts",
    icon: ScanEye,
    words: ["%%", "comment", "secret", "show to players"],
  },
  { id: "campaigns", label: "Campaigns", icon: Users },
  { id: "sync", label: "Sync", icon: RefreshCw },
  { id: "pasteNotes", label: "Paste notes", icon: ClipboardPaste },
  {
    id: "history",
    label: "Earlier versions",
    icon: History,
    /** What else Find knows it by. */
    words: ["history", "restore", "backup", "bring back", "mistake", "full copy", "saved copies"],
  },
] as const;

/** Tasks that work on the map on screen. On the ocean they ask which map first. */
export const NEEDS_MAP: readonly Task[] = ["drawRoute", "drawArea", "fog", "sound", "onMap"];

/** The bar's parts, in this order. A task that is in neither list is about the whole atlas. */
const ADDS: readonly Task[] = ["addMap", "placePin", "notes"];
const PARTS = [
  { title: "Add", has: (t: Task) => ADDS.includes(t) },
  { title: "On a map", has: (t: Task) => NEEDS_MAP.includes(t) },
  { title: "The atlas", has: (t: Task) => !ADDS.includes(t) && !NEEDS_MAP.includes(t) },
];

export function TaskBar({
  active,
  onPick,
}: {
  /** The open tool, a task here or not. */
  active: string | null;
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
      // Low screens (a laptop of 1366 by 768) get tighter rows, so every task shows.
      className="editor-scroll flex w-24 shrink-0 flex-col gap-2 border-r bg-card p-2 [@media(max-height:820px)]:gap-1 [@media(max-height:820px)]:py-1"
    >
      {PARTS.map(({ title, has }) => (
        <div key={title} role="group" aria-label={title} className="space-y-0.5">
          <p className="px-1 text-center text-[11px] leading-tight text-muted-foreground">
            {title}
          </p>
          {TASKS.filter((t) => has(t.id)).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-task={id}
              aria-pressed={active === id}
              onClick={() => onPick(id)}
              className={`flex w-full flex-col items-center gap-0.5 rounded-md px-1 py-1 text-xs [@media(max-height:820px)]:gap-0 [@media(max-height:820px)]:py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active === id ? PICKED : "hover:bg-secondary"}`}
            >
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
