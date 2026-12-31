/** The warning of what players now see, on the real page of messages: it can be read (R-130). */
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Messages } from "@/components/Messages";
import * as c from "@/editor/model/commands";
import { NOTICED_MS, sayWithUndo, warnNewlyShown } from "@/editor/shell/warnNewlyShown";
import { EditorStore } from "@/editor/store";
import { editorServer } from "@/test/helpers/editorServer";

let server: ReturnType<typeof editorServer>;
let store: EditorStore;
beforeEach(async () => {
  server = editorServer();
  store = new EditorStore(server.api, async () => "");
  await store.load();
  vi.useFakeTimers();
});
afterEach(async () => {
  act(() => void toast.dismiss());
  pass(1000);
  cleanup();
  vi.useRealTimers();
  await store.flush();
  await server.close();
});

const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const open = (at: string) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <Messages />
    </MemoryRouter>,
  );
const run = (label: string, command: c.Command) =>
  act(() => {
    const before = store.getState();
    expect(store.run(label, command)).toBeNull();
    warnNewlyShown(store, before);
  });
const showMirefold = () =>
  run("Move Mirefold", c.setFrame("mirefold", { x: 400, y: 20, width: 60, height: 45, rotation: 0 })); // prettier-ignore
const showUnder = () => run("Delete area", c.deleteRegion("oskmark", "the-murkwater"));
const messageOf = (words: RegExp) => screen.getByText(words).closest("li")!;
/** Sonner empties all but the front one of a pile, and hides those over its limit. */
const readable = (words: RegExp) => {
  const { visible, front, expanded, removed } = messageOf(words).dataset;
  return visible === "true" && removed === "false" && (front === "true" || expanded === "true");
};

it("stays readable under a message that something is deleted", () => {
  open("/atlas/edit");
  showMirefold();
  pass(100);
  run("Delete pin", c.updateMap("oskmark", { name: "Osk" }));
  act(() => sayWithUndo(store, "The pin is deleted."));
  pass(NOTICED_MS - 1000);
  expect(readable(/^After "Move Mirefold"/)).toBe(true);
  expect(readable(/^The pin is deleted/)).toBe(true);
  pass(2000);
  // Faded out.
  pass(500);
  expect(screen.queryByText(/^After "Move Mirefold"/)).toBeNull();
  expect(readable(/^The pin is deleted/)).toBe(true);
});

it("two changes in a row that show something can both be read, with more messages after them", () => {
  open("/atlas/edit");
  showMirefold();
  pass(100);
  showUnder();
  pass(100);
  act(() => {
    for (const words of ["One.", "Two.", "Three."]) toast(words, { duration: Infinity });
  });
  pass(NOTICED_MS - 1000);
  expect(readable(/^After "Move Mirefold"/)).toBe(true);
  expect(readable(/^After "Delete area"/)).toBe(true);
});

it("goes when the DM hides it again, and is there again after Undo (R-131)", async () => {
  open("/atlas/edit");
  showMirefold();
  pass(100);
  run("Hide", c.setVisibility({ kind: "map", mapId: "mirefold" }, "main", "dm"));
  pass(1000);
  // Faded out.
  pass(500);
  expect(screen.queryByText(/^After "Move Mirefold"/)).toBeNull();
  await act(async () => void (await store.undo()));
  pass(NOTICED_MS * 2);
  expect(readable(/^After "Move Mirefold"/)).toBe(true);
});

it("only the editor lays them out so", () => {
  open("/atlas");
  act(() => void ["One.", "Two."].forEach((words) => toast(words)));
  pass(100);
  expect(readable(/^One/)).toBe(false);
  expect(readable(/^Two/)).toBe(true);
});
