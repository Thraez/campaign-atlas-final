/**
 * The editor's long jobs (the player preview, the publish check, the push):
 * one at a time, holding the build lock until the last child process has
 * ended. The page asks how it goes, so it can be closed and opened again.
 */
import type { Finding, Job, JobKind } from "../../../src/editor/publish/types";
import { holdBuildLockUntilSettled, isBuildInFlight } from "../buildLock";
import { EditorRouteError } from "../editor-routes/contentRoot";
import { Stopped } from "./child";

/** A failure the DM can act on; anything else thrown is shown as its own words. */
export class JobFailure extends Error {
  constructor(readonly findings: Finding[]) {
    super(findings.map((f) => f.message).join("\n"));
  }
}

export interface JobControl {
  job: Job;
  signal: AbortSignal;
  /** The steps to come, so the DM sees how long the road is. */
  plan(labels: string[]): void;
  /** `label` starts and the one before it is done. Throws `Stopped` after a stop. */
  step(label: string): void;
  detail(text: string): void;
}

interface Entry {
  job: Job;
  stop: AbortController;
  over: Promise<void>;
}

const latest = new Map<JobKind, Entry>();

const NAMES: Record<JobKind, string> = {
  preview: "A player preview is being built",
  check: "The publish check is running",
  push: "The atlas is being sent",
};

export function latestJob(kind: JobKind): Job | null {
  return latest.get(kind)?.job ?? null;
}

/** Start `work`. Refuses while another job (409) or any other build (423) runs. */
export function startJob(
  kind: JobKind,
  work: (c: JobControl) => Promise<void>,
  /** Told the finished job. */
  onEnd: (job: Job) => void = () => {},
): Job {
  for (const [k, e] of latest) {
    if (e.job.state === "running") {
      throw new EditorRouteError(409, "Busy", `${NAMES[k]}. Wait for it, or stop it first.`);
    }
  }
  if (isBuildInFlight()) {
    throw new EditorRouteError(423, "Locked", "Another build is still running.");
  }
  const job: Job = { kind, state: "running", steps: [], findings: [] };
  const stop = new AbortController();
  const at = () => job.steps.find((s) => s.state === "running");
  const control: JobControl = {
    job,
    signal: stop.signal,
    plan(labels) {
      job.steps.push(...labels.map((label) => ({ label, state: "waiting" as const })));
    },
    step(label) {
      if (stop.signal.aborted) throw new Stopped();
      const now = at();
      if (now?.label === label) return;
      if (now) now.state = "done";
      let next = job.steps.find((s) => s.label === label && s.state === "waiting");
      if (!next) job.steps.push((next = { label, state: "waiting" }));
      next.state = "running";
    },
    detail(text) {
      const now = at();
      if (now) now.detail = text;
    },
  };
  // Started in a microtask, so the lock is held before any of it runs.
  const over = Promise.resolve()
    .then(() => work(control))
    .then(() => {
      if (stop.signal.aborted) throw new Stopped();
      for (const s of job.steps) s.state = "done";
      job.state = "done";
    })
    .catch((e: unknown) => {
      if (e instanceof Stopped || stop.signal.aborted) {
        job.state = "stopped";
        return;
      }
      const now = at();
      if (now) now.state = "failed";
      job.findings =
        e instanceof JobFailure
          ? e.findings
          : [
              {
                message: "It stopped with an error.",
                detail: e instanceof Error ? e.message : String(e),
              },
            ];
      job.state = "failed";
    })
    .then(() => {
      job.endedAt = new Date().toISOString();
      onEnd(job);
    })
    .catch((e: unknown) => console.warn(`[atlas] the end of a ${kind} job: ${String(e)}`));
  latest.set(kind, { job, stop, over });
  holdBuildLockUntilSettled(over);
  return job;
}

/** Stop a running job and wait until its processes are gone. A push isn't stopped half way. */
export async function stopJob(kind: JobKind): Promise<void> {
  const e = latest.get(kind);
  if (!e || kind === "push") return;
  e.stop.abort();
  await e.over;
}

/** Test-only. */
export async function __resetJobsForTests(): Promise<void> {
  for (const e of latest.values()) e.stop.abort();
  await Promise.all([...latest.values()].map((e) => e.over));
  latest.clear();
}
