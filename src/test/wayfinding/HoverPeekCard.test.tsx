import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HoverPeekCard } from "@/atlas/peek/HoverPeekCard";
import type { Entity } from "@/atlas/content/schema";

const base: Entity = {
  id: "saltmere",
  title: "Saltmere",
  type: "settlement",
  visibility: "player",
  aliases: [],
  tags: [],
  images: [],
  body: "",
  bodyHtml: "",
  frontmatter: {},
  sourcePath: "",
  links: [],
  backlinks: [],
} as unknown as Entity;

it("renders a dialog with title + type badge", () => {
  render(
    <HoverPeekCard entity={base} hasPlacement={false} onOpen={() => {}} onFlyToMap={() => {}} />,
  );
  expect(screen.getByRole("dialog", { name: /saltmere preview/i })).toBeTruthy();
  expect(screen.getByText("Settlement")).toBeTruthy();
});

it("N123: shows the player-facing type label, not the raw internal slug", () => {
  render(
    <HoverPeekCard
      entity={{ ...base, type: "npc" }}
      hasPlacement={false}
      onOpen={() => {}}
      onFlyToMap={() => {}}
    />,
  );
  expect(screen.getByText("Person")).toBeTruthy();
  expect(screen.queryByText("npc")).toBeNull();
});

it("N123: omits the type chip entirely when playerTypeLabel returns empty (e.g. 'note')", () => {
  render(
    <HoverPeekCard
      entity={{ ...base, type: "note" }}
      hasPlacement={false}
      onOpen={() => {}}
      onFlyToMap={() => {}}
    />,
  );
  expect(screen.queryByText("note")).toBeNull();
});

it("omits the portrait when there is no image", () => {
  render(
    <HoverPeekCard entity={base} hasPlacement={false} onOpen={() => {}} onFlyToMap={() => {}} />,
  );
  expect(screen.queryByRole("img")).toBeNull();
});

it("shows the map button only when a placement exists and fires onFlyToMap", () => {
  const onFly = vi.fn();
  const { rerender } = render(
    <HoverPeekCard entity={base} hasPlacement={false} onOpen={() => {}} onFlyToMap={onFly} />,
  );
  expect(screen.queryByRole("button", { name: /show saltmere on the map/i })).toBeNull();
  rerender(
    <HoverPeekCard
      entity={{ ...base, images: ["portrait.png"], summary: "A salt harbor." }}
      hasPlacement
      onOpen={() => {}}
      onFlyToMap={onFly}
    />,
  );
  expect(screen.getByRole("img")).toBeTruthy();
  expect(screen.getByText("A salt harbor.")).toBeTruthy();
  screen.getByRole("button", { name: /show saltmere on the map/i }).click();
  expect(onFly).toHaveBeenCalled();
});

it("shows the shared 'Image missing' fallback when the portrait 404s (Q93)", () => {
  render(
    <HoverPeekCard
      entity={{ ...base, images: ["portrait.png"] }}
      hasPlacement={false}
      onOpen={() => {}}
      onFlyToMap={() => {}}
    />,
  );
  fireEvent.error(screen.getByRole("img"));
  expect(screen.getByText("Image missing")).toBeInTheDocument();
  expect(screen.queryByRole("img")).toBeNull();
});

describe("the wheel over the card (R-123)", () => {
  afterEach(() => {
    delete (document as { elementsFromPoint?: unknown }).elementsFromPoint;
  });

  it("goes to what lies under the card, which decides about the browser's own part", () => {
    const { container } = render(
      <>
        <div data-testid="map">
          <div data-testid="pin" />
        </div>
        <div data-testid="place">
          <HoverPeekCard entity={base} hasPlacement onOpen={() => {}} onFlyToMap={() => {}} />
        </div>
      </>,
    );
    const title = screen.getByRole("button", { name: "Saltmere" });
    const at = vi.fn(() => [
      title,
      screen.getByRole("dialog"),
      screen.getByTestId("place"),
      screen.getByTestId("pin"),
      screen.getByTestId("map"),
      container,
      document.documentElement,
    ]);
    Object.assign(document, { elementsFromPoint: at });
    const heard: WheelEvent[] = [];
    const map = screen.getByTestId("map");
    map.addEventListener("wheel", (e) => heard.push(e));

    const init = { clientX: 40, clientY: 50, deltaY: -120, ctrlKey: true };
    expect(fireEvent.wheel(title, init)).toBe(true);
    expect(at).toHaveBeenCalledWith(40, 50);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toMatchObject(init);
    expect(heard[0].target).toBe(screen.getByTestId("pin"));

    map.addEventListener("wheel", (e) => e.preventDefault());
    expect(fireEvent.wheel(title, init)).toBe(false);
  });

  it("with nothing under it goes nowhere", () => {
    render(<HoverPeekCard entity={base} hasPlacement onOpen={() => {}} onFlyToMap={() => {}} />);
    const card = screen.getByRole("dialog");
    Object.assign(document, { elementsFromPoint: () => [card] });
    expect(fireEvent.wheel(card, { deltaY: 10 })).toBe(true);
  });
});
