/** The first picture of a note (R-63): the one a monument is known by. */
import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { imageUrl, type EditorNote } from "../api";
import { allMaps } from "../model/commands";
import { layerPath } from "../model/tree";
import { Group, Hint, Problem } from "./fields";
import type { NoteActions, NoteView } from "./noteUi";

const isWeb = (src: string) => /^(https?:|data:)/i.test(src);

export function NotePicture({
  note,
  picture,
  view,
  actions,
  onPicture,
}: {
  note: EditorNote;
  picture: string | undefined;
  view: NoteView;
  actions: Pick<NoteActions, "pictures" | "upload">;
  onPicture: (src: string | null) => void;
}) {
  const [choices, setChoices] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const url = (src: string) => (isWeb(src) ? src : imageUrl(layerPath(note.world, src)));

  const attempt = async (what: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await what();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
    setBusy(false);
  };
  const upload = (file: File | undefined) =>
    file && attempt(async () => onPicture((await actions.upload(note.world, file)).src));
  const browse = () =>
    attempt(async () => {
      // A map's own image on a note could show what the map hides: the build refuses it.
      const maps = new Set(
        allMaps(view.set).flatMap(({ world, map }) =>
          world === note.world ? map.layers.flatMap((l) => [l.src, l.tileSrc]) : [],
        ),
      );
      setChoices((await actions.pictures(note.world)).filter((p) => !maps.has(p)));
    });

  return (
    <Group title="Picture">
      {picture ? (
        <img
          src={url(picture)}
          alt={`Picture of ${note.title}`}
          className="max-h-48 max-w-full rounded border"
        />
      ) : (
        note.type.toLowerCase() === "monument" && (
          <Problem>
            This monument has no picture. Players see it in a place&apos;s story only once it has
            one.
          </Problem>
        )
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          <ImagePlus /> Upload a picture
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          aria-expanded={choices !== null}
          onClick={() => (choices ? setChoices(null) : void browse())}
        >
          Pick one
        </Button>
        {picture && (
          <Button size="sm" variant="ghost" onClick={() => onPicture(null)}>
            Take it away
          </Button>
        )}
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        aria-label="Picture file"
        onChange={(e) => {
          void upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {problem && <Problem>{problem}</Problem>}
      {choices?.length === 0 && <Hint>This world has no pictures yet. Upload one.</Hint>}
      {choices && choices.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label="This world's pictures">
          {choices.map((p) => (
            <li key={p}>
              <button
                type="button"
                title={p}
                className="block w-full rounded border hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  onPicture(p);
                  setChoices(null);
                }}
              >
                <img
                  src={url(p)}
                  alt={p.replace(/^images\//, "")}
                  loading="lazy"
                  className="h-16 w-full rounded object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
}
