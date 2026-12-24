/** Add map (ADR-0006, E3): an image, where it goes, its name and its size in the world. */
import { useEffect, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { allMaps } from "../model/commands";
import { readNumber } from "../model/number";
import { NO_SCALE, UNITS } from "../model/scale";
import type { MapScale } from "@/atlas/content/schema";
import { Field, Group, Hint, Panel, Problem, selectOf, SelectField } from "./fields";

export interface AddMapRequest {
  file: File;
  name: string;
  /** Units across the whole map, or null to set it later. */
  scaleFor: (imageWidth: number) => MapScale;
  where:
    | { kind: "inside"; parent: string }
    | { kind: "ocean"; world: { id: string } | { newName: string } };
}

const ACCEPT = "image/png,image/jpeg,image/webp";
const NEW = " new";

const nameOf = (file: File) => {
  const words = file.name
    .replace(/\.[^.]*$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function AddMapPanel({
  set,
  here,
  isPublic,
  onAdd,
  onClose,
}: {
  set: SourceSet;
  /** The map on screen: a new map goes inside it unless the DM says otherwise. */
  here: string | null;
  isPublic: boolean;
  /** Resolves to why it failed, or null. */
  onAdd: (r: AddMapRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [parent, setParent] = useState(here ?? "");
  const [world, setWorld] = useState(set.atlas.worlds[0] ?? NEW);
  const [worldName, setWorldName] = useState("");
  const [width, setWidth] = useState("");
  const [unit, setUnit] = useState<string>("mi");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const take = (f: File | undefined) => {
    if (!f) return;
    if (!ACCEPT.split(",").includes(f.type)) {
      setProblem("A map has to be a PNG, JPEG or WebP image.");
      return;
    }
    setProblem(null);
    setFile(f);
    if (!name.trim()) setName(nameOf(f));
  };

  const submit = async () => {
    if (!file) return setProblem("Choose an image first.");
    if (!name.trim()) return setProblem("Give the map a name.");
    const across = width.trim() === "" ? null : readNumber(width);
    if (across !== null && !(across > 0)) return setProblem("The width must be a number above 0.");
    if (parent === "" && world === NEW && !worldName.trim()) {
      return setProblem("Give the new world a name.");
    }
    setProblem(null);
    setBusy(true);
    const failed = await onAdd({
      file,
      name: name.trim(),
      scaleFor: (px) =>
        across === null ? NO_SCALE : { unitsPerPixel: across / px, unitLabel: unit },
      where: parent
        ? { kind: "inside", parent }
        : {
            kind: "ocean",
            world: world === NEW ? { newName: worldName.trim() } : { id: world },
          },
    });
    setBusy(false);
    if (failed) setProblem(failed);
  };

  const worldNames = new Map([...set.worlds].map(([id, w]) => [id, w.world.name]));
  return (
    <Panel title="Add map" onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {isPublic && (
          <p className="rounded border border-primary/50 bg-primary/10 p-2 text-xs">
            This test world is public: use invented maps only.
          </p>
        )}
        <button
          type="button"
          onClick={() => picker.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            take(e.dataTransfer.files[0]);
          }}
          className={`flex min-h-36 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-md border border-dashed p-3 text-muted-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${over ? "border-primary bg-primary/10" : ""}`}
        >
          {preview ? (
            <img src={preview} alt="" className="max-h-44 max-w-full rounded" />
          ) : (
            <ImagePlus className="h-7 w-7" aria-hidden />
          )}
          <span className="max-w-full truncate text-xs">
            {file ? file.name : "Drop a map image here, or click to choose one"}
          </span>
        </button>
        <input
          ref={picker}
          type="file"
          accept={ACCEPT}
          className="hidden"
          aria-label="Map image"
          onChange={(e) => take(e.target.files?.[0])}
        />
        <Field label="Name">
          {(id) => (
            <Input id={id} className="h-9" value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <SelectField
          label="Where does it go?"
          value={parent}
          onChange={setParent}
          options={[
            { value: "", label: "On the ocean" },
            ...allMaps(set).map(({ map }) => ({ value: map.id, label: `Inside ${map.name}` })),
          ]}
        />
        {parent === "" && (
          <>
            <SelectField
              label="World"
              value={world}
              onChange={setWorld}
              options={[
                ...set.atlas.worlds.map((id) => ({ value: id, label: worldNames.get(id) ?? id })),
                { value: NEW, label: "A new world" },
              ]}
            />
            {world === NEW && (
              <Field label="Name of the new world">
                {(id) => (
                  <Input
                    id={id}
                    className="h-9"
                    value={worldName}
                    onChange={(e) => setWorldName(e.target.value)}
                  />
                )}
              </Field>
            )}
          </>
        )}
        <Group title="How wide is the whole map?">
          <div className="flex gap-2">
            <Input
              aria-label="Width of the whole map"
              className="h-9"
              inputMode="decimal"
              placeholder="Set later"
              value={width}
              onChange={(e) => setWidth(e.target.value)}
            />
            <select
              aria-label="Unit"
              className={selectOf("w-28")}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            >
              {UNITS.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
          <Hint>Used for distances and travel times.</Hint>
        </Group>
        {problem && <Problem>{problem}</Problem>}
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "Adding the map" : "Add map"}
        </Button>
        <Hint>It starts hidden from players. You place it next.</Hint>
      </form>
    </Panel>
  );
}
