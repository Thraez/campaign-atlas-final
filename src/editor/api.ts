/** The new editor's calls to its dev-server routes (ADR-0005). */
import type { NoteEntry } from "@/atlas/content/noteSource";
import type { ContentRules } from "@/atlas/content/scanContentFolder";
import { DEV_EDITOR_V2_PATHS as PATHS } from "../../scripts/atlas/devRoutes";

export interface SourceFile {
  path: string;
  text: string;
  hash: string;
}

export interface SourceReply {
  hosting: "public" | "private";
  /** The campaign whose site is the one online, when the config names one. */
  pagesCampaign?: string;
  /** The invented test world is open, not the real one. */
  testWorld?: true;
  /** Folders in the content root, whose names a new world can't take. */
  folders: string[];
  /** Which folders the build reads: a note can be nowhere else. */
  reads?: ContentRules;
  files: SourceFile[];
}

/** A note as the lists show it. Its text is read when it is opened. */
export interface EditorNote extends NoteEntry {
  /** The hash of the file. */
  hash: string;
}

export interface FileWrite {
  path: string;
  text: string | null;
  baseHash: string | null;
  /** A new note that was undone: kept in the trash, not in the archive. */
  undone?: boolean;
}

export interface UploadedImage {
  path: string;
  src: string;
  hash: string;
  width: number;
  height: number;
  /** As it is kept: a PNG is written anew, and can get bigger. */
  bytes: number;
}

/** A refused or failed call. `status` 0: the server wasn't reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly paths: string[] = [],
    /** The server's name for the refusal, when it gave one. */
    readonly code?: string,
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
    const code = typeof body?.error === "string" ? body.error : undefined;
    throw new ApiError(res.status, detail, Array.isArray(body?.paths) ? body.paths : [], code);
  }
}

export const post = <T>(url: string, body: BodyInit) => call<T>(url, { method: "POST", body });

export interface EditorApi {
  source(): Promise<SourceReply>;
  notes(): Promise<EditorNote[]>;
  /** One note's whole text. */
  note(path: string): Promise<SourceFile>;
  /** The pictures in a world's folder, as `images/<file>`. */
  images(world: string): Promise<string[]>;
  /** `over`: the DM chose their version over what is on disk, so that is kept as an earlier version first. */
  write(files: FileWrite[], over?: boolean): Promise<{ path: string; hash: string | null }[]>;
  /** Keep unsaved texts the DM gives up as an earlier version. */
  aside(files: { path: string; text: string }[]): Promise<void>;
  upload(world: string, file: File): Promise<UploadedImage>;
  /** With `ifUnused` the server refuses when a saved note or map uses the image. */
  trash(image: { path: string; hash: string }, restore: boolean, ifUnused?: boolean): Promise<void>;
}

export const editorApi: EditorApi = {
  source: () => call(PATHS.source),
  notes: async () => (await call<{ notes: EditorNote[] }>(PATHS.notes)).notes,
  note: (path) => call(`${PATHS.note}?path=${encodeURIComponent(path)}`),
  images: async (world) =>
    (await call<{ images: string[] }>(`${PATHS.images}?world=${encodeURIComponent(world)}`)).images,
  write: async (files, over) =>
    (
      await post<{ files: { path: string; hash: string | null }[] }>(
        PATHS.write,
        JSON.stringify({ files, ...(over && { over }) }),
      )
    ).files,
  aside: async (files) => {
    await post(PATHS.historyAside, JSON.stringify({ files }));
  },
  upload: (world, file) =>
    post(
      `${PATHS.image}?world=${encodeURIComponent(world)}&name=${encodeURIComponent(file.name)}`,
      file,
    ),
  trash: async (image, restore, ifUnused) => {
    await post(PATHS.imageTrash, JSON.stringify({ ...image, restore, ifUnused }));
  },
};

export const imageUrl = (path: string) => `${PATHS.image}?path=${encodeURIComponent(path)}`;

/** The same image as a small preview, for lists. */
export const smallImageUrl = (path: string) => `${imageUrl(path)}&small=1`;
