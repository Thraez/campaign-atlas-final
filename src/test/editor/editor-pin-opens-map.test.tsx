/** A pin that opens a map, for the DM (R-83): the field, and what keeps it pointing at a real map. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import * as c from "@/editor/model/commands";
import { campaignVerdicts } from "@/editor/model/verdicts";
import { PinOpensMap } from "@/editor/panels/PinOpensMap";
import { runCommand, TEST_NOTES, testSet } from "../helpers/editorSet";

afterEach(cleanup);
const Q = "quessaly-world";
const pin = (s: SourceSet) => c.findMap(s, Q)!.map.pins![0];

function open(set: SourceSet) {
  const onChange = vi.fn();
  const onOpen = vi.fn();
  render(
    <PinOpensMap
      set={set}
      map={c.findMap(set, Q)!.map}
      index={0}
      pin={pin(set)}
      verdictsFor={(x) => campaignVerdicts(set, TEST_NOTES, x)}
      onChange={onChange}
      onOpen={onOpen}
    />,
  );
  return { onChange, onOpen, field: screen.getByLabelText<HTMLSelectElement>("Opens a map") };
}

describe("the map a pin opens", () => {
  it("is set and cleared, and must be another map that is there", () => {
    const set = testSet();
    const to = runCommand(set, c.setPinOpens(Q, 0, "hookhaven"));
    expect(pin(to).opensMap).toBe("hookhaven");
    expect(pin(runCommand(to, c.setPinOpens(Q, 0, undefined)))).not.toHaveProperty("opensMap");
    expect(() => c.setPinOpens(Q, 0, Q)(set)).toThrow(/on that map already/);
    expect(() => c.setPinOpens(Q, 0, "nowhere")(set)).toThrow(/gone/);
  });

  it("stays when the pin is moved, named or given a look", () => {
    let set = testSet();
    set = runCommand(set, c.movePin(Q, 0, [10, 20]));
    set = runCommand(set, c.setPinLabel(Q, 0, "The arch"));
    set = runCommand(set, c.setPinStyle(Q, 0, { shape: "star" }));
    expect(pin(set)).toMatchObject({ opensMap: "brindlecross", label: "The arch" });
  });

  it.each([
    ["the map itself", "brindlecross", "brindlecross"],
    ["the map it sits in", "oskmark", "brindlecross"],
    ["a map of another world", "skerrow-isles", "hookhaven"],
  ])("goes when %s is deleted, so the atlas can be saved", (_what, gone, target) => {
    const set = runCommand(testSet(), c.setPinOpens(Q, 0, target));
    // runCommand checks the result as the store does.
    const after = runCommand(set, c.deleteMap(gone));
    expect(pin(after)).toMatchObject({ note: "the-lantern-arch", x: 150, y: 345 });
    expect(pin(after)).not.toHaveProperty("opensMap");
  });

  it("the field lists every other map and says who gets a plain pin", () => {
    const { field, onChange, onOpen } = open(testSet());
    expect(field.value).toBe("brindlecross");
    const names = [...field.options].map((o) => o.textContent);
    expect(names).toContain("Hookhaven (The Skerrow Isles)");
    expect(names[0]).toBe("No map");
    expect([...field.options].map((o) => o.value)).not.toContain(Q);
    screen.getByText(/^Sandbox doesn't get Brindlecross yet\./);
    fireEvent.change(field, { target: { value: "oskmark" } });
    fireEvent.change(field, { target: { value: "" } });
    expect(onChange.mock.calls).toEqual([["oskmark"], [undefined]]);
    fireEvent.click(screen.getByRole("button", { name: "Go to Brindlecross" }));
    expect(onOpen).toHaveBeenCalledWith("brindlecross");
  });

  it("says nothing of campaigns when all of them get the map", () => {
    open(runCommand(testSet(), c.setPinOpens(Q, 0, "oskmark")));
    expect(screen.queryByText(/plain pin/)).toBeNull();
  });
});
