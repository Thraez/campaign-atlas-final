/** Whether something is typed in a field that reports it only when it is left: the top bar then says so. */
import { useEffect, useSyncExternalStore } from "react";

let fields = 0;
const listeners = new Set<() => void>();
const add = (n: number) => {
  fields += n;
  for (const fn of listeners) fn();
};

export function useSaysTyping(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    add(1);
    return () => add(-1);
  }, [on]);
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

export const useIsTyping = (): boolean => useSyncExternalStore(subscribe, () => fields > 0);
