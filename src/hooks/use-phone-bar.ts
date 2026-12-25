import { useSyncExternalStore } from "react";

/**
 * Below Tailwind's `md`: the top bar is one row of breadcrumb and search (R-38).
 * Also on a phone on its side with very large text, where the full bar takes two
 * rows and half the screen: an em here is the reader's own text size.
 */
export const PHONE_BAR_QUERY = "(max-width: 767px), (max-height: 16em)";

/** A phone on its side: wide enough for the full bar, too low for a minimap. */
export const LOW_SCREEN_QUERY = "(max-height: 500px)";

const hasMatchMedia = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function";

function mediaStore(query: string) {
  return {
    subscribe(onChange: () => void) {
      if (!hasMatchMedia()) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    snapshot: () => hasMatchMedia() && window.matchMedia(query).matches,
  };
}

const phone = mediaStore(PHONE_BAR_QUERY);
const low = mediaStore(LOW_SCREEN_QUERY);

/** True on a phone-width viewport. Desktop and tests (matchMedia false) get the full bar. */
export function usePhoneBar(): boolean {
  return useSyncExternalStore(phone.subscribe, phone.snapshot, () => false);
}

/** True on a screen as low as a phone on its side. */
export function useLowScreen(): boolean {
  return useSyncExternalStore(low.subscribe, low.snapshot, () => false);
}
