/** A world's pictures: how big each is, what uses it, its credit, and deleting one. */
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  formatBytes,
  MAP_SIZE_ERROR_BYTES,
  MAP_SIZE_WARN_BYTES,
  SIZE_ERROR_BYTES,
  SIZE_WARN_BYTES,
} from "@/atlas/assets/assetSize";
import type { WorldFileV2 } from "@/atlas/content/schemaV2";
import { smallImageUrl, type EditorNote } from "../api";
import type { Command } from "../model/commands";
import { pictureUses, showAllCredits, type PictureUse } from "../model/pictures";
import { layerPath } from "../model/tree";
import { setAssetCredit, setCredits } from "../model/world";
import { useWorldFiles } from "../useWorldFiles";
import { CheckField, Group, Hint, Panel, Problem, TextField } from "./fields";
import { refuse, say } from "../shell/say";

const SHOWN = 30;
const isWeb = (src: string) => /^(https?:|data:)/i.test(src);
const nameOf = (src: string) => src.replace(/^images\//, "");

type OpenUse = (use: PictureUse) => void;

function Uses({ uses, onOpen }: { uses: PictureUse[]; onOpen: OpenUse }) {
  return (
    <ul className="space-y-1">
      {uses.map((u) => (
        <li key={`${u.kind} ${u.id}`}>
          {u.kind === "map" ? "The map " : "The note "}
          {u.kind === "map" || u.path ? (
            <button type="button" className="underline" onClick={() => onOpen(u)}>
              {u.name}
            </button>
          ) : (
            `${u.name} (it is gone; its settings are still in world.yaml)`
          )}
          {u.inSecret && ", in a secret"}
        </li>
      ))}
    </ul>
  );
}

/** The limits of the publish check. `mapOnly`: no note shows it, so only the limits for maps count. */
function Size({ bytes, mapOnly }: { bytes: number; mapOnly: boolean }) {
  if (bytes <= (mapOnly ? MAP_SIZE_WARN_BYTES : SIZE_WARN_BYTES)) {
    return <Hint>{formatBytes(bytes)}</Hint>;
  }
  const most = mapOnly ? MAP_SIZE_ERROR_BYTES : SIZE_ERROR_BYTES;
  const tooLarge = bytes > most;
  const limit = `${mapOnly ? "A map" : "In a note it"} can be ${most / 1024 / 1024} MB at most.`;
  return (
    <p className="text-xs leading-relaxed text-primary">
      {formatBytes(bytes)}, {tooLarge ? `too large. ${limit}` : "large."}{" "}
      {mapOnly && !tooLarge
        ? "Maps are kept at full quality, so this is normal for a big one."
        : "It loads slowly on a phone. Save a smaller copy and use that."}
    </p>
  );
}

export function PicturesPanel({
  world,
  notes,
  version,
  run,
  onDelete,
  onOpen,
  onClose,
}: {
  world: WorldFileV2;
  notes: readonly EditorNote[];
  /** Changes when a picture was deleted or brought back. */
  version: number;
  run: (label: string, c: Command) => boolean;
  /** Resolves to why it couldn't, or null. */
  onDelete: (path: string) => Promise<string | null>;
  onOpen: OpenUse;
  onClose: () => void;
}) {
  const { id, name } = world.world;
  const { files, problem } = useWorldFiles(id, version);
  const [query, setQuery] = useState("");
  const [bareOnly, setBareOnly] = useState(false);
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [limit, setLimit] = useState(SHOWN);
  const [asking, setAsking] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const usesOf = useMemo(() => pictureUses(world, notes), [world, notes]);
  const credits = world.assetCredits ?? {};
  const credited = Object.values(credits);
  const all = useMemo(
    () =>
      [
        ...new Set([
          ...(files?.images ?? []),
          ...world.maps.flatMap((m) => m.layers.map((l) => l.src)),
          // The credit of a deleted picture stays, so undo brings it back whole. It isn't a picture.
          ...Object.keys(world.assetCredits ?? {}).filter(
            (src) => isWeb(src) || !files || usesOf(src).length > 0,
          ),
        ]),
      ].sort(),
    [files, world, usesOf],
  );
  const q = query.trim().toLowerCase();
  const found = all.filter(
    (src) =>
      (nameOf(src).toLowerCase().includes(q) ||
        usesOf(src).some((u) => u.name.toLowerCase().includes(q))) &&
      !(bareOnly && credits[src]?.credit) &&
      !(unusedOnly && (isWeb(src) || usesOf(src).length > 0)),
  );

  const openUse: OpenUse = (use) => {
    setAsking(null);
    onOpen(use);
  };
  const askedUses = asking ? usesOf(asking) : [];
  const remove = async (src: string) => {
    setAsking(null);
    setDeleting(true);
    const why = await onDelete(layerPath(id, src));
    setDeleting(false);
    if (why) refuse(`${nameOf(src)} wasn't deleted. ${why}`);
    else say(`Deleted ${nameOf(src)}. Undo brings it back.`);
  };

  return (
    <Panel title={`Pictures: ${name}`} onClose={onClose}>
      {problem && <Problem>{problem}</Problem>}
      <Group title="All credits at once">
        {world.credits?.badges === false && (
          <div className="space-y-2 rounded border border-primary/50 bg-primary/10 p-2 text-xs">
            <p>
              This world shows no credit on any picture, whatever you choose below. Its settings
              turn that off.
            </p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => run("Change the credits", setCredits(id, { badges: true }))}
            >
              Turn it on
            </Button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={credited.every((c) => c.enabled)}
            onClick={() => run("Show all credits", showAllCredits(id, true))}
          >
            Show all credits
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!credited.some((c) => c.enabled)}
            onClick={() => run("Hide all credits", showAllCredits(id, false))}
          >
            Hide all credits
          </Button>
        </div>
        <Hint>Only the credits of pictures your players get are published.</Hint>
      </Group>
      <div className="space-y-2">
        <Input
          className="h-9"
          aria-label="Find a picture"
          placeholder="Find a picture, note or map"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <CheckField label="Only those with no credit" checked={bareOnly} onChange={setBareOnly} />
        <CheckField label="Only those not used" checked={unusedOnly} onChange={setUnusedOnly} />
      </div>
      <ul className="space-y-4" aria-label="Pictures">
        {found.slice(0, limit).map((src) => {
          const uses = usesOf(src);
          const bytes = files?.sizes[src];
          const missing = !!files && !isWeb(src) && !files.images.includes(src);
          return (
            <li key={src} className="space-y-2 border-t pt-4 first:border-t-0 first:pt-0">
              <div className="flex gap-3">
                {missing ? (
                  <div className="h-16 w-16 shrink-0 rounded border border-dashed" />
                ) : (
                  <img
                    src={isWeb(src) ? src : smallImageUrl(layerPath(id, src))}
                    alt=""
                    loading="lazy"
                    className="h-16 w-16 shrink-0 rounded border object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-1 text-xs">
                  <p className="break-words text-sm">{nameOf(src)}</p>
                  {bytes !== undefined && (
                    <Size
                      bytes={bytes}
                      mapOnly={uses.length > 0 && uses.every((u) => u.kind === "map")}
                    />
                  )}
                  {uses.length > 0 ? (
                    <Uses uses={uses} onOpen={openUse} />
                  ) : (
                    !isWeb(src) && <Hint>Not used.</Hint>
                  )}
                </div>
                {!missing && !isWeb(src) && (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0"
                    aria-label={`Delete ${nameOf(src)}`}
                    title={`Delete ${nameOf(src)}`}
                    disabled={deleting}
                    onClick={() => setAsking(src)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              {missing && <Problem>This picture isn&apos;t in the folder any more.</Problem>}
              <TextField
                label={`Credit for ${nameOf(src)}`}
                placeholder="Art by"
                value={credits[src]?.credit ?? ""}
                onCommit={(credit) => run("Credit a picture", setAssetCredit(id, src, { credit }))}
              />
              {credits[src] && (
                <CheckField
                  label="Show it to players"
                  checked={credits[src].enabled}
                  onChange={(enabled) =>
                    run("Credit a picture", setAssetCredit(id, src, { enabled }))
                  }
                />
              )}
            </li>
          );
        })}
      </ul>
      {files && found.length === 0 && (
        <Hint>{all.length === 0 ? "This world has no pictures yet." : "No picture matches."}</Hint>
      )}
      {found.length > limit && (
        <Button
          size="sm"
          variant="outline"
          className="w-full"
          onClick={() => setLimit(limit + SHOWN)}
        >
          Show more ({found.length - limit})
        </Button>
      )}
      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {askedUses.length > 0 ? "Take it out of these first" : "Delete this picture?"}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {askedUses.length > 0 ? (
                  <>
                    <p>
                      {nameOf(asking ?? "")} is still used.
                      {askedUses.some((u) => !u.inSecret) && " Without it, publishing would stop."}
                    </p>
                    <Uses uses={askedUses} onOpen={openUse} />
                  </>
                ) : (
                  <p>
                    No note or map uses {nameOf(asking ?? "")}. It goes to the editor&apos;s trash
                    for 30 days. You can undo this.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{askedUses.length > 0 ? "Close" : "Keep it"}</AlertDialogCancel>
            {askedUses.length === 0 && (
              <AlertDialogAction onClick={() => asking && void remove(asking)}>
                Delete picture
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
