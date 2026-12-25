/** Browse in a big atlas (R-68): cards far down the page come when the reader nears them. */
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CardList, EAGER_CARDS, FIRST_CARDS } from "@/atlas/browse/CardList";
import type { Entity } from "@/atlas/content/schema";

const notes = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `n${i}`, title: `Note ${i}`, tags: [] })) as never[];
const card = (e: Entity) => <p key={e.id}>{e.title}</p>;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("renders every card of an atlas that isn't big, the first at once and the rest in turn (R-108)", () => {
  vi.useFakeTimers();
  render(<CardList list={notes(EAGER_CARDS)} before={0} card={card} />);
  const shown = () => screen.getAllByText(/^Note/).length;
  expect(shown()).toBeGreaterThanOrEqual(FIRST_CARDS);
  expect(shown()).toBeLessThan(EAGER_CARDS / 2);
  // A part at a time, so a phone can answer in between.
  const steps = [shown()];
  while (vi.getTimerCount() > 0) {
    act(() => void vi.advanceTimersToNextTimer());
    steps.push(shown());
  }
  expect(shown()).toBe(EAGER_CARDS);
  const most = Math.max(...steps.slice(1).map((n, i) => n - steps[i]));
  expect(most).toBeLessThan(EAGER_CARDS / 4);
});

it("cards of a page that is left don't hold up the next one's (R-108)", () => {
  vi.useFakeTimers();
  render(<CardList list={notes(EAGER_CARDS)} before={0} card={card} />).unmount();
  expect(vi.getTimerCount()).toBe(0);
  render(<CardList list={notes(EAGER_CARDS)} before={0} card={card} />);
  act(() => void vi.runAllTimers());
  expect(screen.getAllByText(/^Note/)).toHaveLength(EAGER_CARDS);
});

it("leaves the far ones out until they are near, then keeps them", () => {
  const near: (() => void)[] = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) {
        near.push(() => cb([{ isIntersecting: true }]));
      }
      observe() {}
      disconnect() {}
    },
  );
  render(<CardList list={notes(100)} before={EAGER_CARDS} card={card} />);
  expect(screen.queryAllByText(/^Note/)).toHaveLength(0);
  act(() => near.forEach((f) => f()));
  expect(screen.getAllByText(/^Note/)).toHaveLength(100);
});
