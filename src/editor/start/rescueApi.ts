/** Files of the atlas that can't be read, and what can be put back (`editor-routes/rescue.ts`). */
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { call, post } from "../api";

export interface RescueReply {
  broken: { file: string; line?: number; why: string }[];
  /** The newest earlier version that makes the atlas readable. */
  back: {
    id: string;
    at: string;
    /** `was`: the hash now, null when there is no file. `goes`: there was none then. */
    files: { path: string; was: string | null; goes: boolean }[];
  } | null;
}

export const rescueApi = {
  look: () => call<RescueReply>(PATHS.rescue),
  /** Resolves to the folder that now holds the files as they were. */
  putBack: async (back: NonNullable<RescueReply["back"]>) =>
    (await post<{ aside: string }>(PATHS.rescue, JSON.stringify({ back }))).aside,
};
