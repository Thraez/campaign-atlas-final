import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { KeysPanel } from "@/editor/panels/KeysPanel";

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
});
