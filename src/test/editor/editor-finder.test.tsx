import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { findEntries, Finder, type FinderEntry } from "@/editor/shell/Finder";

const run = vi.fn();
const entry = (label: string, words?: string[]): FinderEntry => ({
  id: label,
  label,
  kind: "Map",
  words,
  run: () => run(label),
});
const entries = [entry("Old Harbour"), entry("Harbour"), entry("Reedmere", ["The Harbour Lake"])];

it("puts names that start with the words first, then names, then other words", () => {
  expect(findEntries(entries, " harb").map((e) => e.label)).toEqual([
    "Harbour",
    "Old Harbour",
    "Reedmere",
  ]);
  expect(findEntries(entries, "zzz")).toEqual([]);
});

it("works from the keyboard alone, and closes before it goes there", () => {
  const onClose = vi.fn();
  render(<Finder entries={entries} from={null} onClose={onClose} />);
  const box = screen.getByRole("combobox");
  fireEvent.change(box, { target: { value: "harb" } });
  fireEvent.keyDown(box, { key: "ArrowDown" });
  expect(screen.getByRole("option", { selected: true }).textContent).toContain("Old Harbour");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("Old Harbour");
});
