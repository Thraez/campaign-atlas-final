/** The first picture of a note (R-63): the one a monument is known by. */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { imageUrl, type EditorNote } from "../api";
import { layerPath } from "../model/tree";
import { Group, Problem } from "./fields";
import type { NoteActions, NoteView } from "./noteUi";
import { PictureChooser } from "./PictureChooser";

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
  const [choosing, setChoosing] = useState(false);
  return (
    <Group title="Main picture">
      {picture ? (
        <img
          src={isWeb(picture) ? picture : imageUrl(layerPath(note.world, picture))}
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
          aria-expanded={choosing}
          onClick={() => setChoosing(!choosing)}
        >
          {picture ? "Change picture" : "Choose a picture"}
        </Button>
        {picture && (
          <Button size="sm" variant="ghost" onClick={() => onPicture(null)}>
            Take it away
          </Button>
        )}
      </div>
      {choosing && (
        <PictureChooser
          set={view.set}
          world={note.world}
          actions={actions}
          onPick={(src) => {
            onPicture(src);
            setChoosing(false);
          }}
        />
      )}
    </Group>
  );
}
