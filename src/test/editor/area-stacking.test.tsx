import { describe, expect, it } from "vitest";
import type { Point } from "@/atlas/content/schema";
import { stackBySize } from "@/editor/canvas/stackBySize";

const square = (n: number): Point[] => [
  [0, 0],
  [n, 0],
  [n, n],
  [0, n],
];

describe("stackBySize", () => {
  it("keeps the largest area lowest, under everything else, however they are added", () => {
    const g = document.createElement("div");
    g.innerHTML = '<i id="frame"></i>';
    const add = (id: string, size: number) => {
      const path = document.createElement("i");
      path.id = id;
      g.append(path);
      stackBySize(path, square(size));
    };
    const order = () => [...g.children].map((c) => c.id);
    add("middle", 20);
    add("small", 10);
    add("large", 30);
    expect(order()).toEqual(["large", "middle", "small", "frame"]);

    // Picking an area adds its shape again: it goes back where it was.
    g.querySelector("#middle")!.remove();
    add("middle", 20);
    expect(order()).toEqual(["large", "middle", "small", "frame"]);
  });
});
