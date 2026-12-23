import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import * as c from "@/editor/model/commands";
import { PinLook } from "@/editor/panels/PinLook";
import { runCommand, testSet } from "../helpers/editorSet";

const M = "quessaly-world";
const map = (s: ReturnType<typeof testSet>) => c.findMap(s, M)!.map;

describe("how pins, areas and routes look", () => {
  it("only what differs from the note's kind is saved, and it can go back", () => {
    function Harness() {
      const [set, setSet] = useState(testSet);
      const pin = map(set).pins![0];
      return (
        <>
          <PinLook
            pin={pin}
            type="village"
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
    const saved = () => JSON.parse(screen.getByRole("status").textContent!);
    const choose = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    choose("Shape", "star");
    expect(saved()).toEqual({ shape: "star" });
    choose("Show its name", "always");
    expect(saved()).toEqual({ shape: "star", labelMode: "always" });
    choose("Shape", "teardrop");
    expect(saved()).toEqual({ labelMode: "always" });
    choose("Kind of place", "ruin");
    expect(saved()).toEqual({ preset: "ruin" });
    choose("Shape", "circle");
    expect(saved()).toEqual({ preset: "ruin", shape: "circle" });
    fireEvent.click(screen.getByRole("button", { name: "Use the usual look" }));
    expect(saved()).toBeNull();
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
