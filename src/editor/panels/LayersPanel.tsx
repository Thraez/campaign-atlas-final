/**
 * The pictures of the map in view (R-66): add one, order them, place them, or
 * put a better version in one's place. A picture has no "who sees it" of its
 * own: everyone who sees the map sees it, so the DM is asked first.
 */
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LayerV2, MapV2 } from "@/atlas/content/schemaV2";
import { bigMapWords, pictureSize } from "../model/bigPicture";
import type { Mark } from "../canvas/MarkedShape";
import type { Command } from "../model/commands";
import { layersInOrder, moveLayer, removeLayer, updateLayer } from "../model/layers";
import { BlendPanel } from "../blend/BlendPanel";
import { BigPicture } from "./BigPicture";
import {
  Group,
  Hint,
  NumberField,
  Panel,
  Problem,
  PublicWarning,
  RangeField,
  TextField,
} from "./fields";
import { PlacePicture } from "./PlacePicture";

const ACCEPT = "image/png,image/jpeg,image/webp";
const nameOf = (l: LayerV2) => l.name ?? l.src.replace(/^.*\//, "");

interface Pending {
  file: File;
  /** null: a new picture. */
  layerId: string | null;
  /** What to say of it when it is very big. */
  big: string[];
}

export function LayersPanel({
  map,
  seenBy,
  isPublic,
  picked,
  urlOf,
  run,
  onPick,
  onImage,
  onDraw,
  onSea,
  onMark,
  onClose,
}: {
  map: MapV2;
  /** Names of the campaigns whose players see this map. */
  seenBy: string[];
  isPublic: boolean;
  picked: string | null;
  /** Where the editor reads a picture from. */
  urlOf: (src: string) => string;
  run: (label: string, c: Command) => boolean;
  onPick: (layerId: string | null) => void;
  /** Upload and use a picture. Resolves to why it failed, or null. */
  onImage: (file: File, layerId: string | null) => Promise<string | null>;
  /** Draw a shape to leave out of this picture. */
  onDraw: (layerId: string) => void;
  onSea: (layerId: string) => void;
  /** Show a shape on the map. */
  onMark: (mark: Mark | null) => void;
  onClose: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const [asking, setAsking] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const send = async ({ file, layerId }: Pending) => {
    setAsking(null);
    setBusy(true);
    setProblem(await onImage(file, layerId));
    setBusy(false);
  };
  const choose = (layerId: string | null) => {
    target.current = layerId;
    picker.current?.click();
  };
  const take = async (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPT.split(",").includes(file.type)) {
      setProblem("A picture has to be a PNG, JPEG or WebP image.");
      return;
    }
    setProblem(null);
    const layerId = target.current;
    const next = { file, layerId, big: bigMapWords(file.name, await pictureSize(file)) };
    if (seenBy.length > 0 || next.big.length > 0) setAsking(next);
    else void send(next);
  };

  // As a stack looks: the top one first.
  const layers = layersInOrder(map).reverse();
  // A map's only picture needs no picking.
  const layer = layers.length === 1 ? layers[0] : layers.find((l) => l.id === picked);
  const update = (patch: Parameters<typeof updateLayer>[2]) =>
    !!layer && run("Change a picture", updateLayer(map.id, layer.id, patch));
  const number = (key: "x" | "y") => (v: number | undefined) =>
    v !== undefined && update({ [key]: v });
  const resize = (key: "width" | "height") => (v: number | undefined) => {
    if (!layer || v === undefined || !(v > 0)) return false;
    const k = v / layer[key];
    return update({ width: layer.width * k, height: layer.height * k });
  };

  return (
    <Panel title={`Pictures of ${map.name}`} onClose={onClose}>
      <input
        ref={picker}
        type="file"
        accept={ACCEPT}
        className="hidden"
        aria-label="Picture file"
        onChange={(e) => {
          void take(e.target.files?.[0]);
          // The same file can be chosen again.
          e.target.value = "";
        }}
      />
      {isPublic && <PublicWarning />}
      {asking && (
        <div role="alert" className="space-y-2 rounded border border-primary/60 bg-primary/10 p-2">
          <BigPicture words={asking.big} />
          {seenBy.length > 0 && (
            <p>
              Players of {seenBy.join(" and ")} see this map, so they get {asking.file.name} the
              next time you publish. Is there nothing secret on it?
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void send(asking)}>
              Use it
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setAsking(null)}>
              Don't use it
            </Button>
          </div>
        </div>
      )}
      {problem && <Problem>{problem}</Problem>}
      <Group title="Top to bottom">
        <ul className="space-y-1">
          {layers.map((l, i) => (
            <li key={l.id} className="flex items-center gap-1">
              <button
                type="button"
                aria-pressed={l.id === layer?.id}
                onClick={() => onPick(l.id === picked ? null : l.id)}
                className={`min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${l.id === layer?.id ? "bg-primary/20" : ""}`}
              >
                {nameOf(l)}
              </button>
              {layers.length > 1 && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={i === 0}
                    aria-label={`Move ${nameOf(l)} up`}
                    onClick={() => run("Reorder pictures", moveLayer(map.id, l.id, 1))}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={i === layers.length - 1}
                    aria-label={`Move ${nameOf(l)} down`}
                    onClick={() => run("Reorder pictures", moveLayer(map.id, l.id, -1))}
                  >
                    <ArrowDown />
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          disabled={busy}
          onClick={() => choose(null)}
        >
          <ImagePlus /> {busy ? "Adding the picture" : "Lay another picture over it"}
        </Button>
      </Group>
      {layer ? (
        <Group title={nameOf(layer)}>
          <TextField
            key={layer.id}
            label="What you call it (not on the players' site)"
            value={layer.name ?? ""}
            placeholder={nameOf(layer)}
            onCommit={(name) => update({ name })}
          />
          <BlendPanel
            key={`blend ${layer.id}`}
            mapId={map.id}
            inside={map.parent !== undefined}
            layer={layer}
            run={run}
            onDraw={() => onDraw(layer.id)}
            onSea={() => onSea(layer.id)}
            onMark={onMark}
          />
          <RangeField
            label="How solid it is"
            value={layer.opacity ?? 1}
            onCommit={(opacity) => update({ opacity })}
          />
          {layers.length > 1 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <NumberField label="From the left" value={layer.x} onCommit={number("x")} />
                <NumberField label="From the top" value={layer.y} onCommit={number("y")} />
                <NumberField label="Width" value={layer.width} onCommit={resize("width")} />
                <NumberField label="Height" value={layer.height} onCommit={resize("height")} />
              </div>
              <PlacePicture
                key={`place ${layer.id}`}
                map={map}
                layer={layer}
                url={urlOf(layer.src)}
                onPlace={update}
              />
              <Hint>
                Or drag it on the map, and a corner to resize it. On a corner, Shift stretches it
                and Alt keeps its middle in place.
              </Hint>
            </>
          )}
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={busy}
            onClick={() => choose(layer.id)}
          >
            Use a better version of this picture
          </Button>
          <Hint>
            It has to show the same part of the map. Pins, routes, areas and fog stay where they
            are.
          </Hint>
          {layers.length > 1 && (
            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={() => run("Remove a picture", removeLayer(map.id, layer.id))}
            >
              <Trash2 /> Remove this picture
            </Button>
          )}
        </Group>
      ) : (
        <Hint>Pick a picture to change it.</Hint>
      )}
    </Panel>
  );
}
