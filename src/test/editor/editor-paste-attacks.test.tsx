/** Paste notes: a DM-only part never names a note, and a tick is for what the DM read (review of R-65). */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ImportLine, ImportRequest } from "@/atlas/sync/importLine";
import type { ImportApi } from "@/editor/importApi";
import { PasteNotesPanel } from "@/editor/panels/PasteNotesPanel";
import type { EditorStore } from "@/editor/store";

afterEach(cleanup);

const open = (lineFor: (d: { title?: string; filename: string }) => Partial<ImportLine>) => {
  const check = vi.fn(async (req: ImportRequest) => ({
    unchanged: 0,
    folders: ["lore"],
    lines: req.drafts!.map((d): ImportLine => ({
      key: d.key,
      what: "update",
      title: d.title ?? d.filename.replace(/\.md$/, ""),
      id: "x",
      type: "lore",
      path: "quessaly/lore/x.md",
      visibility: "player",
      canTick: true,
      ticked: false,
      stamp: "s",
      ...lineFor(d),
    })),
  }));
  render(
    <PasteNotesPanel
      store={{ importUndone: () => false } as unknown as EditorStore}
      worlds={[{ id: "quessaly", name: "Quessaly" }]}
      world="quessaly"
      isPublic={false}
      unplaced={[]}
      onPlace={() => {}}
      onClose={() => {}}
      api={{ check } as unknown as ImportApi}
    />,
  );
  return check;
};
const paste = (text: string) => {
  fireEvent.change(screen.getByLabelText("Paste a note's text"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Add this text" }));
};

it.each([
  "%% The baron did it %%\nLow tide.\n",
  "%%\nThe baron did it\n%%\n# Low tide.\n",
  ":::dm\nThe baron did it\n:::\nLow tide.\n",
  "<!-- The baron did it -->\nLow tide.\n",
])("names pasted text by its first line outside the DM-only parts: %j", async (text) => {
  const check = open(() => ({}));
  paste(text);
  await waitFor(() => expect(check).toHaveBeenCalled());
  expect(check.mock.calls[0][0].drafts![0].filename).toBe("Low tide..md");
});

it("asks again when a new title makes the note another one, held for another reason", async () => {
  open((d) =>
    d.title === "Marra"
      ? { id: "marra", hold: "secrecy-increase", was: "dm" }
      : { id: "gilda", hold: "written-here", was: "player" },
  );
  paste("Gilda");
  const box = await screen.findByRole("checkbox", { name: "Import Gilda" });
  await waitFor(() => expect(box).toBeEnabled());
  fireEvent.click(box);
  expect(box).toBeChecked();
  const title = screen.getByLabelText("Title");
  fireEvent.change(title, { target: { value: "Marra" } });
  fireEvent.blur(title);
  await screen.findByText(/Ticking it shows it to players/);
  expect(screen.getByRole("checkbox", { name: "Import Marra" })).not.toBeChecked();
});
