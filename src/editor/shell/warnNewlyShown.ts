import { toast } from "sonner";
import { newlyShown } from "../model/newlyShown";
import { campaignVerdicts } from "../model/verdicts";
import type { EditorState, EditorStore } from "../store";

type Ready = Extract<EditorState, { status: "ready" }>;

/** The check still running for a store: `finish` does what is left of it at once. */
const running = new WeakMap<EditorStore, { finish: () => void }>();

/**
 * After a command: say what players now see that the DM didn't set to be seen,
 * such as what an area hid before it was moved, reshaped or deleted. Fog, found
 * maps and campaign settings show things on purpose, so they say nothing.
 *
 * The edit shows first and this follows, one campaign at a time, so a big atlas
 * doesn't freeze (R-68). A next edit ends the check before it, so none is lost.
 */
export function warnNewlyShown(store: EditorStore, before: EditorState): void {
  running.get(store)?.finish();
  const now = store.getState();
  if (before.status !== "ready" || now.status !== "ready" || before.set === now.set) return;
  if (before.set.campaigns !== now.set.campaigns) return;
  const ready: Ready = now;
  const steps = compare(before, ready);
  let timer = setTimeout(next);
  const stop = () => {
    clearTimeout(timer);
    running.delete(store);
  };
  function next() {
    const step = steps.next();
    if (!step.done) {
      timer = setTimeout(next);
      return;
    }
    stop();
    const s = store.getState();
    // Undone meanwhile: nothing is shown any more.
    if (s.status === "ready" && s.set === ready.set) tell(store, ready, step.value);
  }
  running.set(store, {
    finish: () => {
      stop();
      let step = steps.next();
      while (!step.done) step = steps.next();
      tell(store, ready, step.value);
    },
  });
}

/** What each campaign newly sees, as "campaign: names"; pauses after each campaign. */
function* compare(before: Ready, now: Ready): Generator<undefined, string[]> {
  const notes = new Map(now.notes.map((n) => [n.id, n]));
  const shown: string[] = [];
  for (const c of now.set.atlas.campaigns) {
    const names = newlyShown(
      notes,
      { set: before.set, verdicts: campaignVerdicts(before.set, now.notes, c) },
      { set: now.set, verdicts: campaignVerdicts(now.set, now.notes, c) },
    );
    if (names.length > 0) {
      shown.push(`${now.set.campaigns.get(c)?.name ?? c}: ${names.join(", ")}`);
    }
    yield;
  }
  return shown;
}

function tell(store: EditorStore, now: Ready, shown: string[]) {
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
