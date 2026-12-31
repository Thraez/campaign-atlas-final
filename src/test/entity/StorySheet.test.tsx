// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "@/atlas/content/schema";
import { StorySheet } from "@/atlas/entity/StorySheet";

const onSize = vi.fn();
const haskel = { id: "haskel", title: "Haskel", type: "npc" } as unknown as Entity;

/** A press that begins on one element and is clicked on another: where it was let go. */
function press(from: HTMLElement, clicked: HTMLElement, pointerType: string) {
  const down = new MouseEvent("pointerdown", { bubbles: true });
  fireEvent(from, Object.assign(down, { pointerType, isPrimary: true }));
  fireEvent.click(clicked);
}

describe("a press on the map beside an open story", () => {
  beforeEach(async () => {
    onSize.mockClear();
    render(
      <>
        <main id="atlas-main" data-testid="map">
          <div className="atlas-viewer-pin" data-testid="pin" />
        </main>
        <header data-testid="bar" />
        <StorySheet
          entity={haskel}
          where={null}
          size="half"
          onSize={onSize}
          onClose={() => {}}
          keepOpen={false}
          onCloseAutoFocus={() => {}}
        >
          A story.
        </StorySheet>
      </>,
    );
    // The sheet listens to the page from the next turn on.
    await act(() => new Promise((r) => setTimeout(r, 0)));
  });

  it.each(["mouse", "touch"])("%s: folds the story, but not one on the bar", (by) => {
    press(screen.getByTestId("bar"), screen.getByTestId("bar"), by);
    expect(onSize).not.toHaveBeenCalled();
    press(screen.getByTestId("map"), screen.getByTestId("map"), by);
    expect(onSize).toHaveBeenCalledWith("peek");
  });

  it("doesn't when it begins on a pin and is let go just beside it", () => {
    press(screen.getByTestId("pin"), screen.getByTestId("map"), "mouse");
    expect(onSize).not.toHaveBeenCalled();
  });
});
