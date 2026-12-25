/** The "Earlier versions" panel on the store and the real routes. */
import fs from "node:fs";
import { useSyncExternalStore } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HistoryApi } from "@/editor/history/api";
import { HistoryPanel } from "@/editor/history/HistoryPanel";
import { differsWords, listWords, whenWords } from "@/editor/history/words";
import * as c from "@/editor/model/commands";
import { resizeOcean } from "@/editor/model/world";
import { EditorStore } from "@/editor/store";
import { editorServer } from "../helpers/editorServer";
import { ATLAS_FILES, historyApiOf, MILLER, noteText } from "../helpers/historyAtlas";

let server: ReturnType<typeof editorServer>;
let api: HistoryApi;
let store: EditorStore;

function Harness() {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  if (state.status !== "ready") return null;
  return <HistoryPanel store={store} state={state} onClose={() => {}} api={api} />;
}
beforeEach(async () => {
  server = editorServer(ATLAS_FILES);
  api = historyApiOf(server);
  store = new EditorStore(server.api, async () => "");
  await store.load();
});
afterEach(() => server.close());

const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const box = (name: RegExp) => screen.findByRole<HTMLInputElement>("checkbox", { name });

it("says when there are none yet, and where a full copy is", async () => {
  api.fullCopy = vi.fn(async () => "C:/atlas/backups/x.zip");
  render(<Harness />);
  await screen.findByText(/There are none yet/);
  fireEvent.click(button("Make a full copy (zip)"));
  await screen.findByText("Done. Your copy is C:/atlas/backups/x.zip");
});

it("shows what differs and what players see, brings it back, and says so", async () => {
  await api.keep();
  expect(store.run("Hide", c.setVisibility({ kind: "pin", mapId: "valley", index: 0 }, "red", "dm"))).toBeNull(); // prettier-ignore
  await store.openNote(MILLER);
  store.run("Edit", (s) => s, new Map([[MILLER, noteText("The Miller", "New.")]]));
  await store.flush();
  render(<Harness />);
  const list = await screen.findByRole("group", { name: "Versions" });
  fireEvent.click(
    within(list).getByRole("button", { name: /^Today .*2 things are different now$/ }),
  );

  const world = await box(/^The Vale: maps, pins, areas and routes/);
  expect(world.checked).toBe(false);
  expect(button("Bring back what is ticked").disabled).toBe(true);
  fireEvent.click(world);
  await screen.findByText("Players of Red Table will also see: The Miller.");
  await waitFor(() => expect(button("Bring back what is ticked").disabled).toBe(false));
  fireEvent.click(button("Bring back what is ticked"));
  await screen.findByText(
    "Brought back: The Vale: maps, pins, areas and routes. If this isn't what you wanted, press Undo.",
  );
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: /^The Vale/ })).toBeNull());
  expect((await box(/^The Miller/)).checked).toBe(false);
  const s = store.getState();
  expect(s.status === "ready" && s.undo).toMatch(/^Bring back Today/);
});

it("a synced note is there, unticked and disabled", async () => {
  await api.keep();
  fs.writeFileSync(server.at(MILLER), noteText("The Miller", "New.").replace("atlas:\n", "atlas:\n  source: vault\n")); // prettier-ignore
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /1 thing is different now$/ }));
  const note = await box(/^The Miller.*From your vault: bring it back in Obsidian$/);
  expect([note.checked, note.disabled]).toEqual([false, true]);
  // Its old text can be read and copied here.
  fireEvent.click(button("What differs in The Miller"));
  expect(await screen.findByLabelText("Only then")).toHaveTextContent("Grinds corn.");
  expect(screen.getByLabelText("Only now")).toHaveTextContent("New.");
  button("Copy the whole old text");
});

it("shows one day at a time, and says when only a few files are kept", async () => {
  const at = (h: number) => new Date(2026, 11, 20, h, 5).toISOString();
  api.list = async () => [
    { id: "b", at: new Date().toISOString(), differs: 0, part: false },
    { id: "a", at: at(9), differs: 1, part: true, conflict: ["Saltmeadow"] },
  ];
  render(<Harness />);
  await screen.findByRole("button", { name: /The same as now$/ });
  expect(screen.queryByText(/1 file is kept/)).toBeNull();
  const day = screen.getAllByRole("button", { expanded: false })[0];
  expect(day).toHaveTextContent("1 version");
  fireEvent.click(day);
  screen.getByText("1 file is kept, and it is different now");
  screen.getByText("Kept at a conflict: Saltmeadow");
});

it("offers to tick what must come too", async () => {
  await api.keep();
  await store.openNote(MILLER);
  store.run("Delete", c.deletePin("valley", 0), new Map([[MILLER, null]]));
  await store.flush();
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /2 things are different now$/ }));
  fireEvent.click(await box(/^The Vale/));
  await screen.findByText('This only works together with "The Miller".');
  expect(button("Bring back what is ticked").disabled).toBe(true);
  fireEvent.click(button("Tick that too"));
  await waitFor(() => expect(button("Bring back what is ticked").disabled).toBe(false));
});

it("times and lists in words", () => {
  const now = new Date(2026, 11, 23, 15, 0);
  expect(whenWords(new Date(2026, 11, 23, 14, 10), now)).toBe("Today 14:10");
  expect(whenWords(new Date(2026, 11, 22, 9, 5), now)).toBe("Yesterday 09:05");
  expect(whenWords(new Date(2026, 11, 15, 19, 4), now)).toBe("Tue 15 Dec, 19:04");
  expect(whenWords(new Date(2025, 11, 16, 19, 4), now)).toBe("Tue 16 Dec 2025, 19:04");
  expect(differsWords(0)).toBe("The same as now");
  expect(listWords(["A", "B", "C"])).toBe("A, B and C");
});

it("says what a returned campaign won't see, ticks the maps too on request, and forgets it after Undo", async () => {
  await api.keep();
  expect(store.run("Delete", c.deleteCampaign("red"))).toBeNull();
  await store.flush();
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /things are different now$/ }));
  fireEvent.click(await box(/^What Red Table sees/));
  const missing = await screen.findByRole("group", { name: "What won't come back like this" });
  expect(missing).toHaveTextContent("The players of Red Table see nothing on the maps of The Vale");
  fireEvent.click(within(missing).getByRole("button", { name: /^Also tick .*The Vale/ }));
  await waitFor(() =>
    expect(screen.queryByRole("group", { name: "What won't come back like this" })).toBeNull(),
  );
  expect((await box(/^The Vale: maps/)).checked).toBe(true);
  fireEvent.click(await box(/^The Vale: maps/));
  await screen.findByRole("group", { name: "What won't come back like this" });
  await waitFor(() => expect(button("Bring back what is ticked").disabled).toBe(false));
  fireEvent.click(button("Bring back what is ticked"));
  const done = (await screen.findByText(/^Brought back: What Red Table sees/)).closest(
    "[role=status]",
  );
  expect(done).toHaveTextContent("see nothing on the maps of The Vale");
  act(() => void store.undo());
  await waitFor(() => expect(screen.queryByText(/^Brought back/)).toBeNull());
});

it("says in sentences what differs in the atlas's own files, with the lines behind a fold", async () => {
  await api.keep();
  expect(store.run("Fog", c.setMapState("red", "harbour", "unknown"))).toBeNull();
  expect(store.run("Move", c.movePin("valley", 0, [50, 50]))).toBeNull();
  await store.flush();
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /things are different now$/ }));
  await box(/^The Vale/);
  fireEvent.click(screen.getByRole("button", { name: /^What differs in What Red Table sees/ }));
  await screen.findByText("Harbour was found. Now it is not found.");
  fireEvent.click(screen.getByRole("button", { name: /^What differs in The Vale/ }));
  await screen.findByText("Different on Valley: the pin of The Miller.");
});

it("says what of the ocean does and doesn't come back when a map that lay on it is gone (R-99)", async () => {
  await api.keep();
  expect(store.run("Delete", c.deleteMap("valley"))).toBeNull();
  await store.flush();
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /things are different now$/ }));
  fireEvent.click(await box(/^The ocean, and where maps lie on it/));
  // Alone it would do nothing at all: it says so, instead of doing it.
  await screen.findByText(/^Nothing would change like this/);
  expect(button("Bring back what is ticked").disabled).toBe(true);
  const missing = screen.getByRole("group", { name: "What won't come back like this" });
  expect(missing).toHaveTextContent(
    "Valley isn't in the atlas now, so its place on the ocean won't come back. Tick the world too to bring back the map.",
  );
  fireEvent.click(within(missing).getByRole("button", { name: /^Also tick .*The Vale/ }));
  await waitFor(() => expect(screen.queryByText(/its place on the ocean won't/)).toBeNull());
  await waitFor(() => expect(button("Bring back what is ticked").disabled).toBe(false));
  fireEvent.click(button("Bring back what is ticked"));
  await screen.findByText(/^Brought back: where Valley lies on the ocean; The Vale: maps/);
});

it("names what of the ocean came back beside what didn't (R-99)", async () => {
  await api.keep();
  expect(store.run("Delete", c.deleteMap("valley"))).toBeNull();
  expect(store.run("Resize", resizeOcean(2000, 1000))).toBeNull();
  await store.flush();
  render(<Harness />);
  fireEvent.click(await screen.findByRole("button", { name: /things are different now$/ }));
  fireEvent.click(await box(/^The ocean, and where maps lie on it/));
  await waitFor(() => expect(button("Bring back what is ticked").disabled).toBe(false));
  fireEvent.click(button("Bring back what is ticked"));
  const done = (await screen.findByText(/^Brought back: the size and look of the ocean\./)).closest(
    "[role=status]",
  );
  expect(done).toHaveTextContent("its place on the ocean won't come back");
});
