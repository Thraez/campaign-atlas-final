/** The new editor's calls to its dev-server routes (ADR-0005). */
import type { EntityVisibility } from "@/atlas/content/schema";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";

export interface SourceFile {
  path: string;
  text: string;
  hash: string;
}

export interface SourceReply {
  hosting: "public" | "private";
  /** Folders in the content root, whose names a new world can't take. */
  folders: string[];
  files: SourceFile[];
}

export interface EditorNote {
  id: string;
  title: string;
  aliases: string[];
  type: string;
  world: string;
  visibility: EntityVisibility;
}

export interface FileWrite {
  path: string;
  text: string | null;
  baseHash: string | null;
}

export interface UploadedImage {
  path: string;
  src: string;
  hash: string;
  width: number;
  height: number;
}

/** A refused or failed call. `status` 0: the server wasn't reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly paths: string[] = [],
  ) {
    super(message);
  }
}

const OFFLINE = "The editor's server isn't answering. Is it still running?";
const BUSY_TRIES = 40;
const BUSY_WAIT_MS = 750;

export async function call<T>(url: string, init?: RequestInit): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, init);
    } catch {
      throw new ApiError(0, OFFLINE);
    }
    // A build or another save holds the lock: wait for it.
    if (res.status === 423 && attempt < BUSY_TRIES) {
      await new Promise((r) => setTimeout(r, BUSY_WAIT_MS));
      continue;
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.ok && body) return body as T;
    const detail = typeof body?.detail === "string" ? body.detail : `Error ${res.status}`;
    throw new ApiError(res.status, detail, Array.isArray(body?.paths) ? body.paths : []);
  }
}

export const post = <T>(url: string, body: BodyInit) => call<T>(url, { method: "POST", body });

export interface EditorApi {
  source(): Promise<SourceReply>;
  notes(): Promise<EditorNote[]>;
  write(files: FileWrite[]): Promise<{ path: string; hash: string | null }[]>;
  upload(world: string, file: File): Promise<UploadedImage>;
  trash(image: { path: string; hash: string }, restore: boolean): Promise<void>;
}

export const editorApi: EditorApi = {
  source: () => call(PATHS.source),
  notes: async () => (await call<{ notes: EditorNote[] }>(PATHS.notes)).notes,
  write: async (files) =>
    (
      await post<{ files: { path: string; hash: string | null }[] }>(
        PATHS.write,
        JSON.stringify({ files }),
      )
    ).files,
  upload: (world, file) =>
    post(
      `${PATHS.image}?world=${encodeURIComponent(world)}&name=${encodeURIComponent(file.name)}`,
      file,
    ),
  trash: async (image, restore) => {
    await post(PATHS.imageTrash, JSON.stringify({ ...image, restore }));
  },
};

export const imageUrl = (path: string) => `${PATHS.image}?path=${encodeURIComponent(path)}`;
