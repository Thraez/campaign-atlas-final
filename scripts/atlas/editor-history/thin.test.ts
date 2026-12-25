// @vitest-environment node
import { describe, expect, it } from "vitest";
import { timesToDrop } from "./thin";

const at = (month: number, day: number, hour = 12) => new Date(2026, month - 1, day, hour);
const left = (times: Date[], now: Date) => {
  const drop = new Set(timesToDrop(times, now));
  return times.filter((t) => !drop.has(t));
};

describe("which earlier versions stay", () => {
  it("all of the last 2 days", () => {
    const times = [at(12, 14, 13), at(12, 14, 14), at(12, 15, 9), at(12, 15, 10), at(12, 16, 9)];
    expect(left(times, at(12, 16))).toEqual(times);
  });

  it("then the last one of each day, for 60 days", () => {
    const times = [at(12, 1, 9), at(12, 1, 10), at(12, 1, 22), at(12, 2, 9), at(12, 2, 21)];
    expect(left(times, at(12, 16))).toEqual([times[0], times[2], times[4]]);
  });

  it("then the last one of each month", () => {
    const times = [at(3, 1), at(3, 5), at(3, 30), at(4, 2), at(4, 29), at(12, 16)];
    expect(left(times, at(12, 16))).toEqual([times[0], times[2], times[4], times[5]]);
  });

  it("nothing more goes when the DM is away, however long", () => {
    const times = [at(5, 1, 9), at(5, 1, 20), at(5, 2, 9), at(5, 2, 20)];
    const soon = left(times, at(5, 10));
    expect(soon).toEqual([times[0], times[1], times[3]]);
    expect(left([times[3]], new Date(2030, 0, 1))).toEqual([times[3]]);
    // Years later the first and the last are still there.
    expect(left(soon, new Date(2030, 0, 1))).toEqual([times[0], times[3]]);
  });

  it("the same ones stay whether it is done every time or once", () => {
    // From every hour of the day: a day at the edge of the 60 must go over whole.
    for (let start = 0; start < 24; start++) {
      const times = Array.from({ length: 300 }, (_, i) => new Date(2026, 0, 1, start + i * 11));
      let kept: Date[] = [];
      for (const t of times) kept = left([...kept, t], t);
      expect(kept).toEqual(left(times, times.at(-1)!));
    }
  });

  it("one from the future, from a wrong clock, stays", () => {
    const times = [at(1, 1), at(12, 20), at(12, 21)];
    expect(left(times, at(12, 16))).toEqual(times);
  });
});
