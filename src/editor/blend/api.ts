/** The live preview of maps blended into the sea: the calls to its two routes. */
import type { SeaTint } from "@/atlas/content/schema";
import type { BlendV2 } from "@/atlas/content/schemaV2";
import type { FadesOn, PictureOn, SeaRequest } from "../../../scripts/atlas/editor-routes/blend";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../../scripts/atlas/devRoutes";
import { ApiError, post } from "../api";

export type { FadesOn, PictureOn, SeaRequest };
/** A view's sea: its colour, and the picture of the maps' own colours over it. */
export interface Sea {
  color: string;
  tint?: SeaTint;
}

export interface BlendApi {
  /** The blended picture. `quick`: a small one, soon. `on`: its map, for engine 2 and to fade into land. */
  picture(
    path: string,
    blend: BlendV2,
    quick: boolean,
    signal: AbortSignal,
    on?: PictureOn | FadesOn,
  ): Promise<Blob>;
  sea(request: SeaRequest): Promise<Sea | null>;
}

const OFFLINE = "The editor's server isn't answering. Is it still running?";

export const blendApi: BlendApi = {
  async picture(path, blend, quick, signal, on) {
    let res: Response;
    try {
      const body = JSON.stringify({ path, blend, quick, on });
      res = await fetch(PATHS.blendPicture, { method: "POST", body, signal });
    } catch {
      throw new ApiError(0, OFFLINE);
    }
    if (res.ok) return res.blob();
    const said = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    const why = typeof said?.detail === "string" ? said.detail : "Something went wrong.";
    throw new ApiError(res.status, why);
  },
  sea: async (request) =>
    (await post<{ sea: Sea | null }>(PATHS.blendSea, JSON.stringify(request))).sea,
};
