import type { ReactNode } from "react";

/**
 * One line of filters under a reader page's header. On a phone it scrolls
 * sideways, with a fade where it runs on; from md up it wraps.
 */
export function FilterRow({ children }: { children: ReactNode }) {
  return (
    <div
      role="region"
      aria-label="Filters"
      className="flex items-center gap-1 border-b border-border/50 bg-muted/20 px-3 py-2 md:flex-wrap md:px-4
        max-md:overflow-x-auto max-md:pr-10 max-md:[mask-image:linear-gradient(to_right,black_calc(100%-2.5rem),transparent)]
        max-md:[scrollbar-width:none] max-md:[&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  );
}

/** Chips that belong together, with a hairline before the next group. */
export const FILTER_GROUP =
  "flex shrink-0 items-center gap-1 md:flex-wrap md:shrink [&:not(:last-child)]:mr-1 [&:not(:last-child)]:border-r [&:not(:last-child)]:border-border [&:not(:last-child)]:pr-2";
