/** The DM's bar of the table window (R-123, part 5), on a server played by `fake`. */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TableApi } from "@/editor/table/api";
import { TableBar } from "@/editor/table/TableBar";
import type { TableInfo } from "@/editor/table/types";
import { tableToo, useTable, viewForTable, type Looking } from "@/editor/table/useTable";

const TWO = [
  { id: "main", name: "Lantern Road" },
  { id: "sandbox", name: "Sandbox" },
];
const INFO: TableInfo = {
  run: "a",
  campaign: "sandbox",
  name: "Sandbox",
  mode: "follow",
  before: "follow",
  url: "http://127.0.0.1:4290/",
  windows: 1,
  building: false,
  shows: "2026-12-31T19:14:00Z",
  ready: false,
  hid: false,
  dark: false,
  blocked: null,
  late: false,
  failed: null,
};
const at = (x: number): Looking => ({
  view: { kind: "map", mapId: "m" },
  camera: { center: [x, 0], zoom: 0 },
  size: { width: 10, height: 10 },
  place: null,
  by: null,
});
const STAGE = {
  current: Object.defineProperties(document.createElement("div"), {
    clientWidth: { value: 10 },
    clientHeight: { value: 10 },
  }),
};

function fake(first: Partial<TableInfo> | null) {
  const server = {
    now: first && { ...INFO, ...first },
    views: [] as number[],
    /** While set, a view waits here. */
    wait: null as Promise<void> | null,
  };
  const api: TableApi = {
    info: async () => server.now,
    open: vi.fn(async (campaign) => (server.now = { ...INFO, campaign })),
    view: async (v) => {
      server.views.push(v.center[0]);
      await server.wait;
      return server.now;
    },
    mode: vi.fn(async (mode) => (server.now = { ...server.now!, mode })),
    show: vi.fn(async () => server.now),
    close: vi.fn(async () => (server.now = null)),
  };
  return { server, api };
}
const onShow = vi.fn();
const save = vi.fn(async (): Promise<string | null> => null);
interface BarProps {
  api: TableApi;
  campaign?: string;
  x?: number;
  unsaved?: boolean;
}
function Bar({ api, campaign = "", x = 0, unsaved = false }: BarProps) {
  const table = useTable({ looking: at(x), stage: STAGE, save, unsaved, api });
  return (
    <>
      <button onClick={() => table.open(table.info?.campaign ?? campaign)}>Table</button>
      <TableBar
        table={table}
        campaigns={TWO}
        nameOf={(b) => `<${b.id}>`}
        canShow={() => true}
        onShow={onShow}
      />
    </>
  );
}
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass();
};
const status = () => screen.getByRole("status").textContent;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("asks for which campaign when none is chosen, saves first, and shows the way to the window", async () => {
  const { api } = fake(null);
  render(<Bar api={api} />);
  await pass();
  expect(screen.queryByRole("region")).toBeNull();
  await press("Table");
  expect(api.open).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Whose table is it?"), { target: { value: "main" } });
  await pass();
  expect(save).toHaveBeenCalledTimes(1);
  expect(api.open).toHaveBeenCalledWith("main");
  screen.getByText("Lantern Road");
  const link = screen.getByRole("link", { name: "Open the window" });
  expect(link.getAttribute("href")).toBe(INFO.url);
  expect(link.getAttribute("rel")).toContain("noopener");
});

it("opens nothing while the last change isn't saved", async () => {
  const { api } = fake(null);
  save.mockResolvedValueOnce("Not saved.");
  render(<Bar api={api} campaign="main" />);
  await press("Table");
  expect(api.open).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Not saved.");
});

it("sends one view at a time, and after it the latest one only", async () => {
  const { api, server } = fake({});
  let go = () => {};
  server.wait = new Promise<void>((r) => (go = r));
  const { rerender } = render(<Bar api={api} x={1} />);
  await pass(1);
  await pass(1);
  for (const x of [2, 3, 4]) {
    rerender(<Bar api={api} x={x} />);
    await pass(10);
  }
  expect(server.views).toEqual([1]);
  go();
  await pass();
  expect(server.views).toEqual([1, 4]);
});

it("sends its view again to a server that started again", async () => {
  const { api, server } = fake({});
  render(<Bar api={api} x={1} />);
  await pass();
  await pass(3000);
  expect(server.views).toEqual([1]);
  server.now = { ...INFO, run: "b" };
  await pass(1100);
  await pass(10);
  expect(server.views).toEqual([1, 1]);
});

it("says which place players don't have, to the DM", async () => {
  const { api, server } = fake({ blocked: { kind: "map", id: "thornhold" } });
  const { rerender } = render(<Bar api={api} />);
  await pass();
  expect(status()).toBe("Players don't have <thornhold>. The table stays where it was.");
  server.now = { ...INFO, blocked: { kind: "note", id: "nib" } };
  await pass(1100);
  expect(status()).toBe("Players don't have <nib>. It shows no card.");
  const blocked = { kind: "pin", id: "nib" } as const;
  server.now = { ...INFO, blocked };
  await pass(1100);
  expect(status()).toBe("Players don't have the pin of <nib>. The table stays where it was.");
  server.now = { ...INFO, blocked: { ...blocked, noNote: true } };
  await pass(1100);
  expect(status()).toBe(
    "The note <nib> is hidden from players, and so is its pin. The table stays where it was.",
  );
  server.now = { ...INFO, blocked: { kind: "card", id: "nib" } };
  await pass(1100);
  expect(status()).toBe(
    "<nib> has a pin or an area your players don't have. To show its card, pick one they have.",
  );
  // It may be one that was only just placed or moved.
  server.now = { ...INFO, blocked, building: true };
  await pass(1100);
  expect(status()).toBe("The table doesn't have the pin of <nib>. Your change is on its way.");
  // Not even saved.
  server.now = { ...INFO, blocked };
  rerender(<Bar api={api} unsaved />);
  await pass(1100);
  expect(status()).toBe("The table doesn't have the pin of <nib>. Your change is on its way.");
});

it("says how the table stands", async () => {
  const { api, server } = fake({ shows: null, building: true, dark: true });
  render(<Bar api={api} />);
  await pass();
  expect(status()).toBe("Getting the table ready. It is dark until then");
  for (const [now, text] of [
    [{}, "On the table"],
    [{ windows: 0 }, "No table window is open"],
    [{ shows: null, hid: true, dark: true }, "The table is dark until the change is in"],
    // After a restart: nothing was hidden.
    [
      { mode: "hold", shows: null, ready: true, dark: true },
      "Ready to show. The table is dark until then",
    ],
    // Its window was loaded anew, and may not have the old text again.
    [{ mode: "hold", ready: true, dark: true }, "Ready to show. The table is dark until then"],
    [{ mode: "hold", building: true, dark: true }, "The table is dark until the change is in"],
    [{ mode: "blank", dark: true }, "The table is dark"],
    [{ mode: "blank", ready: true, dark: true }, "The table is dark. A new version is ready"],
    [{ mode: "hold", ready: true }, "Ready to show"],
  ] as const) {
    server.now = { ...INFO, ...now };
    await pass(1100);
    expect(status()).toBe(text);
  }
  await press("Show now");
  expect(api.show).toHaveBeenCalled();
  await press("Follow me");
  expect(api.mode).toHaveBeenLastCalledWith("follow");
});

it("takes Show now away until the last change is saved and the server was asked after it", async () => {
  const { api, server } = fake({ mode: "hold", ready: true });
  const { rerender } = render(<Bar api={api} />);
  await pass();
  screen.getByRole("button", { name: "Show now" });
  rerender(<Bar api={api} unsaved />);
  const gone = () => expect(screen.queryByRole("button", { name: "Show now" })).toBeNull();
  gone();
  expect(status()).toBe("Your last change isn't saved yet");
  await pass(1100);
  gone();
  // Saved: what the server said before doesn't count.
  server.now = { ...server.now!, ready: false, building: true };
  rerender(<Bar api={api} />);
  gone();
  await pass();
  gone();
  expect(status()).toBe("On the table. Your change is on its way");
  server.now = { ...server.now!, ready: true, building: false };
  await pass(1100);
  screen.getByRole("button", { name: "Show now" });
});

it("Blank goes back to what it was", async () => {
  const { api } = fake({ mode: "blank", before: "hold" });
  render(<Bar api={api} />);
  await pass();
  await press("Blank");
  expect(api.mode).toHaveBeenLastCalledWith("hold");
});

it("a failed version says what is still on the table, why, and where to put it right", async () => {
  const target = { kind: "note", note: "b" } as const;
  const { api } = fake({ failed: [{ message: "Two places share a name.", target }] });
  render(<Bar api={api} />);
  await pass();
  expect(screen.getByRole("alert").textContent).toMatch(
    /^The table still shows the version from \d.*\. Two places share a name\.$/,
  );
  await press("Show in editor");
  expect(onShow).toHaveBeenCalledWith(target);
});

it("gives the table the ground the DM sees", () => {
  const size = { width: 1000, height: 600 };
  const stage = { clientWidth: 800, clientHeight: 400 };
  expect(
    viewForTable({ view: { kind: "ocean" }, camera: "fit", size, place: null, by: null }, stage),
  ).toEqual({ map: null, center: [500, 300], span: [1000, 600], place: null, by: null });
  const camera = { center: [10, 20] as [number, number], zoom: 1 };
  const by = { kind: "pin", x: 1, y: 2 } as const;
  expect(
    viewForTable({ view: { kind: "map", mapId: "m" }, camera, size, place: "n", by }, stage),
  ).toEqual({ map: "m", center: [10, 20], span: [400, 200], place: "n", by });
});

it("says when a campaign's table gets what its players get later", () => {
  expect(tableToo(null, "main")).toBe("");
  expect(tableToo(INFO, "main")).toBe("");
  expect(tableToo(INFO, "sandbox")).toMatch(/by itself/);
  expect(tableToo({ ...INFO, mode: "blank", before: "hold" }, "sandbox")).toMatch(/Show now/);
});
