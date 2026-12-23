import { useCallback, useEffect, useRef, useState } from "react";
import type { JobApi } from "./api";
import type { Job, JobKind } from "./types";

const POLL_MS = 500;
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One kind of job on the server, followed while this is on screen. */
export function useJob(api: JobApi, kind: JobKind) {
  const [job, setJob] = useState<Job | null>(null);
  /** Why it couldn't be started or followed. */
  const [problem, setProblem] = useState<string | null>(null);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  useEffect(() => {
    if (job?.state !== "running") return;
    const timer = setTimeout(() => {
      api.latest(kind).then(
        (j) => {
          if (!here.current) return;
          setProblem(null);
          // Gone: the server was started again meanwhile.
          setJob(j ?? { ...job, state: "stopped" });
        },
        (e) => {
          if (!here.current) return;
          setProblem(words(e));
          setJob({ ...job }); // Ask again.
        },
      );
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [api, kind, job]);

  /** `ready` runs first; its answer, when there is one, is why it can't start. */
  const start = useCallback(
    async (ready: () => Promise<string | null>, campaign?: string) => {
      setJob(null);
      setProblem(null);
      try {
        const why = await ready();
        if (!here.current) return;
        if (why) return setProblem(why);
        const started = await api.start(kind, campaign);
        if (here.current) setJob(started);
        // Left while it was starting: nobody would stop it.
        else await api.stop(kind);
      } catch (e) {
        if (here.current) setProblem(words(e));
      }
    },
    [api, kind],
  );

  return { job, problem, start, follow: setJob };
}
