/**
 * Whether the last thing used was a finger, as `<html data-touch>` for the CSS.
 * Focus that a script moves (a story opens or closes) counts as keyboard focus
 * to the browser until something was pressed, so a phone got an orange ring
 * round the map or the sheet's handle that nobody asked for.
 */
export function watchTouchInput(): void {
  const root = document.documentElement;
  const set = (touch: boolean) => root.toggleAttribute("data-touch", touch);
  set(!!window.matchMedia?.("(hover: none) and (pointer: coarse)").matches);
  window.addEventListener("pointerdown", (e) => set(e.pointerType === "touch"), true);
  window.addEventListener("keydown", () => set(false), true);
}
