/** A field reports what was typed once, also when that takes the field off the page. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { TextField } from "@/editor/panels/fields";
import { RouteWords } from "@/editor/panels/RoutePoints";

function Page({ said, stays = false }: { said: (v: string) => void; stays?: boolean }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <>
      <TextField
        label="Name"
        value="Oskmark"
        onCommit={(v) => {
          said(v);
          if (!stays) setOpen(false);
          return true;
        }}
      />
      <button onClick={() => setOpen(false)}>Away</button>
    </>
  );
}
const type = (value: string) => {
  const field = screen.getByLabelText("Name");
  act(() => field.focus());
  fireEvent.change(field, { target: { value } });
  return field;
};

it.each([
  ["Enter", (f: HTMLElement) => fireEvent.keyDown(f, { key: "Enter" })],
  ["leaving it", (f: HTMLElement) => fireEvent.blur(f)],
  ["the panel going away", () => fireEvent.click(screen.getByText("Away"))],
])("%s reports it once", (_, finish) => {
  const said = vi.fn();
  render(<Page said={said} />);
  finish(type("Osk"));
  expect(said.mock.calls).toEqual([["Osk"]]);
});

it("Enter that finishes something isn't also a press on what gets the keyboard next", () => {
  const onEnter = vi.fn();
  render(<TextField label="Name" value="" onCommit={() => true} onEnter={onEnter} />);
  // False: the browser's own part of the key press was called off.
  expect(fireEvent.keyDown(type("Coin Walk"), { key: "Enter" })).toBe(false);
  expect(onEnter).toHaveBeenCalledWith("Coin Walk");
});

it("Escape, then the panel going away, reports nothing", () => {
  const said = vi.fn();
  render(<Page said={said} stays />);
  fireEvent.keyDown(type("Osk"), { key: "Escape" });
  fireEvent.click(screen.getByText("Away"));
  expect(said).not.toHaveBeenCalled();
});

it("the words about a route are kept when the panel goes away while they are typed", () => {
  const said = vi.fn(() => true);
  const { unmount } = render(<RouteWords value="" isPublic={false} onCommit={said} />);
  fireEvent.change(screen.getByLabelText("Your own notes about it"), {
    target: { value: "Watched at night" },
  });
  unmount();
  expect(said.mock.calls).toEqual([["Watched at night"]]);
});
