import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as w from "@/editor/model/world";
import type { Command } from "@/editor/model/commands";
import { WorldPanel } from "@/editor/panels/WorldPanel";
import { runCommand, testSet } from "../helpers/editorSet";

const Q = "quessaly";
const world = (s: SourceSet) => s.worlds.get(Q)!;

describe("world commands", () => {
  it("rename only the world named, and refuse an empty name", () => {
    const set = testSet();
    const next = runCommand(set, w.renameWorld(Q, " Reedland "));
    expect(world(next).world).toEqual({ id: Q, name: "Reedland" });
    expect(next.worlds.get("skerrow")).toBe(set.worlds.get("skerrow"));
    expect(() => w.renameWorld(Q, " ")(set)).toThrow("name");
  });

  it("keep a calendar the build can read, and drop one with nothing in it", () => {
    const calendar = { epochName: "AS", months: [{ name: "Longnight", days: 31 }] };
    const next = runCommand(testSet(), w.setCalendar(Q, calendar));
    expect(world(next).calendar).toMatchObject(calendar);
    expect(world(runCommand(next, w.setCalendar(Q, { name: " ", months: [] }))).calendar).toBe(
      undefined,
    );
    const bad = (m: { name: string; days: number }) => () =>
      w.setCalendar(Q, { months: [m] })(next);
    expect(bad({ name: "", days: 3 })).toThrow("name");
    expect(bad({ name: "A", days: 0 })).toThrow("days");
    expect(bad({ name: "A", days: 1.5 })).toThrow("days");
  });

  it("an emptied credit is gone, not a broken file", () => {
    const src = "images/oskmark.png";
    const next = runCommand(testSet(), w.setAssetCredit(Q, src, { credit: "Art by Nib" }));
    expect(world(next).assetCredits?.[src]).toEqual({ credit: "Art by Nib", enabled: true });
    const off = runCommand(next, w.setAssetCredit(Q, src, { enabled: false }));
    expect(world(off).assetCredits?.[src]).toEqual({ credit: "Art by Nib", enabled: false });
    expect(world(runCommand(off, w.setAssetCredit(Q, src, { credit: " " }))).assetCredits).toEqual(
      world(testSet()).assetCredits,
    );
  });

  it("the ocean can grow, but not shrink over a map", () => {
    const set = testSet();
    const { ocean } = runCommand(set, w.resizeOcean(9000, 8000)).atlas;
    expect(ocean).toMatchObject({ width: 9000, height: 8000, sea: set.atlas.ocean.sea });
    expect(() => w.resizeOcean(10, 10)(set)).toThrow("cut off");
    expect(() => w.resizeOcean(0, 10)(set)).toThrow("size");
  });
});

describe("the world panel", () => {
  afterEach(() => vi.unstubAllGlobals());

  function Harness({
    onRun,
    start = testSet,
  }: {
    onRun?: (label: string) => void;
    start?: () => SourceSet;
  }) {
    const [set, setSet] = useState(start);
    const run = (label: string, c: Command) => {
      onRun?.(label);
      setSet(runCommand(set, c));
      return true;
    };
    return (
      <>
        <WorldPanel world={world(set)} run={run} onKeys={() => {}} onClose={() => {}} />
        <pre data-testid="world">{JSON.stringify(world(set))}</pre>
      </>
    );
  }
  const now = () => JSON.parse(screen.getByTestId("world").textContent!);
  const type = (label: string, value: string) => {
    const el = screen.getByLabelText(label);
    fireEvent.change(el, { target: { value } });
    fireEvent.keyDown(el, { key: "Enter" });
  };

  it("names the world, the months and the epoch", () => {
    render(<Harness start={() => runCommand(testSet(), w.setCalendar(Q, { months: [] }))} />);
    type("Name", "Reedland");
    fireEvent.click(screen.getByRole("button", { name: "Add a month" }));
    type("Month 1", "Longnight");
    type("Days", "31");
    type("What years are counted from", "AS");
    expect(now().world.name).toBe("Reedland");
    expect(now().calendar).toEqual({
      epochName: "AS",
      months: [{ name: "Longnight", days: 31 }],
    });
  });

  it("a slider is one change, made when it is let go", () => {
    const labels: string[] = [];
    render(<Harness onRun={(l) => labels.push(l)} />);
    const slider = screen.getByLabelText(/^Waves/);
    fireEvent.input(slider, { target: { value: "0.5" } });
    fireEvent.input(slider, { target: { value: "0.8" } });
    expect(labels).toEqual([]);
    fireEvent.change(slider, { target: { value: "0.8" } });
    expect(labels).toHaveLength(1);
    expect(now().water.intensity).toBe(0.8);
  });

  it("credits a picture found in the world's folder", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json({ images: ["images/raven.webp"], audio: [], unusableAudio: [] }),
    );
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Credit each picture" }));
    await waitFor(() => screen.getByLabelText("raven.webp"));
    type("raven.webp", "Art by Nib");
    expect(now().assetCredits["images/raven.webp"].credit).toBe("Art by Nib");
  });
});
