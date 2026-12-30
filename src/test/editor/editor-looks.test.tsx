import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { PinPlacementStyle } from "@/atlas/content/schema";
import type { PinV2 } from "@/atlas/content/schemaV2";
import type { EditorNote } from "@/editor/api";
import * as c from "@/editor/model/commands";
import { leadsToMap } from "@/editor/model/noteCommands";
import { PinLook } from "@/editor/panels/PinLook";
import { runCommand, testSet, TEST_NOTES } from "../helpers/editorSet";

const M = "quessaly-world";
const map = (s: ReturnType<typeof testSet>) => c.findMap(s, M)!.map;

describe("how pins, areas and routes look", () => {
  function show(leadsToMap = false, own?: PinPlacementStyle) {
    function Harness() {
      const [set, setSet] = useState(() => runCommand(testSet(), c.setPinStyle(M, 0, own)));
      const pin = map(set).pins![0];
      return (
        <>
          <PinLook
            pin={pin}
            type="village"
            leadsToMap={leadsToMap}
            onStyle={(style) => {
              setSet(runCommand(set, c.setPinStyle(M, 0, style)));
              return true;
            }}
          />
          <output>{JSON.stringify(pin.pin ?? null)}</output>
        </>
      );
    }
    render(<Harness />);
  }
  const saved = () => JSON.parse(screen.getByRole("status").textContent!);
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it("only what differs from the note's kind is saved, and it can go back", () => {
    show();
    choose("Shape", "star");
    expect(saved()).toEqual({ shape: "star" });
    choose("Show its name", "always");
    expect(saved()).toEqual({ shape: "star", labelMode: "always" });
    choose("Shape", "teardrop");
    expect(saved()).toEqual({ labelMode: "always" });
    choose("Kind", "ruin");
    expect(saved()).toEqual({ preset: "ruin" });
    choose("Shape", "circle");
    expect(saved()).toEqual({ preset: "ruin", shape: "circle" });
    fireEvent.click(screen.getByRole("button", { name: "Use the usual look" }));
    expect(saved()).toBeNull();
  });

  const when = () => screen.getByLabelText<HTMLSelectElement>("How early it shows");
  const whenNow = () => when().selectedOptions[0].textContent;

  it("when a pin shows is its kind's until the DM picks one, also when that is the same", () => {
    show();
    expect(whenNow()).toBe("Automatic (Medium)");
    choose("How early it shows", "medium");
    expect(saved()).toEqual({ priority: 5 });
    expect(whenNow()).toBe("Medium");
    // A choice stays through a change of something else, and shows whatever the name does.
    choose("Shape", "star");
    choose("Show its name", "never");
    expect(saved()).toEqual({ shape: "star", labelMode: "never", priority: 5 });
    choose("How early it shows", "big");
    expect(saved().priority).toBe(9);
    choose("How early it shows", "auto");
    expect(saved()).toEqual({ shape: "star", labelMode: "never" });
    choose("Shape", "teardrop");
    choose("Show its name", "auto");
    expect(saved()).toBeNull();
  });

  it("a pin that leads to a map shows a step earlier by itself", () => {
    show(true);
    expect(whenNow()).toBe("Automatic (Early)");
  });

  it("an old number shows as its step, and stays until another is picked", () => {
    show(false, { priority: 4 });
    expect(whenNow()).toBe("Medium");
    choose("Shape", "star");
    expect(saved()).toEqual({ shape: "star", priority: 4 });
    choose("How early it shows", "small");
    expect(saved()).toEqual({ shape: "star", priority: 2 });
  });

  it("knows a pin that leads to a map: it opens one, or its note is that map's own", () => {
    const set = testSet();
    const other = c.allMaps(set).find(({ map: m }) => m.id !== M)!;
    const note = { ...TEST_NOTES[0], id: "its-note", title: other.map.name, world: other.world };
    const pin = { note: "its-note", x: 1, y: 1 };
    const leads = (notes: EditorNote[], p: PinV2 = pin, on = M) =>
      leadsToMap(set, new Map(notes.map((n) => [n.id, n])), p, on);
    expect(leads([note])).toBe(true);
    expect(leads([note], pin, other.map.id)).toBe(false); // it is on it
    expect(leads([{ ...note, world: "elsewhere" }])).toBe(false);
    // Another note has the map's own id: that one is its story.
    expect(leads([note, { ...note, id: other.map.id, title: "x" }])).toBe(false);
    const plain = { ...note, title: "No map" };
    expect(leads([plain])).toBe(false);
    expect(leads([plain], { ...pin, opensMap: other.map.id })).toBe(true);
    expect(leads([], { ...pin, opensMap: "gone" })).toBe(false);
  });

  it("refuses what the file can't hold", () => {
    const set = testSet();
    expect(() => c.setPinStyle(M, 0, { priority: 11 })(set)).toThrow("0 to 10");
    const route = map(set).routes![0].id;
    expect(() => c.updateRoute(M, route, { weight: 0 })(set)).toThrow("thick");
    const next = runCommand(set, c.updateRoute(M, route, { weight: 6 }));
    expect(map(next).routes![0].weight).toBe(6);
  });

  it("an area keeps its fill and line strength", () => {
    const next = runCommand(
      testSet(),
      c.updateRegion(M, "saltmeadow", { fillOpacity: 0.4, strokeOpacity: 0 }),
    );
    expect(map(next).regions![0]).toMatchObject({ fillOpacity: 0.4, strokeOpacity: 0 });
  });
});
