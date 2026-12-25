import { useState } from "react";

/** The panel on the right: where the keyboard goes when its own place is gone. */
export const DETAILS_ID = "editor-details";

const focusDetails = () => document.getElementById(DETAILS_ID)?.focus();

/** After something with the focus was taken off the page. */
export function focusDetailsIfLost() {
  setTimeout(() => {
    if (document.activeElement === document.body) focusDetails();
  });
}

/** The keyboard in a field of the panel on the right, by its label: what was asked for goes there. */
export function focusField(label: string) {
  const panel = document.getElementById(DETAILS_ID);
  const named = [...(panel?.querySelectorAll("label") ?? [])].find((l) => l.textContent === label);
  named?.control?.focus();
}

/**
 * For the `onCloseAutoFocus` of a dialog that has no trigger of its own: Radix
 * gives the focus back to a trigger only, so without this it is lost. `from` is
 * what had it before; left out, what had it when the dialog was first drawn.
 */
export function useFocusBack(from?: Element | null) {
  const [first] = useState(() => (from === undefined ? document.activeElement : from));
  return (e: Event) => {
    e.preventDefault();
    // What was picked in the dialog has put it somewhere already.
    if (document.activeElement !== document.body) return;
    if (first instanceof HTMLElement && first !== document.body && first.isConnected) first.focus();
    if (document.activeElement === document.body) focusDetails();
  };
}
