/** R-87: no keyboard ring where only a finger was used. */
import { expect, it } from "vitest";
import { watchTouchInput } from "@/lib/touchInput";

it("knows a finger from a mouse and a key", () => {
  watchTouchInput();
  const touch = () => document.documentElement.hasAttribute("data-touch");
  const press = (pointerType: string) => {
    const e = new Event("pointerdown", { bubbles: true });
    Object.assign(e, { pointerType });
    document.body.dispatchEvent(e);
  };
  expect(touch()).toBe(false);
  press("touch");
  expect(touch()).toBe(true);
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  expect(touch()).toBe(false);
  press("touch");
  press("mouse");
  expect(touch()).toBe(false);
});
