/** Secrets, the lists while typing and the shortcuts in the note editor (R-72), in the real page, store and routes. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { EditorApi } from "@/editor/api";
import EditorPage from "@/editor/EditorPage";
import { noteSecrets } from "@/atlas/content/noteSecrets";
import { editorServer } from "@/test/helpers/editorServer";

const current = vi.hoisted(() => ({ api: null as unknown }));
vi.mock("@/editor/api", async (original) => ({
  ...(await original<object>()),
  editorApi: new Proxy(
    {},
    { get: (_, key) => (current.api as Record<PropertyKey, unknown>)[key] },
  ) as EditorApi,
}));
vi.mock("@/atlas/canvas/AtlasCanvas", () => ({ AtlasCanvas: () => null }));

const HASKEL = "quessaly/npcs/haskel-thimbleby.md";
const KEY = "invented-key-ada-7c1e";
let server: ReturnType<typeof editorServer>;

beforeEach(() => {
  server = editorServer();
  current.api = server.api;
  // Only the player keys are read with fetch here.
  vi.stubGlobal("fetch", async () => Response.json({ text: `Ada Quill: ${KEY}\n` }));
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await server.close();
});

const click = (name: string | RegExp) => {
  const b = screen.getByRole("button", { name });
  fireEvent.mouseDown(b);
  fireEvent.click(b);
};
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Text" });
const saved = () =>
  waitFor(() => expect(screen.getByText("Saved")).toBeTruthy(), { timeout: 5000 });
const onDisk = () => noteSecrets(server.read(HASKEL));
const change = (label: string, value: string) => {
  const field = screen.getByLabelText<HTMLInputElement>(label);
  act(() => field.focus());
  fireEvent.change(field, { target: { value } });
  act(() => field.blur());
};
async function openHaskel() {
  render(<EditorPage />);
  await screen.findByRole("navigation", { name: "Tasks" });
  click("Write note");
  click(/^Haskel Thimbleby/);
  await screen.findByRole("region", { name: "Haskel Thimbleby" });
}

it("a secret for one character: added, filled in, saved, and taken out again step by step", async () => {
  await openHaskel();
  expect(screen.queryByText(/anyone can read them, DM only notes too/)).toBeNull();
  const before = box().value;
  click("For one character");
  // Its first field is ready, and the note says that its file is public.
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByLabelText("Who can open it")),
  );
  expect(screen.getByText(/anyone can read them, DM only notes too/)).toBeTruthy();
  expect(box().value).toMatch(/\{\{secret:s-[0-9a-f]{8}\}\}$/);
  expect(screen.getByText(/Choose the character it is for/)).toBeTruthy();
  await screen.findByRole("option", { name: "Ada Quill" });
  fireEvent.change(screen.getByLabelText("Who can open it"), {
    target: { value: "for Ada Quill" },
  });
  change("Hidden text", "Your uncle paid the ferryman.");
  expect(screen.queryByText(/Not on the site yet/)).toBeNull();
  await saved();
  expect(onDisk()).toMatchObject([
    { lock: "character", who: "Ada Quill", reveal: "Your uncle paid the ferryman." },
  ]);
  // The key itself is nowhere on the page or in the note.
  expect(document.body.innerHTML).not.toContain(KEY);
  expect(server.read(HASKEL)).not.toContain(KEY);

  click(/^Undo: /);
  expect(screen.getByLabelText<HTMLTextAreaElement>("Hidden text").value).toBe("");
  click(/^Redo: /);
  click("Remove: Secret for Ada Quill");
  expect(box().value.trim()).toBe(before.trim());
  await saved();
  expect(onDisk()).toEqual([]);
});

it("a password secret shows players the hint alone, and one with no place is said to be lost", async () => {
  await openHaskel();
  click("Behind a password");
  change("Password", "seven grey herons");
  change("Players see this before it is open", "Knock.");
  change("Hidden text", "The third stone turns.");
  click("Preview");
  const preview = () => screen.getByTestId("note-preview").textContent;
  expect(preview()).toContain("The third stone turns.");
  fireEvent.change(screen.getByLabelText("Read it as"), { target: { value: "main" } });
  expect(preview()).toContain("Knock.");
  expect(preview()).not.toMatch(/third stone|grey herons/);
  // From the preview straight to its place in the text.
  click("Show its place in the text");
  const { value, selectionStart, selectionEnd } = box();
  expect(value.slice(selectionStart, selectionEnd)).toMatch(/^\{\{secret:.+\}\}$/);
  fireEvent.change(box(), { target: { value: "Only this." } });
  expect(screen.getByText(/no place in the text, so players can't find it/)).toBeTruthy();
  click("Put it in the text");
  expect(box().value).toMatch(/^Only this\.\n\n\{\{secret:/);
});

it("a character with no key is named, and Player keys leads back to the note", async () => {
  server.put(
    HASKEL,
    server
      .read(HASKEL)
      .replace("atlas:\n", "atlas:\n  secrets:\n    - { id: s, for: Tam Rusk, reveal: Hidden. }\n"),
  );
  await openHaskel();
  expect(await screen.findByText(/Tam Rusk has no player key yet/)).toBeTruthy();
  click("Player keys");
  const keys = await screen.findByRole("region", { name: /^Player keys/ });
  fireEvent.click(within(keys).getByRole("button", { name: "Close" }));
  await screen.findByRole("region", { name: "Haskel Thimbleby" });
});

it("offers pictures after ![[, never a map's own image", async () => {
  await openHaskel();
  act(() => box().focus());
  fireEvent.change(box(), { target: { value: "![[" } });
  const list = await screen.findByRole("listbox", { name: "Pictures to show" });
  const names = within(list).getAllByRole("option").map((o) => o.textContent); // prettier-ignore
  expect(names).toEqual(["the-lantern-arch.png"]);
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(box().value).toBe("![[the-lantern-arch.png]]");
});

it("Ctrl+B, Ctrl+I and Ctrl+K work on what is selected", async () => {
  await openHaskel();
  act(() => box().focus());
  const press = (key: string) => {
    fireEvent.change(box(), { target: { value: "word" } });
    box().setSelectionRange(0, 4);
    fireEvent.keyDown(box(), { key, ctrlKey: true });
    return box().value;
  };
  expect([press("b"), press("i"), press("k")]).toEqual(["**word**", "*word*", "[[word]]"]);
});
