/** The editor's frame: the task bar, whose eyes the map is seen through, folded parts. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FirstSteps } from "@/editor/panels/FirstSteps";
import { Choice, Fold } from "@/editor/panels/fields";
import { MapKey } from "@/editor/shell/MapKey";
import { TaskBar, TASKS } from "@/editor/shell/TaskBar";

afterEach(() => localStorage.clear());

it("the task bar has every task once, and none is ever off", () => {
  render(<TaskBar active={null} onPick={() => {}} />);
  expect(screen.getAllByRole("button").map((b) => b.textContent)).toHaveLength(TASKS.length);
  for (const { label } of TASKS) expect(screen.getByRole("button", { name: label })).toBeEnabled();
  within(screen.getByRole("group", { name: "On a map" })).getByRole("button", { name: "Fog" });
});

it("a task that closes gives the keyboard back to its button, unless it is in use elsewhere", () => {
  const bar = (active: string | null) => (
    <>
      <TaskBar active={active} onPick={() => {}} />
      <input aria-label="Elsewhere" />
    </>
  );
  const { rerender } = render(bar("fog"));
  rerender(bar(null));
  expect(screen.getByRole("button", { name: "Fog" })).toHaveFocus();
  rerender(bar("fog"));
  screen.getByLabelText("Elsewhere").focus();
  rerender(bar(null));
  expect(screen.getByLabelText("Elsewhere")).toHaveFocus();
});

it("the key names the campaign, and leads back to everything", () => {
  const all = vi.fn();
  const { rerender, container } = render(
    <MapKey campaign="Lantern Road" onMap={false} onShowAll={all} />,
  );
  expect(container).toHaveTextContent("As Lantern Road sees it.");
  fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
  expect(all).toHaveBeenCalledOnce();
  rerender(<MapKey campaign={null} onMap onShowAll={all} />);
  expect(container).toHaveTextContent("hidden from players");
  rerender(<MapKey campaign={null} onMap={false} onShowAll={all} />);
  expect(container).toBeEmptyDOMElement();
});

const toggle = (d: HTMLDetailsElement, open: boolean) => {
  d.open = open;
  fireEvent(d, new Event("toggle"));
};

it("a folded part stays as it was left, for the next thing picked", () => {
  const first = render(<Fold title="Look">inside</Fold>);
  const part = () => screen.getByText("Look").closest("details")!;
  expect(part().open).toBe(false);
  toggle(part(), true);
  first.unmount();
  render(<Fold title="Look">inside</Fold>);
  expect(part().open).toBe(true);
});

it("the first steps are open until the DM folds them", () => {
  const first = render(<FirstSteps />);
  const part = () => screen.getByText("First steps").closest("details")!;
  expect(part().open).toBe(true);
  toggle(part(), false);
  first.unmount();
  render(<FirstSteps />);
  expect(part().open).toBe(false);
});

it("the first step is to add a map while there is none", () => {
  const { rerender } = render(<FirstSteps empty />);
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(/^Add your first map/);
  rerender(<FirstSteps />);
  expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(/^Open a map/);
});

it("a choice says which one is on", () => {
  const pick = vi.fn();
  const options = [
    { value: "a", label: "Reveal" },
    { value: "b", label: "Cover" },
  ] as const;
  render(<Choice label="How" value="a" options={options} onChange={pick} />);
  expect(screen.getByRole("button", { name: "Reveal" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Cover" }));
  expect(pick).toHaveBeenCalledWith("b");
});
