import { describe, expect, it, vi } from "vitest";
import type { LeafletEvent, Path } from "leaflet";
import { isPressKey, nameShape } from "@/atlas/map/shapeKeys";

describe("regions and map frames from the keyboard (R-69)", () => {
  it("names the shape and puts it in the tab order", () => {
    const el = document.createElement("div");
    nameShape({ getElement: () => el } as unknown as Path, "Open the map Oskmark");
    expect(el.getAttribute("role")).toBe("button");
    expect(el.getAttribute("tabindex")).toBe("0");
    expect(el.getAttribute("aria-label")).toBe("Open the map Oskmark");
  });

  it("takes a fresh Enter or Space, and nothing else", () => {
    const press = (key: string, repeat = false) => {
      const originalEvent = { key, repeat, preventDefault: vi.fn() };
      const taken = isPressKey({ originalEvent } as unknown as LeafletEvent);
      expect(originalEvent.preventDefault).toHaveBeenCalledTimes(taken ? 1 : 0);
      return taken;
    };
    expect(press("Enter")).toBe(true);
    expect(press(" ")).toBe(true);
    expect(press("Enter", true)).toBe(false);
    expect(press("Tab")).toBe(false);
  });
});
