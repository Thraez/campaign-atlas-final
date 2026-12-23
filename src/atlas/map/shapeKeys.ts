/**
 * Regions and map frames for the keyboard and screen readers (R-69): a name, a
 * place in the tab order, and Enter or Space to press them.
 *
 * PLAYER-SAFE: the player bundle imports this file.
 */
import type { LeafletEvent, LeafletKeyboardEvent, Path } from "leaflet";

/**
 * Names a drawn shape: a button, or a picture when there is
 * nothing to press. Call from its `add` event, once it has an element.
 */
export function nameShape(shape: Path | null | undefined, label: string, role = "button"): void {
  const el = shape?.getElement?.();
  if (!el) return;
  el.setAttribute("role", role);
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-label", label);
}

/** True for a fresh Enter or Space, which it also keeps from scrolling the page. */
export function isPressKey(e: LeafletEvent): boolean {
  const ev = (e as LeafletKeyboardEvent).originalEvent;
  if (ev.repeat || (ev.key !== "Enter" && ev.key !== " ")) return false;
  ev.preventDefault();
  return true;
}
