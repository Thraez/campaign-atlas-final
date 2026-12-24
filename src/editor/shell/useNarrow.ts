/** Whether the window is too narrow for the editor (`NarrowScreen.tsx`). */
import { useSyncExternalStore } from "react";

const NARROW = "(max-width: 699.98px)";

const listen = (changed: () => void) => {
  const query = window.matchMedia?.(NARROW);
  query?.addEventListener("change", changed);
  return () => query?.removeEventListener("change", changed);
};

export const useNarrow = () =>
  useSyncExternalStore(listen, () => window.matchMedia?.(NARROW).matches ?? false);
