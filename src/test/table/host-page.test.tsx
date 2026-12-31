/** R-123, part 5: the script of the table window's page, with a stream and frames that only pretend. */
import http from "node:http";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TableState } from "@/atlas/table/messages";
import { openHost, type TableHost } from "../../../scripts/atlas/table/host";

const state: TableState = {
  run: "r",
  covered: false,
  site: { n: 3, url: "http://127.0.0.1:5000/atlas/table" },
  view: null,
};
let host: TableHost;
let said: string[];
let send: (s: TableState) => void;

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
  document.body.innerHTML = '<div id="cover"><p id="hint"></p></div>';
  said = [];
  class Stream {
    onmessage: (e: { data: string }) => void = () => {};
    constructor() {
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
  expect(said).toEqual(["/said?n=3&drawn=0"]);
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
