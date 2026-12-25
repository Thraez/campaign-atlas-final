import { useEffect } from "react";

/** The site's own name, as the page head ships it, while a page has put its name before it. */
let site: string | null = null;

export function siteTitle(): string {
  return (site ?? (typeof document === "undefined" ? "" : document.title)).trim() || "Atlas";
}

/** Names the page in the browser tab and the Back list: "Browse · Lantern Road" (R-69). */
export function usePageTitle(page: string | undefined): void {
  useEffect(() => {
    if (!page) return;
    const own = (site ??= document.title);
    document.title = `${page} · ${siteTitle()}`;
    return () => {
      document.title = own;
      site = null;
    };
  }, [page]);
}
