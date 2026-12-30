/**
 * Add map (ADR-0006, E3): an image, where it goes, its name and its size in the
 * world. Several images make several maps in one step, and an SVG is drawn as
 * a PNG first (R-71). From a pin (R-125) it is one map, and the pin says where and what it is.
 */
import { useEffect, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SourceSet } from "@/atlas/content/v2SourceSet";
import { bigMapWords, pictureSize } from "../model/bigPicture";
import { allMaps } from "../model/commands";
import { readNumber } from "../model/number";
import { NO_SCALE, UNITS } from "../model/scale";
import { DEFAULT_SVG_SIDE, isSvg, MAX_SVG_SIDE, svgToPng } from "../model/svgMap";
import type { PinPlace } from "../model/addMaps";
import type { AddMapsRequest } from "../uploadMaps";
import { BigPicture } from "./BigPicture";
import {
  Field,
  Group,
  Hint,
  NumberField,
  Panel,
  Problem,
  PublicWarning,
  selectOf,
  SelectField,
} from "./fields";

const ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";
const MIN_SVG_SIDE = 256;
const NEW = " new";

const nameOf = (file: File) => {
  const words = file.name
    .replace(/\.[^.]*$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const bigOnes = async (files: readonly File[]): Promise<string[][]> => {
  const all = await Promise.all(files.map(async (f) => bigMapWords(f.name, await pictureSize(f))));
  return all.filter((words) => words.length > 0);
};

interface Chosen {
  file: File;
  name: string;
}

export function AddMapPanel({
  set,
  here,
  place,
  isPublic,
  onAdd,
  onClose,
}: {
  set: SourceSet;
  /** The map on screen: a new map goes inside it unless the DM says otherwise. */
  here: string | null;
  /** The pin of `here` this is a map of, by its name. */
  place?: PinPlace & { name: string };
  isPublic: boolean;
  /** Resolves to why it failed, or null. */
  onAdd: (r: AddMapsRequest) => Promise<string | null>;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [svgSide, setSvgSide] = useState(DEFAULT_SVG_SIDE);
  const [parent, setParent] = useState(here ?? "");
  const [world, setWorld] = useState(set.atlas.worlds.length > 0 ? "" : NEW);
  const [worldName, setWorldName] = useState("");
  const [width, setWidth] = useState("");
  const [unit, setUnit] = useState<string>("mi");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** What the DM has been told about very big files, one entry each. */
  const [big, setBig] = useState<string[][]>([]);
  const picker = useRef<HTMLInputElement>(null);

  const [first] = chosen;
  const many = chosen.length > 1;
  const file = first?.file;
  const svgs = chosen.some((c) => isSvg(c.file));

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Told as soon as they are chosen. An SVG has no size of its own: `submit` looks at what is drawn.
  useEffect(() => {
    let live = true;
    void bigOnes(chosen.filter((c) => !isSvg(c.file)).map((c) => c.file)).then(
      (b) => live && setBig(b),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- typing a name keeps the files
  }, [chosen.length, file, svgSide]);

  const take = (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    if (place && files.length > 1) return setProblem("Choose one image for this place.");
    const wrong = files.find((f) => !ACCEPT.split(",").includes(f.type));
    if (wrong) {
      setProblem(`${wrong.name} can't be a map. Use PNG, JPEG, WebP or SVG images.`);
      return;
    }
    setProblem(null);
    // A better file for the one map being added keeps the name already typed.
    const typed = files.length === 1 && chosen.length === 1 ? chosen[0].name.trim() : "";
    const kept = typed || place?.name;
    setChosen(files.map((f) => ({ file: f, name: kept || nameOf(f) })));
  };
  const rename = (i: number, name: string) =>
    setChosen((all) => all.map((c, j) => (j === i ? { ...c, name } : c)));

  const submit = async () => {
    if (chosen.length === 0) return setProblem("Choose an image first.");
    if (chosen.some((c) => !c.name.trim())) {
      return setProblem(many ? "Give every map a name." : "Give the map a name.");
    }
    const across = many || width.trim() === "" ? null : readNumber(width);
    if (across !== null && !(across > 0)) return setProblem("The width must be a number above 0.");
    if (parent === "" && !world) return setProblem("Choose a world, or A new world.");
    if (parent === "" && world === NEW && !worldName.trim()) {
      return setProblem("Give the new world a name.");
    }
    setProblem(null);
    setBusy(true);
    const maps: Chosen[] = [];
    for (const c of chosen) {
      try {
        const image = isSvg(c.file) ? await svgToPng(c.file, svgSide) : c.file;
        maps.push({ file: image, name: c.name.trim() });
      } catch (e) {
        setBusy(false);
        setProblem(`${c.file.name}: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }
    const told = new Set(big.map((words) => words[0]));
    const now = await bigOnes(maps.map((m) => m.file));
    if (now.some((words) => !told.has(words[0]))) {
      setBusy(false);
      setBig(now);
      return;
    }
    const failed = await onAdd({
      maps,
      scaleFor: (px) =>
        across === null ? NO_SCALE : { unitsPerPixel: across / px, unitLabel: unit },
      where: parent
        ? { kind: "inside", parent, place: place && { pin: place.pin, was: place.was } }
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
    <Panel title={place ? `Add a map of ${place.name}` : "Add map"} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {isPublic && <PublicWarning />}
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
            take(e.dataTransfer.files);
          }}
          className={`flex min-h-36 w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-md border border-dashed p-3 text-muted-foreground hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${over ? "border-primary bg-primary/10" : ""}`}
        >
          {preview ? (
            <img src={preview} alt="" className="max-h-44 max-w-full rounded" />
          ) : (
            <ImagePlus className="h-7 w-7" aria-hidden />
          )}
          <span className="max-w-full truncate text-xs">
            {many
              ? `${chosen.length} images`
              : file
                ? file.name
                : place
                  ? "Drop its picture here, or click to choose"
                  : "Drop map images here, or click to choose"}
          </span>
        </button>
        <input
          ref={picker}
          type="file"
          accept={ACCEPT}
          multiple={!place}
          className="hidden"
          aria-label="Map image"
          onChange={(e) => {
            take(e.target.files);
            // The same files can be chosen again.
            e.target.value = "";
          }}
        />
        {many ? (
          <Group title="Their names">
            <ul className="space-y-1">
              {chosen.map((c, i) => (
                <li key={i} className="flex items-center gap-1">
                  <Input
                    aria-label={`Name of ${c.file.name}`}
                    className="h-9"
                    value={c.name}
                    onChange={(e) => rename(i, e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0"
                    aria-label={`Leave out ${c.file.name}`}
                    onClick={() => setChosen((all) => all.filter((_, j) => j !== i))}
                  >
                    <X />
                  </Button>
                </li>
              ))}
            </ul>
          </Group>
        ) : (
          <Field label="Name">
            {(id) => (
              <Input
                id={id}
                className="h-9"
                disabled={!first}
                placeholder={first ? undefined : "Choose an image first"}
                value={first?.name ?? place?.name ?? ""}
                onChange={(e) => rename(0, e.target.value)}
              />
            )}
          </Field>
        )}
        {svgs && (
          <div className="space-y-1">
            <NumberField
              label="Longest side of an SVG, in pixels"
              value={svgSide}
              onCommit={(v) => {
                if (v === undefined || v < MIN_SVG_SIDE || v > MAX_SVG_SIDE) return false;
                setSvgSide(Math.round(v));
                return true;
              }}
            />
            <Hint>
              An SVG is drawn as a PNG of this size, from {MIN_SVG_SIDE} to {MAX_SVG_SIDE}. Only the
              picture is kept: hidden layers and anything else in the file stay out.
            </Hint>
          </div>
        )}
        {!place && (
          <SelectField
            label={many ? "Where do they go?" : "Where does it go?"}
            value={parent}
            onChange={setParent}
            options={[
              { value: "", label: "On the ocean" },
              ...allMaps(set).map(({ map }) => ({ value: map.id, label: `Inside ${map.name}` })),
            ]}
          />
        )}
        {parent === "" && (
          <>
            <SelectField
              label="World"
              value={world}
              onChange={setWorld}
              options={[
                ...(world ? [] : [{ value: "", label: "Choose one" }]),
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
        {many ? (
          <Hint>Set how wide each one is in its own settings, for distances.</Hint>
        ) : (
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
        )}
        {big.map((words) => (
          <BigPicture key={words[0]} words={words} />
        ))}
        {problem && <Problem>{problem}</Problem>}
        <Button type="submit" className="w-full" disabled={busy}>
          {many
            ? busy
              ? "Adding the maps"
              : `Add ${chosen.length} maps`
            : busy
              ? "Adding the map"
              : "Add map"}
          {!busy && big.length > 0 && " anyway"}
        </Button>
        <Hint>
          {many
            ? "They start hidden from players, side by side. You place each one next."
            : place
              ? "It goes at the pin, and the pin opens it. It starts hidden from players. You place it next."
              : "It starts hidden from players. You place it next."}
        </Hint>
      </form>
    </Panel>
  );
}
