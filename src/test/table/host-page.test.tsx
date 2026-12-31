/** R-123, part 5: the script of the table window's page, with a stream and frames that only pretend. */
import http from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TableState } from "@/atlas/table/messages";
import { openHost, type TableHost } from "../../../scripts/atlas/table/host";

const state: TableState = {
  run: "r",
  covered: false,
  making: false,
  site: { n: 3, url: "http://127.0.0.1:5000/atlas/table" },
  view: null,
};
let host: TableHost;
let said: string[];
let send: (s: TableState) => void;
let stream: string;
let fail: () => void;

beforeEach(async () => {
  host = await openHost({ state: () => state, onWindows: () => {}, onSaid: () => {} }, 0);
  const html = await new Promise<string>((resolve) => {
    http.get(`http://127.0.0.1:${host.port}/`, (res) => {
      let text = "";
      res.on("data", (d: Buffer) => (text += d.toString()));
      res.on("end", () => resolve(text));
    });
  });
  vi.useFakeTimers();
  document.body.innerHTML = /<div id="cover">.*<\/div>/.exec(html)![0];
  said = [];
  class Stream {
    onmessage: (e: { data: string }) => void = () => {};
    onerror = () => {};
    close = () => {};
    constructor(url: string) {
      stream = url;
      fail = () => this.onerror();
      send = (s) => this.onmessage({ data: JSON.stringify(s) });
    }
  }
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", (url: string) => {
    said.push(url);
    return Promise.resolve();
  });
  const script = /<script>([\s\S]*)<\/script>/.exec(html)![1];
  new Function(script)();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  host.close();
});

const frames = () => document.querySelectorAll("iframe").length;

it("tries a version again after one that didn't draw in time, and then gives up", () => {
  send(state);
  expect(frames()).toBe(1);
  const first = document.querySelector("iframe");
  vi.advanceTimersByTime(15_000);
  expect(said).toEqual([expect.stringMatching(/^\/said\?w=[\w-]+&n=3&drawn=0$/)]);
  expect(frames()).toBe(1);
  expect(document.querySelector("iframe")).not.toBe(first);
  vi.advanceTimersByTime(15_000);
  expect(frames()).toBe(0);
  send(state);
  expect(frames()).toBe(0);
  // A new one starts afresh.
  send({ ...state, site: { ...state.site!, n: 4 } });
  vi.advanceTimersByTime(15_000);
  expect(frames()).toBe(1);
});

/** The frame says it listens (0), or that it drew. */
const answer = (el: HTMLIFrameElement, ready: number) =>
  dispatchEvent(
    new MessageEvent("message", {
      data: { ready },
      origin: "http://127.0.0.1:5000",
      source: el.contentWindow,
    }),
  );
const at = (n: number, view: TableState["view"] = null): TableState => ({
  ...state,
  site: { ...state.site!, n },
  view,
});
const dark: TableState = { run: "r", covered: true, making: false, site: null, view: null };

it("says who it is when it says what it drew", () => {
  send(at(3));
  answer(document.querySelector("iframe")!, 3);
  const w = new URL(stream, "http://x").searchParams.get("w");
  expect(w).toMatch(/^[\w-]{36}$/);
  expect(said).toEqual([`/said?w=${w}&n=3&drawn=1`]);
});

it("says what is on its screen when its stream breaks off, and keeps it", () => {
  const has = () => new URL(stream, "http://x").searchParams.get("has");
  const breaks = () => {
    fail();
    vi.advanceTimersByTime(1000);
  };
  send(at(3));
  // Not drawn yet.
  breaks();
  expect(has()).toBeNull();
  const frame = document.querySelector("iframe")!;
  answer(frame, 3);
  breaks();
  expect(has()).toBe("r:3");
  send(at(3));
  expect(document.querySelector("iframe")).toBe(frame);
  send(dark);
  breaks();
  expect(has()).toBeNull();
});

describe("a new version", () => {
  const cover = () => document.getElementById("cover")!.className;
  const breaks = () => {
    fail();
    vi.advanceTimersByTime(1000);
  };
  const shows3 = () => {
    send(at(3));
    answer(document.querySelector("iframe")!, 3);
    expect(cover()).toBe("off");
  };

  it("comes without a dark moment while the stream holds", () => {
    shows3();
    send(at(4));
    expect([cover(), frames()]).toEqual(["off", 2]);
    answer(document.querySelectorAll("iframe")[1], 4);
    expect(cover()).toBe("off");
    // Also on a new stream that begins with the version on screen.
    breaks();
    send(at(4));
    send(at(5));
    expect(cover()).toBe("off");
  });

  it("that came while the stream was broken is dark until it is drawn", () => {
    shows3();
    const old = document.querySelector("iframe")!;
    breaks();
    expect(cover()).toBe("off");
    send(at(4));
    expect(cover()).toBe("");
    expect(old.isConnected).toBe(false);
    expect(frames()).toBe(1);
    answer(document.querySelector("iframe")!, 4);
    expect(cover()).toBe("off");
  });

  it("that came then and never loads leaves it dark", () => {
    shows3();
    breaks();
    send(at(4));
    vi.advanceTimersByTime(30_000);
    send(at(4));
    expect([cover(), frames()]).toEqual(["", 0]);
  });

  it("given up on before the stream broke is tried again, in the dark", () => {
    shows3();
    send(at(4));
    vi.advanceTimersByTime(30_000);
    expect([cover(), frames()]).toEqual(["off", 1]);
    breaks();
    send(at(4));
    expect([cover(), frames()]).toEqual(["", 1]);
  });

  it("given up on while it was dark is tried again after the next break", () => {
    shows3();
    breaks();
    send(at(4));
    vi.advanceTimersByTime(30_000);
    breaks();
    send(at(4));
    expect([cover(), frames()]).toEqual(["", 1]);
  });

  it("of another run of the server is one too, though its number is the same", () => {
    shows3();
    breaks();
    send({ ...at(3), run: "other" });
    expect(cover()).toBe("");
  });

  it("drawn only after the stream broke is not taken for the one that is up", () => {
    send(at(3));
    breaks();
    answer(document.querySelector("iframe")!, 3);
    expect(cover()).toBe("off");
    send(at(4));
    expect(cover()).toBe("");
  });
});

it("tries a version it gave up on again after the dark", () => {
  send(at(3));
  vi.advanceTimersByTime(30_000);
  expect(frames()).toBe(0);
  send(dark);
  send(at(3));
  expect(frames()).toBe(1);
});

it("closes the card on screen while the next version loads, and opens none there", () => {
  const view = { map: null, center: [1, 1], span: [2, 2], place: "x" } as TableState["view"];
  send(at(3, view));
  const first = document.querySelector("iframe")!;
  answer(first, 0);
  answer(first, 3);
  const told = vi.spyOn(first.contentWindow!, "postMessage");
  send(at(4, view));
  expect(told).not.toHaveBeenCalled();
  send(at(4, { ...view!, place: null }));
  const closed = { n: 3, view: { ...view, place: null } };
  expect(told.mock.calls.map(([m]) => m)).toEqual([closed]);
  // The text there may be older than the card.
  send(at(4, view));
  expect(told).toHaveBeenCalledTimes(1);
});

it("says that the map is being made ready, also after the click, and only then", () => {
  const says = () =>
    [...document.querySelectorAll<HTMLElement>("#cover p")]
      .filter((p) => !p.hidden)
      .map((p) => p.textContent);
  expect(says()).toEqual(["Click for full screen"]);
  send({ ...dark, making: true });
  expect(says()).toEqual(["The map is being made ready.", "Click for full screen"]);
  document.documentElement.requestFullscreen = () => Promise.resolve();
  dispatchEvent(new Event("click"));
  expect(says()).toEqual(["The map is being made ready."]);
  send(dark);
  expect(says()).toEqual([]);
});
