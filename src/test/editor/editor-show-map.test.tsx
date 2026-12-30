/** Showing players the map their pin opens (R-125, step 4): nothing comes out that wasn't listed. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import { planShowMap, type MapPlan } from "@/editor/model/showMap";
import { seenBy } from "@/editor/model/showMany";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { PinOpensMap } from "@/editor/panels/PinOpensMap";
import { ShowMapDialog } from "@/editor/panels/ShowMapDialog";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

afterEach(cleanup);
const Q = "quessaly-world";
const B = "brindlecross";

const seen = (set: SourceSet, campaign: string) =>
  [
    ...seenBy(
      { set, notes: TEST_NOTES },
      campaignVerdicts(set, TEST_NOTES, campaign),
      campaign,
    ).keys(),
  ].sort();
const ask = (set: SourceSet, campaign: string, map = B) =>
  planShowMap({ set, notes: TEST_NOTES }, campaign, map);
const plan = (set: SourceSet, campaign: string, map = B): MapPlan => {
  const p = ask(set, campaign, map);
  if ("why" in p) throw new Error(p.why);
  return p;
};
/** The set with campaign `id`'s entry for a map changed. */
const withEntry = (set: SourceSet, id: string, map: string, entry: object | undefined) => {
  const was = set.campaigns.get(id)!;
  const maps = { ...was.maps } as Record<string, object>;
  if (entry) maps[map] = entry;
  else delete maps[map];
  return {
    ...set,
    campaigns: new Map(set.campaigns).set(id, { ...was, maps } as typeof was),
  } as SourceSet;
};

/** With something seen on the map itself. */
const withDocks = () =>
  runCommand(
    testSet(),
    c.addRegion(
      B,
      "docks",
      "The Docks",
      [
        [10, 10],
        [90, 10],
        [90, 90],
      ],
      new Set(),
    ),
  );

describe("what showing a map does", () => {
  it("lists exactly what comes out, and the other campaign gets nothing", () => {
    const set = withDocks();
    const p = plan(set, "sandbox");
    const after = runCommand(set, p.command);
    const had = seen(set, "sandbox");
    expect([...p.along.map((x) => x.key), `map ${B}`].sort()).toEqual(
      seen(after, "sandbox").filter((k) => !had.includes(k)),
    );
    expect(p.along.map((x) => x.name)).toContain("The Docks");
    expect(seen(after, "main")).toEqual(seen(set, "main"));
    expect(campaignVerdicts(after, TEST_NOTES, "sandbox").map(B)).toBeNull();
  });

  it("lists the sound of an area, which has no line of its own elsewhere", () => {
    let set = testSet();
    set = runCommand(set, c.setVisibility({ kind: "map", mapId: "oskmark" }, "main", "dm"));
    const names = plan(set, "main", "oskmark").along.map((x) => `${x.what} ${x.name}`);
    expect(names).toContain("area Reedmere");
    expect(names.some((n) => n.startsWith("sound ") && n.includes("Reedmere"))).toBe(true);
    // A map inside it, hidden until now only because it is.
    expect(names).toContain("map Brindlecross");
  });

  it("lists the world when none of its maps was seen", () => {
    let set = testSet();
    for (const m of ["skerrow-isles", "hookhaven"])
      set = runCommand(set, c.setMapState("main", m, "unknown"));
    const p = plan(set, "main", "skerrow-isles");
    expect(p.along.filter((x) => x.what === "world")).toHaveLength(1);
  });

  it("shows a map its campaign doesn't list whole, and keeps fog painted earlier", () => {
    const shown = (set: SourceSet) =>
      runCommand(set, plan(set, "sandbox").command).campaigns.get("sandbox")!.maps[B];
    expect(shown(withEntry(testSet(), "sandbox", B, undefined))).toEqual({ state: "open" });
    const reveals = [
      [
        [0, 0],
        [50, 0],
        [50, 50],
      ],
    ];
    const fog = withEntry(testSet(), "sandbox", B, { state: "unknown", reveals });
    expect(plan(fog, "sandbox").fogged).toBe(true);
    expect(shown(fog)).toEqual({ state: "fogged", reveals });
  });

  it("gives the reason when something else hides the map", () => {
    // Under sandbox's fog, and inside a hidden area.
    for (const map of ["tallowford", "mirefold"]) {
      const set = runCommand(
        testSet(),
        c.setVisibility({ kind: "map", mapId: map }, "sandbox", "dm"),
      );
      expect(ask(set, "sandbox", map)).toEqual({ why: expect.stringMatching(/\w/) });
    }
  });
});

describe("the button on a pin", () => {
  const open = (set: SourceSet) => {
    const onShowMap = vi.fn();
    render(
      <PinOpensMap
        set={set}
        map={c.findMap(set, Q)!.map}
        index={0}
        pin={c.findMap(set, Q)!.map.pins![0]!}
        verdictsFor={(x) => campaignVerdicts(set, TEST_NOTES, x)}
        onChange={vi.fn()}
        onOpen={vi.fn()}
        onAdd={vi.fn()}
        planMap={(campaign, map) => ask(set, campaign, map)}
        onShowMap={onShowMap}
      />,
    );
    return onShowMap;
  };

  it("asks for the campaign that has the pin but not the map, and only that one", () => {
    const onShowMap = open(testSet());
    expect(screen.queryByRole("button", { name: /Show the map to Lantern Road/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show the map to Sandbox…" }));
    expect(onShowMap).toHaveBeenCalledWith("sandbox", B);
  });

  it("is a reason instead when showing can't be enough", () => {
    open(runCommand(testSet(), c.setPinOpens(Q, 0, "tallowford")));
    expect(screen.queryByRole("button", { name: /Show the map/ })).toBeNull();
    expect(screen.getByText(/Sandbox can't get it yet\./)).toBeTruthy();
  });

  it("the dialog names all of it and does it once", () => {
    const p = plan(withDocks(), "sandbox");
    const onShow = vi.fn();
    render(<ShowMapDialog plan={p} to="Sandbox" onShow={onShow} onClose={vi.fn()} />);
    const listed = screen.getAllByRole("listitem").map((x) => x.textContent);
    expect(listed).toHaveLength(p.along.length);
    fireEvent.click(screen.getByRole("button", { name: "Show it to Sandbox" }));
    expect(onShow).toHaveBeenCalledExactlyOnceWith(p);
  });
});
