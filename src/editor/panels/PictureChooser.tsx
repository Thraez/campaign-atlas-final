/** Pick one of a world's pictures, or upload a new one (R-63, R-72). */
import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { smallImageUrl } from "../api";
import { bigNotePictureWords } from "../model/bigPicture";
import { layerPath } from "../model/tree";
import { pictureName, useNotePictures } from "../useNotePictures";
import { BigPicture } from "./BigPicture";
import { Hint, Problem } from "./fields";
import type { NoteActions } from "./noteUi";

const SHOWN = 30;

export function PictureChooser({
  set,
  world,
  actions,
  onPick,
}: {
  set: SourceSet;
  world: string;
  actions: Pick<NoteActions, "pictures" | "upload">;
  /** Gets `images/<file>`. */
  onPick: (src: string) => void;
}) {
  const { list, problem } = useNotePictures(set, world, actions.pictures);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [big, setBig] = useState<{ file: File; words: string[] } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  // As it is when the upload is done: the DM may have typed on in the note.
  const latest = useRef(onPick);
  useEffect(() => {
    latest.current = onPick;
  });
  const take = (file: File | undefined) => {
    if (!file) return;
    setRefused(null);
    const words = bigNotePictureWords(file.name, file.size);
    if (words.length > 0) setBig({ file, words });
    else void upload(file);
  };
  const upload = async (file: File) => {
    setBig(null);
    setBusy(true);
    setRefused(null);
    try {
      const { src } = await actions.upload(world, file);
      latest.current(src);
    } catch (e) {
      setRefused(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const q = query.trim().toLowerCase();
  const found = (list ?? []).filter((p) => pictureName(p).toLowerCase().includes(q));
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          className="h-9 min-w-0 flex-1"
          aria-label="Find a picture"
          placeholder="Find a picture"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          className="h-9"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          <ImagePlus /> {busy ? "Uploading" : "Upload"}
        </Button>
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        aria-label="Picture file"
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {big && (
        <BigPicture words={big.words}>
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={() => void upload(big.file)}>
              Use it
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setBig(null)}>
              Don't use it
            </Button>
          </div>
        </BigPicture>
      )}
      {(refused ?? problem) && <Problem>{refused ?? problem}</Problem>}
      {list?.length === 0 && <Hint>This world has no pictures yet. Upload one.</Hint>}
      {list && list.length > 0 && found.length === 0 && <Hint>No picture matches.</Hint>}
      {found.length > 0 && (
        <ul
          className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto p-0.5"
          aria-label="This world's pictures"
        >
          {found.slice(0, SHOWN).map((p) => (
            <li key={p}>
              <button
                type="button"
                title={pictureName(p)}
                className="block w-full rounded border text-left hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onPick(p)}
              >
                <img
                  src={smallImageUrl(layerPath(world, p))}
                  alt=""
                  loading="lazy"
                  className="h-16 w-full rounded-t object-cover"
                />
                <span className="block truncate px-1 py-0.5 text-xs">{pictureName(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > SHOWN && <Hint>{found.length - SHOWN} more. Type to narrow the list.</Hint>}
    </div>
  );
}
