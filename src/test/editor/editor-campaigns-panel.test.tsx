/** The Campaigns panel: warnings on names, and the campaign whose site is online. */
import path from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { checkSourceTexts } from "@/atlas/content/v2SourceSet";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { CampaignsPanel } from "@/editor/panels/CampaignsPanel";
import { readSourceFiles } from "../../../scripts/atlas/editor-routes/contentRoot";

const checked = checkSourceTexts(readSourceFiles(path.resolve("content-next")));
if (checked.ok === false) throw new Error(checked.issues[0].message);
const { set } = checked;

const show = (online?: string) => {
  const run = vi.fn(() => true);
  render(
    <CampaignsPanel
      set={set}
      notes={[]}
      online={online}
      verdictsFor={(id) => campaignVerdicts(set, [], id)}
      run={run}
      onShow={() => {}}
      onDelete={() => {}}
      onClose={() => {}}
    />,
  );
  return run;
};

it("warns while a new campaign's name is typed, and still lets the DM add it", () => {
  const run = show();
  expect(screen.queryByRole("status")).toBeNull();
  const form = within(screen.getByRole("button", { name: "Add campaign" }).closest("form")!);
  fireEvent.change(form.getByLabelText("Name"), { target: { value: "Quessaly" } });
  expect(screen.getByRole("status").textContent).toMatch(/world "Quessaly.*has this name too/);
  fireEvent.click(form.getByRole("button", { name: "Add campaign" }));
  expect(run).toHaveBeenCalled();
});

it("refuses a name too much like another campaign's while it is typed", () => {
  show();
  const add = screen.getByRole("button", { name: "Add campaign" });
  const name = within(add.closest("form")!).getByLabelText("Name");
  fireEvent.change(name, { target: { value: "Sandbox" } });
  expect(screen.getByRole("alert").textContent).toBe(
    'There is already a campaign called "Sandbox".',
  );
  expect(add).toBeDisabled();
});

it("the campaign whose site is online can't be deleted, and it says why", () => {
  show("main");
  expect(screen.getByRole("button", { name: "Delete Lantern Road" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Delete Sandbox" })).toBeEnabled();
  screen.getByText(/Your public site is the one of this campaign/);
});
