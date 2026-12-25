/** The calls behind the preview and Publish screens. */
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { call, post } from "../api";
import type { Job, JobKind } from "./types";

export interface JobApi {
  start(kind: JobKind, campaign?: string): Promise<Job>;
  latest(kind: JobKind): Promise<Job | null>;
  stop(kind: JobKind): Promise<void>;
  /** The last check that ended, also from before the server was started. */
  report(): Promise<Job | null>;
}

const START = { preview: PATHS.preview, check: PATHS.publishCheck, push: PATHS.publishPush };

export const jobApi: JobApi = {
  start: async (kind, campaign) =>
    (await post<{ job: Job }>(START[kind], JSON.stringify({ campaign }))).job,
  latest: async (kind) => (await call<{ job: Job | null }>(`${PATHS.job}?kind=${kind}`)).job,
  report: async () => (await call<{ job: Job | null }>(PATHS.publishReport)).job,
  stop: async (kind) => {
    await post(PATHS.jobStop, JSON.stringify({ kind }));
  },
};
