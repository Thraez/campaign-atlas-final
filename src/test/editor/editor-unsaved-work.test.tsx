/**
 * What the DM typed or changed is never lost or put on something else, in the
 * real editor page, store and dev-server routes; the canvas is left out.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CanvasCamera, CanvasView } from "@/atlas/canvas/AtlasCanvas";
import type { EditorApi, UploadedImage } from "@/editor/api";
import EditorPage from "@/editor/EditorPage";
import { editorServer } from "@/test/helpers/editorServer";

const current = vi.hoisted(() => ({
  api: null as unknown,
  canvas: null as null | { onViewChange?: (v: CanvasView, c: CanvasCamera) => void },
}));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<object>()),
  editorApi: new Proxy(
    {},
    { get: (_, key) => (current.api as Record<PropertyKey, unknown>)[key] },
  ) as EditorApi,
}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({
  AtlasCanvas: (props: NonNullable<typeof current.canvas>) => {
    current.canvas = props;
    return null;
  },
}));

let server: ReturnType<typeof editorServer>;
beforeEach(async () => {
  server = editorServer();
  current.api = server.api;
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
});
afterEach(async () => {
  cleanup();
  await server.close();
});

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const saved = () => screen.findByText("Saved", {}, { timeout: 5000 });
/** Type in a field and stay in it. */
const type = (el: HTMLElement, value: string) => {
  act(() => el.focus());
  fireEvent.change(el, { target: { value } });
};
/** Scrolling the wheel over the canvas goes to another map, and moves no focus. */
const openMap = (mapId: string) =>
  act(() => current.canvas!.onViewChange!({ kind: "map", mapId }, "fit"));

it("a name typed for one map stays with it when the wheel goes to another", async () => {
  openMap("oskmark");
  type(screen.getByLabelText("Name"), "Osk");
  openMap("tallowford");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Tallowford");
  await saved();
  const world = server.read("quessaly/_atlas/world.yaml");
  expect(world).toContain("name: Osk\n");
  expect(world).toContain("name: Tallowford\n");
});

it("closing the page asks first when a field was typed in and not left", async () => {
  openMap("oskmark");
  type(screen.getByLabelText("Name"), "Osk");
  const leave = new Event("beforeunload", { cancelable: true });
  act(() => void window.dispatchEvent(leave));
  expect(leave.defaultPrevented).toBe(true);
  await waitFor(() => expect(server.read("quessaly/_atlas/world.yaml")).toContain("name: Osk\n"));
});

it.each([
  ["its picture", "Choose a picture", "Typed meanwhile."],
  ["a picture for its text", "Picture", "Typed meanwhile.![[the-lantern-arch.png]]"],
])("keeps what is typed in a note while %s uploads", async (_, button, text) => {
  let arrive = (_: UploadedImage) => {};
  current.api = {
    ...server.api,
    upload: () => new Promise<UploadedImage>((done) => (arrive = done)),
  };
  click("Write note");
  fireEvent.change(screen.getByLabelText("Find a note"), { target: { value: "Saltmeadow" } });
  click(/^Saltmeadow/);
  await screen.findByRole("region", { name: "Saltmeadow" });
  click(button);
  fireEvent.change(screen.getByLabelText("Picture file"), {
    target: { files: [new File(["x"], "salt.png", { type: "image/png" })] },
  });
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
  fireEvent.change(box, { target: { value: "Typed meanwhile." } });
  await act(
    async () =>
    arrive({ path: "quessaly/_atlas/images/the-lantern-arch.png", src: "images/the-lantern-arch.png", hash: "h", width: 1, height: 1, bytes: 1 }), // prettier-ignore
  );
  expect(box.value).toBe(text);
  await saved();
  const file = server.read("quessaly/places/saltmeadow.md");
  expect(file).toContain(text);
  expect(file.includes("images/the-lantern-arch.png")).toBe(button !== "Picture");
});

it("undo with the Campaigns panel open doesn't break the page", async () => {
  click("Campaigns");
  const isles = () => within(screen.getByRole("region", { name: "Sandbox" })).getByText(/^Sees/);
  expect(isles().textContent).toMatch(/^Sees 2 of/);
  click("Close");
  openMap("skerrow-isles");
  fireEvent.change(screen.getByLabelText("Sandbox: found?"), { target: { value: "open" } });
  click("Campaigns");
  await waitFor(() => expect(isles().textContent).not.toMatch(/^Sees 2 of/));
  click("Undo: Change whether it is found");
  await waitFor(() => expect(isles().textContent).toMatch(/^Sees 2 of/));
});

it("an area being drawn stays hidden from a campaign that comes back meanwhile", async () => {
  click("Campaigns");
  const form = screen.getByRole("button", { name: "Add campaign" }).closest("form")!;
  fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Third" } });
  click("Add campaign");
  click("Undo: Add Third");
  click("Close");
  openMap("oskmark");
  click("Hide area");
  fireEvent.click(screen.getByLabelText("Sandbox"));
  click("Redo: Add Third");
  expect((await screen.findByLabelText<HTMLInputElement>("Third")).checked).toBe(true);
  expect(screen.getByLabelText<HTMLInputElement>("Sandbox").checked).toBe(false);
});
