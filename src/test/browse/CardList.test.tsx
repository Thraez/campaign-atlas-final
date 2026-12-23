/** Browse in a big atlas (R-68): cards far down the page come when the reader nears them. */
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CardList, EAGER_CARDS } from "@/atlas/browse/CardList";
import type { Entity } from "@/atlas/content/schema";

const notes = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `n${i}`, title: `Note ${i}`, tags: [] })) as never[];
const card = (e: Entity) => <p key={e.id}>{e.title}</p>;

afterEach(() => vi.unstubAllGlobals());

it("renders every card of an atlas that isn't big", () => {
  render(<CardList list={notes(EAGER_CARDS)} before={0} card={card} />);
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
