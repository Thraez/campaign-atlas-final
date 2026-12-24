/** The older copies of the files the editor overwrote (R-73). */
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";
import { call } from "./api";

export interface CopiedFile {
  path: string;
  /** Newest first. */
  copies: { id: string; at: string }[];
}

export interface CopiesApi {
  list(): Promise<CopiedFile[]>;
  text(path: string, id: string): Promise<string>;
  /** The names in a world's picture folder, as its file writes them. */
  images(world: string): Promise<string[]>;
}

export const copiesApi: CopiesApi = {
  list: async () => (await call<{ files: CopiedFile[] }>(PATHS.copies)).files,
  text: async (path, id) =>
    (
      await call<{ text: string }>(
        `${PATHS.copy}?path=${encodeURIComponent(path)}&id=${encodeURIComponent(id)}`,
      )
    ).text,
  images: async (world) =>
    (await call<{ images: string[] }>(`${PATHS.files}?world=${encodeURIComponent(world)}`)).images,
};
