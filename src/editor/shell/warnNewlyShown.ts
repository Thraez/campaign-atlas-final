import { toast } from "sonner";
import { mapsUncovered, newItemsShown, stillShown, type Shown } from "../model/newlyShown";
import { noteChoice } from "../model/noteCommands";
import { campaignVerdicts } from "../model/verdicts";
import type { EditorState, EditorStore } from "../store";
import { refuse, say, settled } from "./say";

type Ready = Extract<EditorState, { status: "ready" }>;

/** What one campaign's players newly see. */
interface ShownTo {
  campaign: string;
  name: string;
  shown: Shown[];
}

/** What of it is still true. `was`: the atlas it was said of. */
const stillTrue = (all: readonly ShownTo[], was: Ready, { set, notes }: Ready): ShownTo[] =>
  all.flatMap((to) => {
    if (!set.campaigns.has(to.campaign)) return [];
    const shown = stillShown(
      to.shown,
      was.set,
      set,
      notes,
      campaignVerdicts(set, notes, to.campaign),
    );
    return shown.length > 0 ? [{ ...to, shown }] : [];
  });

/** What ends the warning about a step, when that step is taken back. */
const warnings = new WeakMap<object, () => void>();
/** A warning stays at least this long, whatever is done next, so that it is noticed. */
export const NOTICED_MS = 10_000;
/** The warnings on screen, by store: each called makes its own go, once it was there long enough. */
const upNow = new WeakMap<EditorStore, Set<() => void>>();

/** The DM went to another map: what is warned of there is not about this one. */
export const wentElsewhere = (store: EditorStore) =>
  [...(upNow.get(store) ?? [])].forEach((go) => go());

/** Undo or redo, saying what; an import of notes can refuse, and says why. */
export function takeStep(store: EditorStore, way: "undo" | "redo"): void {
  const before = store.getState();
  const what = before.status === "ready" ? before[way] : null;
  const warning = warnings.get(store.nextStep(way) ?? {});
  void store[way]().then((problem) => {
    if (problem) {
      refuse(problem);
      return;
    }
    settled();
    warning?.();
    if (what) say(`${way === "undo" ? "Undone" : "Done again"}: ${what}`, 2500);
    warnNewlyShown(store, before, way === "undo" ? "redo" : "undo");
  });
}

/**
 * The button of a message about a step. It takes back that step and no other: a
 * message can still be clicked while it fades out, after a later edit.
 */
function wayBack(store: EditorStore, own: object | null, back: "undo" | "redo") {
  let used = false;
  return () => {
    // The second half of a double click.
    if (used) return;
    if (own && store.nextStep(back) === own) {
      used = true;
      takeStep(store, back);
    } else if (back === "undo")
      say("You have done more since. Press Undo at the top until it is back.");
    else say("You have done more since, so Redo can't hide it again.");
  };
}

/** Say what the last step did, with the way back for as long as it is the last. */
export function sayWithUndo(store: EditorStore, words: string): void {
  const own = store.nextStep("undo");
  const id = toast(words, {
    duration: Infinity,
    action: { label: "Undo", onClick: wayBack(store, own, "undo") },
    onDismiss: () => stop(),
  });
  const stop = store.subscribe(() => {
    if (store.nextStep("undo") === own) return;
    stop();
    toast.dismiss(id);
  });
}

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
 * maps and campaign settings show things on purpose, so they say nothing but for
 * a map that was set to be seen and only waited for the fog over it to go.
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
  const [was, ready]: Ready[] = [before, now];
  const own = store.nextStep(back);
  const change = now[back];
  const steps = compare(was, ready);
  let timer = setTimeout(next);
  const stop = () => {
    clearTimeout(timer);
    running.delete(store);
  };
  const say = (shown: ShownTo[], ...states: EditorState[]) => {
    // Undone meanwhile: nothing is shown any more.
    const undone = states.some((s) => s.status !== "ready" || isBack(was, ready, s));
    if (!undone) tell(store, shown, ready, back, own, change);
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

/** What each campaign newly sees; pauses after each campaign. */
function* compare(before: Ready, now: Ready): Generator<undefined, ShownTo[]> {
  const notes = new Map(now.notes.map((n) => [n.id, n]));
  const old = new Map(before.notes.map((n) => [n.id, n]));
  const shown: ShownTo[] = [];
  const setInCampaign = before.set.campaigns !== now.set.campaigns;
  for (const c of now.set.atlas.campaigns) {
    const [file, was] = [now.set.campaigns.get(c), before.set.campaigns.get(c)];
    // Only the campaign whose own settings changed, and a new one has no players yet.
    if (setInCampaign && (!was || file === was)) continue;
    const noteChanged = (id: string) => {
      const [a, b] = [old.get(id), notes.get(id)];
      return !!a && !!b && noteChoice(before.set, a, c) !== noteChoice(now.set, b, c);
    };
    const then = { set: before.set, verdicts: campaignVerdicts(before.set, before.notes, c) };
    const here = { set: now.set, verdicts: campaignVerdicts(now.set, now.notes, c) };
    const found = setInCampaign
      ? mapsUncovered(then, here, c)
      : newItemsShown(notes, then, here, noteChanged);
    if (found.length > 0) shown.push({ campaign: c, name: file?.name ?? c, shown: found });
    yield;
  }
  return shown;
}

/**
 * It is about one step (`change`), so it goes when the DM does something else or
 * leaves the map, but never before it could be noticed. Taking the step back
 * takes it away at once (`takeStep`). Until then it names only what players see
 * now: a name they lost goes at once, with the last one the message, and what they
 * get again, such as by an undo, comes back with its full time to be noticed.
 */
function tell(
  store: EditorStore,
  shown: ShownTo[],
  was: Ready,
  back: "undo" | "redo",
  own: object | null,
  change: string | null,
) {
  if (shown.length === 0) return;
  const after = `After ${back === "redo" ? "undoing " : ""}"${change ?? "Edit"}"`;
  const label = back === "undo" ? "Undo" : "Redo";
  const takeBack = wayBack(store, own, back);
  /** On screen now; none while nothing of it is true. */
  let up: { id?: string | number } | null = null;
  /** What it names. */
  let named = new Set<Shown>();
  let since = Date.now();
  let going: ReturnType<typeof setTimeout> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;

  const show = (now: ShownTo[]) => {
    const mine = (up ??= {});
    mine.id = toast.warning(
      `${after}, players see what was hidden before. ${now.map((to) => `${to.name}: ${to.shown.map((s) => s.name).join(", ")}`).join(". ")}.`,
      {
        ...(mine.id !== undefined && { id: mine.id }),
        duration: Infinity,
        action: {
          label,
          onClick: () => {
            // The button closes it.
            stop();
            takeBack();
          },
        },
        // Closed by the DM, not by `hide`.
        onDismiss: () => up === mine && stop(),
      },
    );
  };
  const hide = () => {
    const id = up?.id;
    up = null;
    if (id !== undefined) toast.dismiss(id);
  };
  const go = () => {
    going ??= setTimeout(end, Math.max(0, since + NOTICED_MS - Date.now()));
  };
  const goIfDone = () => {
    if (store.nextStep(back) !== own) go();
  };
  const look = () => {
    const state = store.getState();
    if (state.status !== "ready") return;
    const now = stillTrue(shown, was, state);
    const names = new Set(now.flatMap((to) => to.shown));
    const isNew = [...names].some((s) => !named.has(s));
    if (!isNew && names.size === named.size) return;
    if (isNew) {
      since = Date.now();
      clearTimeout(going);
      going = undefined;
      goIfDone();
    }
    named = names;
    if (names.size > 0) show(now);
    else hide();
  };
  const unlisten = store.subscribe(() => {
    goIfDone();
    clearTimeout(soon);
    // After the edit is on screen, as `warnNewlyShown`.
    soon = setTimeout(look);
  });
  const all = upNow.get(store) ?? new Set();
  upNow.set(store, all);
  all.add(go);
  function stop() {
    unlisten();
    clearTimeout(soon);
    clearTimeout(going);
    all.delete(go);
  }
  function end() {
    stop();
    hide();
  }
  if (own) warnings.set(own, end);
  look();
  // Something else was done while this was worked out.
  goIfDone();
}
