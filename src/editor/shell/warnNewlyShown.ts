import { toast } from "sonner";
import { newlyShown } from "../model/newlyShown";
import { campaignVerdicts } from "../model/verdicts";
import type { EditorState, EditorStore } from "../store";

/**
 * After a command: say what players now see that the DM didn't set to be seen,
 * such as what an area hid before it was moved, reshaped or deleted. Fog, found
 * maps and campaign settings show things on purpose, so they say nothing.
 */
export function warnNewlyShown(store: EditorStore, before: EditorState): void {
  const now = store.getState();
  if (before.status !== "ready" || now.status !== "ready" || before.set === now.set) return;
  if (before.set.campaigns !== now.set.campaigns) return;
  const notes = new Map(now.notes.map((n) => [n.id, n]));
  const shown = now.set.atlas.campaigns.flatMap((c) => {
    const names = newlyShown(
      notes,
      { set: before.set, verdicts: campaignVerdicts(before.set, now.notes, c) },
      { set: now.set, verdicts: campaignVerdicts(now.set, now.notes, c) },
    );
    return names.length > 0 ? [`${now.set.campaigns.get(c)?.name ?? c}: ${names.join(", ")}`] : [];
  });
  if (shown.length === 0) return;
  toast.warning(`Players now see what was hidden before. ${shown.join(". ")}.`, {
    duration: 15000,
    action: {
      label: "Undo",
      onClick: () => {
        const s = store.getState();
        if (s.status === "ready" && s.set === now.set) void store.undo();
      },
    },
  });
}
