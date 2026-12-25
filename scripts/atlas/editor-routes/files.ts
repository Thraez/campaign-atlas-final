/**
 * What is in a world's `_atlas/images` and `_atlas/audio` folders, and one
 * sound file to listen to (R-66). Read only.
 */
import fs from "node:fs";
import path from "node:path";
import {
  isSafeWorldId,
  readAudioPath,
  readMapImagePath,
} from "../../../src/atlas/content/v2SourceSet";
import type { DevRoute } from "../../vite-plugin-atlas-save";
import { DEV_EDITOR_V2_PATHS } from "../devRoutes";
import { editorReply, EditorRouteError, insideRoot, readEditorConfig } from "./contentRoot";

const AUDIO_TYPES: Record<string, string> = {
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  m4a: "audio/mp4",
  wav: "audio/wav",
};

export const filesRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.files,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const world = url.searchParams.get("world") ?? "";
      if (!isSafeWorldId(world)) throw new EditorRouteError(403, "PathRefused", "unknown world");
      const { contentRoot } = readEditorConfig(root);
      const names = (folder: string) => {
        const dir = insideRoot(contentRoot, `${world}/_atlas/${folder}`);
        if (!fs.existsSync(dir)) return [];
        return fs
          .readdirSync(dir, { withFileTypes: true })
          .filter((d) => d.isFile() && !d.name.startsWith("."))
          .map((d) => d.name)
          .sort();
      };
      const usable = (n: string) => readAudioPath(`${world}/_atlas/audio/${n}`) !== null;
      const audio = names("audio");
      const images = names("images").filter((n) => readMapImagePath(`${world}/_atlas/images/${n}`));
      const size = (n: string) =>
        fs.statSync(insideRoot(contentRoot, `${world}/_atlas/images/${n}`)).size;
      return {
        status: 200,
        json: {
          images: images.map((n) => `images/${n}`),
          sizes: Object.fromEntries(images.map((n) => [`images/${n}`, size(n)])),
          audio: audio.filter(usable).map((n) => `audio/${n}`),
          unusableAudio: audio.filter((n) => !usable(n)),
        },
      };
    }),
};

export const audioRoute: DevRoute = {
  method: "GET",
  path: DEV_EDITOR_V2_PATHS.audio,
  takesBuildLock: false,
  body: null,
  handle: ({ root, url }) =>
    editorReply(async () => {
      const rel = url.searchParams.get("path") ?? "";
      const at = readAudioPath(rel);
      if (!at) throw new EditorRouteError(403, "PathRefused", "that isn't a sound file");
      const abs = insideRoot(readEditorConfig(root).contentRoot, rel);
      if (!fs.existsSync(abs)) throw new EditorRouteError(404, "NotFound", `${rel} is missing`);
      return {
        status: 200,
        bytes: fs.readFileSync(abs),
        headers: {
          "Content-Type": AUDIO_TYPES[path.extname(at.file).slice(1)],
          "Cache-Control": "no-cache",
          "X-Content-Type-Options": "nosniff",
        },
      };
    }),
};
