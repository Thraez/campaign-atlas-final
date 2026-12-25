import { useCallback, useEffect, useState } from "react";
import { loadAtlasContent } from "@/atlas/content/loader";
import type { AtlasProject } from "@/atlas/content/schema";

/** Shared load for the simple reader pages (Browse, Timeline, Credits,
 *  Secrets): fetch the atlas on mount, exposing project/error so the caller
 *  can render `<AtlasLoadState>` while neither is settled. After a failure it
 *  tries again by `retry`, or by itself once the connection is back. */
export function useAtlasContent() {
  const [project, setProject] = useState<AtlasProject | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    loadAtlasContent(true)
      .then(setProject)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const retry = useCallback(() => {
    setError(null);
    load();
  }, [load]);
  // Bound only while an error shows, so it can't loop or reload a page that works.
  useEffect(() => {
    if (!error) return;
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [error, retry]);

  return { project, error, retry };
}
