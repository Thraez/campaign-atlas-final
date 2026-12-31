import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinSurface } from "@/atlas/canvas/pinSurface";

/** What a canvas is asked, which jsdom lacks. A name is 6 px a letter. */
const context = () => {
  const drawn: number[][] = [];
  const nothing = () => {};
  return {
    drawn,
    measureText: (t: string) => ({
      width: t.length * 6,
      fontBoundingBoxAscent: 12,
      fontBoundingBoxDescent: 4,
    }),
    drawImage: (_: unknown, ...at: number[]) => void drawn.push(at),
    letterSpacing: "0px",
    ...Object.fromEntries(
      "scale translate save restore beginPath rect roundRect clip fill moveTo lineTo fillText setTransform clearRect"
        .split(" ")
        .map((k) => [k, nothing]),
    ),
  };
};
const screen = { width: 390, height: 800 };
let refuse: boolean;
let main: ReturnType<typeof context>;
let label: HTMLElement;
let time: number;

beforeEach(() => {
  refuse = false;
  time = 0;
  main = context();
  let first = true;
  vi.stubGlobal("CSS", { supports: () => true });
  vi.stubGlobal("devicePixelRatio", 3);
  Object.defineProperty(document, "timeline", {
    configurable: true,
    value: {
      get currentTime() {
        return time++;
      },
    }, // every name in a frame of its own
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => {
    if (first) return ((first = false), main);
    return refuse ? null : context();
  }) as never);
  label = document.createElement("div");
  label.className = "atlas-pin-label";
  document.body.appendChild(label);
  const real = getComputedStyle(label);
  vi.stubGlobal("getComputedStyle", () => ({
    ...real,
    boxShadow: "rgba(0, 0, 0, 0.45) 0px 2px 6px 0px",
    lineHeight: "15px",
    letterSpacing: "0.12px",
    borderTopWidth: "1px",
    borderTopLeftRadius: "6px",
    paddingLeft: "8px",
    paddingTop: "2px",
    fontSize: size,
    bottom: "30px",
    getPropertyValue: () => "0.95",
  }));
});
let size = "12px";
afterEach(() => {
  size = "12px";
  label.remove();
  Reflect.deleteProperty(document, "timeline");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sizeOf = (text: string) => ({ width: text.length * 6 + 18, height: 21 });
const surface = () => pinSurface(document.body)!;

describe("the pictures of names", () => {
  it("are none where the browser has no more canvases, and nothing breaks", () => {
    refuse = true;
    expect(surface().nameOf(label, "Farm", sizeOf("Farm"))).toBeNull();
  });

  it("are kept for the next zoom, but only the last of them", () => {
    const s = surface();
    const of = (i: number) =>
      s.nameOf(label, `Farmstead ${100 + i}`, sizeOf(`Farmstead ${100 + i}`))!;
    const first = of(0);
    const one = first.picture.width * first.picture.height;
    const room = Math.floor(4_000_000 / one);
    for (let i = 1; i < room; i++) of(i);
    expect(of(0)).toBe(first); // used again: now the last
    const second = of(1);
    for (let i = room; i < room + 5; i++) of(i);
    expect(of(0)).toBe(first);
    expect(of(1)).toBe(second);
    for (let i = 500; i < 500 + room; i++) of(i);
    expect(of(0)).not.toBe(first);
  });

  it("keep their size on a screen of another density", () => {
    const s = surface();
    const name = s.nameOf(label, "Farm", sizeOf("Farm"))!;
    const mark = document.createElement("canvas");
    const width = () => {
      main.drawn.length = 0;
      s.paint([{ mark, look: 1, name, shown: 1, x: 50, y: 60, opacity: 1 }], screen, {
        x: 0,
        y: 0,
      });
      return main.drawn[1][2];
    };
    const before = width();
    vi.stubGlobal("devicePixelRatio", 1);
    expect(width()).toBe(before);
    s.remove();
  });

  it("are drawn anew after `clear` when the page writes them another way", () => {
    const s = surface();
    const first = s.nameOf(label, "Farm", sizeOf("Farm"));
    size = "13px"; // a coarse pointer
    s.clear();
    expect(s.nameOf(label, "Farm", sizeOf("Farm"))).not.toBe(first);
  });
});
