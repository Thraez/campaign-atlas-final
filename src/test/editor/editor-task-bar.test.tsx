/** Every task shows on a laptop 768 pixels high (R-90). jsdom has no layout: the rule is held. */
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TaskBar, TASKS } from "@/editor/shell/TaskBar";

it("draws tighter rows on a low screen", () => {
  render(<TaskBar active={null} onPick={() => {}} />);
  for (const { label } of TASKS) {
    expect(screen.getByRole("button", { name: label }).className).toContain(
      "[@media(max-height:820px)]:py-0.5",
    );
  }
});
