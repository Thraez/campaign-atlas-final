/** `GET /__atlas/v2/source` (ADR-0005). Read only. */
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { editorConfigFile, TEST_WORLD_CONFIG } from "../liveContent";
import { editorReply, hashOf, readEditorConfig, readSourceFiles, topFolders } from "./contentRoot";

export const sourceRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.source,
  takesBuildLock: false,
  body: null,
  handle: ({ root }) =>
    editorReply(async () => {
      const cfg = readEditorConfig(root);
      return {
        status: 200,
        json: {
          hosting: cfg.hosting,
          pagesCampaign: cfg.pagesCampaign,
          ...(editorConfigFile(root) === TEST_WORLD_CONFIG ? { testWorld: true } : {}),
          folders: topFolders(cfg.contentRoot),
          reads: { include: cfg.include, exclude: cfg.exclude },
          files: [...readSourceFiles(cfg.contentRoot)].map(([path, text]) => ({
            path,
            text,
            hash: hashOf(text),
          })),
        },
      };
    }),
};
