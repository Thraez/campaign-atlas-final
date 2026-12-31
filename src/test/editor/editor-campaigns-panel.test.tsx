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
const all = checked.set;
/** One campaign, with the world's own name. */
const alone = () => {
  const main = { ...all.campaigns.get("main")!, name: all.worlds.get("quessaly")!.world.name };
  return {
    ...all,
    atlas: { ...all.atlas, campaigns: ["main"] },
    campaigns: new Map([["main", main]]),
  };
};

const show = (online?: string, set = all) => {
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

it("a first campaign with the world's name gets another one where the second is added (R-131)", () => {
  const run = show(undefined, alone());
  // Alone it may have it.
  expect(screen.queryByRole("status")).toBeNull();
  const form = within(screen.getByRole("button", { name: "Add campaign" }).closest("form")!);
  fireEvent.change(form.getByLabelText("Name"), { target: { value: "Friday Table" } });
  expect(screen.getByRole("status")).toHaveTextContent(/^Give "Quessaly.*has this name too/);
  const field = form.getByLabelText(/^New name for Quessaly/);
  fireEvent.change(field, { target: { value: "Lantern Road" } });
  fireEvent.blur(field);
  expect(run).toHaveBeenCalledWith("Rename campaign", expect.any(Function));
  expect(form.getByLabelText("Name")).toHaveValue("Friday Table");
});

it("Enter in that field renames the first campaign and adds none (R-131)", () => {
  const run = show(undefined, alone());
  const form = within(screen.getByRole("button", { name: "Add campaign" }).closest("form")!);
  fireEvent.change(form.getByLabelText("Name"), { target: { value: "Friday Table" } });
  const field = form.getByLabelText(/^New name for Quessaly/);
  fireEvent.change(field, { target: { value: "Lantern Road" } });
  // False: the browser doesn't go on to submit the form.
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run).toHaveBeenCalledWith("Rename campaign", expect.any(Function));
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
