/**
 * `/atlas/edit?panel=<name>` (R-73): a link that opens the editor on one of its
 * panels. `&world=<id>` says which world; with more than one and none named, the
 * map tree opens, where the worlds are.
 */
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { TASKS, type Task } from "./TaskBar";

export type PanelLink =
  | { kind: "task"; task: Task }
  | { kind: "help" }
  | { kind: "world"; world: string; at?: "calendar" }
  | { kind: "pictures" | "keys"; world: string };

export function panelFromLink(search: string, set: SourceSet): PanelLink | null {
  const query = new URLSearchParams(search);
  const panel = query.get("panel");
  const task = TASKS.find((t) => t.id === panel);
  if (task) return { kind: "task", task: task.id };
  if (panel === "help") return { kind: panel };
  // The saved copies are earlier versions now.
  if (panel === "copies") return { kind: "task", task: "history" };
  if (panel !== "world" && panel !== "calendar" && panel !== "pictures" && panel !== "keys") {
    return null;
  }
  const named = query.get("world");
  const { worlds } = set.atlas;
  const world = named !== null && worlds.includes(named) ? named : worlds.length === 1 && worlds[0];
  if (!world) return { kind: "task", task: "tree" };
  if (panel === "calendar") return { kind: "world", world, at: "calendar" };
  return { kind: panel, world };
}
