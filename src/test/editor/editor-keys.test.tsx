import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { KeysPanel, keysUnsaved } from "@/editor/panels/KeysPanel";

afterEach(() => vi.unstubAllGlobals());

it("saves a new key, and merges when the file changed meanwhile", async () => {
  let disk: string | null = null;
  const posts: { world: string; text: string; baseHash: string | null }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ text: disk });
    posts.push(JSON.parse(init.body as string));
    if (posts.length === 1) {
      disk = "Brannoc: from-elsewhere\n";
      return Response.json({ error: "Conflict", detail: "the keys changed" }, { status: 409 });
    }
    disk = posts.at(-1)!.text;
    return Response.json({ ok: true });
  });
  render(<KeysPanel world="quessaly" name="Quessaly" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: /Add character/ }));
  fireEvent.change(screen.getByLabelText("Character name"), { target: { value: "Nib" } });
  fireEvent.click(screen.getByRole("button", { name: "Save keys" }));
  await screen.findByText(/changed on disk/);
  expect(posts[0]).toMatchObject({ world: "quessaly", baseHash: null });
  fireEvent.click(screen.getByRole("button", { name: "Save keys" }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1].baseHash).toMatch(/^sha256:/);
  expect(posts[1].text).toMatch(/Nib: .+/);
  expect(posts[1].text).toContain("Brannoc: from-elsewhere");
  // Until the save has ended: what is left unsaved would still count in the next test.
  await waitFor(() => expect(keysUnsaved()).toBe(false));
});

it("keeps what wasn't saved when the panel closes, says so, and puts it back over the file", async () => {
  let disk: string | null = "Brannoc: one\n";
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return Response.json({ text: disk });
    disk = (JSON.parse(init.body as string) as { text: string }).text;
    return Response.json({ ok: true });
  });
  const open = () => render(<KeysPanel world="skerrow" name="Skerrow" onClose={() => {}} />);
  const first = open();
  fireEvent.click(await screen.findByRole("button", { name: /Add character/ }));
  fireEvent.change(screen.getAllByLabelText("Character name").at(-1)!, {
    target: { value: "Nib" },
  });
  await screen.findByText(/These changes aren't saved yet/);
  expect(keysUnsaved()).toBe(true);
  first.unmount();
  expect(keysUnsaved()).toBe(true);
  disk = "Brannoc: one\nAda: two\n";
  open();
  await waitFor(() =>
    expect(
      screen
        .getAllByLabelText<HTMLInputElement>("Character name")
        .map((e) => e.value)
        .sort(),
    ).toEqual(["Ada", "Brannoc", "Nib"]),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save keys" }));
  await waitFor(() => expect(keysUnsaved()).toBe(false));
  expect(disk).toMatch(/Nib: .+/);
  expect(disk).toContain("Ada: two");
});

it("Retry keeps the rows that aren't saved, after a save or from the start (R-88)", async () => {
  let disk = "Brannoc: one\n";
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? Response.json({ error: "Conflict", detail: "the keys changed" }, { status: 409 })
      : Response.json({ text: disk }),
  );
  render(<KeysPanel world="tarn" name="Tarn" onClose={() => {}} />);
  const names = () =>
    screen.getAllByLabelText<HTMLInputElement>("Character name").map((e) => e.value);
  const add = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: /Add character/ }));
    fireEvent.change(screen.getAllByLabelText("Character name").at(-1)!, {
      target: { value: name },
    });
  };
  await screen.findByDisplayValue("Brannoc");
  add("Nib");
  disk = "Brannoc: one\nAda:\n  key: two\n";
  fireEvent.click(screen.getByRole("button", { name: "Save keys" }));
  await screen.findByText(/Not every entry/);
  add("Ossa");
  disk = "Brannoc: new\nAda: two\n";
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() => expect(names().sort()).toEqual(["Ada", "Brannoc", "Nib", "Ossa"]));
  expect(screen.getByText("new")).toBeInTheDocument();
  expect(keysUnsaved()).toBe(true);
  expect(screen.getByRole("button", { name: "Save keys" })).toBeEnabled();
});
