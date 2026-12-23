import { toast } from "sonner";
import { newlyShown } from "../model/newlyShown";
import { noteChoice } from "../model/noteCommands";
import { campaignVerdicts } from "../model/verdicts";
import type { EditorState, EditorStore } from "../store";

type Ready = Extract<EditorState, { status: "ready" }>;

/** The check still running for a store: `finish` does what is left of it at once. */
const running = new WeakMap<EditorStore, { finish: (then: EditorState) => void }>();

/** The change from `before` to `after` was taken back since. */
const isBack = (before: Ready, after: Ready, now: Ready) =>
  now.set === before.set &&
  [...after.texts].every(
    ([path, text]) =>
      before.texts.get(path) === text || now.texts.get(path) === (before.texts.get(path) ?? null),
  );

/**
 * After a change: say what players now see that the DM didn't set to be seen,
 * such as what an area hid before it was moved, reshaped or deleted. Fog, found
 * maps and campaign settings show things on purpose, so they say nothing.
 * `back`: the button that takes this change back.
 *
 * The edit shows first and this follows, one campaign at a time, so a big atlas
 * doesn't freeze (R-68). A next edit ends the check before it, so none is lost.
 */
export function warnNewlyShown(
  store: EditorStore,
  before: EditorState,
  back: "undo" | "redo" = "undo",
): void {
  running.get(store)?.finish(before);
  const now = store.getState();
  if (before.status !== "ready" || now.status !== "ready") return;
  if (before.set === now.set && before.notes === now.notes) return;
  if (before.set.campaigns !== now.set.campaigns) return;
  const [was, ready]: Ready[] = [before, now];
  const steps = compare(was, ready);
  let timer = setTimeout(next);
  const stop = () => {
    clearTimeout(timer);
    running.delete(store);
  };
  const say = (shown: string[], ...states: EditorState[]) => {
    // Undone meanwhile: nothing is shown any more.
    const undone = states.some((s) => s.status !== "ready" || isBack(was, ready, s));
    if (!undone) tell(store, ready, shown, back);
  };
  function next() {
    const step = steps.next();
    if (!step.done) {
      timer = setTimeout(next);
      return;
    }
    stop();
    say(step.value, store.getState());
  }
  running.set(store, {
    // `then`: as it was before the next edit.
    finish: (then) => {
      stop();
      let step = steps.next();
      while (!step.done) step = steps.next();
      say(step.value, then, store.getState());
    },
  });
}

/** What each campaign newly sees, as "campaign: names"; pauses after each campaign. */
function* compare(before: Ready, now: Ready): Generator<undefined, string[]> {
  const notes = new Map(now.notes.map((n) => [n.id, n]));
  const old = new Map(before.notes.map((n) => [n.id, n]));
  const shown: string[] = [];
  for (const c of now.set.atlas.campaigns) {
    const noteChanged = (id: string) => {
      const [a, b] = [old.get(id), notes.get(id)];
      return !!a && !!b && noteChoice(before.set, a, c) !== noteChoice(now.set, b, c);
    };
    const names = newlyShown(
      notes,
      { set: before.set, verdicts: campaignVerdicts(before.set, before.notes, c) },
      { set: now.set, verdicts: campaignVerdicts(now.set, now.notes, c) },
      noteChanged,
    );
    if (names.length > 0) {
      shown.push(`${now.set.campaigns.get(c)?.name ?? c}: ${names.join(", ")}`);
    }
    yield;
  }
  return shown;
}

function tell(store: EditorStore, now: Ready, shown: string[], back: "undo" | "redo") {
  if (shown.length === 0) return;
  const label = back === "undo" ? "Undo" : "Redo";
  toast.warning(`Players now see what was hidden before. ${shown.join(". ")}.`, {
    duration: 15000,
    action: {
      label,
      onClick: () => {
        const s = store.getState();
        const latest =
          s.status === "ready" &&
          s.set === now.set &&
          s.texts === now.texts &&
          s[back] === now[back];
        // Another step would be taken back, and these things would stay shown.
        if (latest) void store[back]();
        else toast.error(`You changed something since, so nothing was taken back. Use ${label} at the top.`); // prettier-ignore
      },
    },
  });
}
