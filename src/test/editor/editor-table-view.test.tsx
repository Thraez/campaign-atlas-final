/** R-123, part 5: what the editor's page tells the table when a hidden pin is let go. */
import { Children, isValidElement, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditorPage from "@/editor/EditorPage";
import { EmptyClickLayer } from "@/editor/canvas/ToolLayers";
import type { DmView } from "@/editor/table/types";
import { DEV_EDITOR_V2_PATHS as P } from "../../../scripts/atlas/devRoutes";
import { markKey } from "../../../scripts/atlas/table/hidSomething";
import { readDmView, whatTableGets } from "../../../scripts/atlas/table/whatTableGets";
import { editorServer } from "../helpers/editorServer";

const drawn = vi.hoisted((): { children?: ReactNode } => ({}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({
  AtlasCanvas: ({ children }: { children: ReactNode }) => {
    drawn.children = children;
    return null;
  },
}));

let server: ReturnType<typeof editorServer>;
let views: (DmView | null)[];
beforeEach(() => {
  server = editorServer();
  views = [];
  const { api } = server;
  const table = { run: "a", campaign: "sandbox", mode: "follow", windows: 1, shows: "2026-12-31" };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const at = new URL(url, "http://localhost");
    if (at.pathname === P.source) return Response.json(await api.source());
    if (at.pathname === P.notes) return Response.json({ notes: await api.notes() });
    if (at.pathname === P.note) return Response.json(await api.note(at.searchParams.get("path")!));
    if (at.pathname === P.tableView) views.push(readDmView(JSON.parse(String(init!.body))));
    if (at.pathname === P.table || at.pathname === P.tableView) return Response.json({ table });
    return Response.json({ images: [], audio: [], unusableAudio: [], text: "" });
  });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  await server.close();
});

it("an empty click with the text of a hidden pin's note open puts no card on the table", async () => {
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  const box = await screen.findByRole("combobox", { name: /^Find a map/ });
  fireEvent.change(box, { target: { value: "Marra Quillon" } });
  await act(async () => void fireEvent.keyDown(box, { key: "Enter" }));
  fireEvent.click(await screen.findByRole("button", { name: "Open the note Marra Quillon" }));
  const last = (by: object | null) =>
    waitFor(() => expect(views.at(-1)).toMatchObject({ place: "marra-quillon", by }), {
      timeout: 5000,
    });
  await last({ kind: "pin", x: 60, y: 180 });

  const empty = Children.toArray(drawn.children).find(
    (el) => isValidElement(el) && el.type === EmptyClickLayer,
  ) as { props: { onClick: () => void } };
  await act(async () => empty.props.onClick());
  // The text is still open, and nothing says any more where it came from.
  await last(null);
  const hidden = {
    ocean: true,
    maps: new Set(["oskmark"]),
    notes: new Set(["marra-quillon"]),
    spots: new Set<string>(),
    marks: new Set<string>(),
  };
  const marks = new Map([[markKey("oskmark", "marra-quillon"), "pin"]] as const);
  expect(whatTableGets(views.at(-1)!, hidden, marks)).toEqual({
    send: null,
    blocked: { kind: "pin", id: "marra-quillon" },
  });
});
