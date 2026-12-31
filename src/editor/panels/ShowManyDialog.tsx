/**
 * Before several pins are shown to players at once (R-93): what they will get,
 * for which campaign, and what stays hidden. Nothing changes until the button.
 */
import { useEffect, useMemo, useState } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { PinV2 } from "@/atlas/content/schemaV2";
import { planShow, type Along, type Atlas, type Shown, type ShowPlan } from "../model/showMany";
import { useFocusBack } from "../shell/focusBack";
import { Group, Hint, Problem } from "./fields";
import { campaignName, typeName } from "./noteUi";

export const WHAT: Record<Along["what"], string> = {
  area: "Area",
  map: "Map",
  route: "Route",
  sound: "Sound",
  pin: "Pin",
  note: "Note",
};

/** A note's secrets, by what players can read of each. */
export function lockedWords(secrets: readonly string[]): string[] {
  if (secrets.length === 0) return [];
  const teasers = secrets.filter(Boolean);
  const locks = secrets.length === 1 ? "A secret" : `${secrets.length} secrets`;
  return [
    `${locks} in it ${secrets.length === 1 ? "stays" : "stay"} locked${
      teasers.length > 0 ? `, but they can read: ${teasers.map((t) => `"${t}"`).join(", ")}` : ""
    }.`,
  ];
}

/** What players get of one ticked pin, beside its name. */
function gets({ name, note, noteIsNew, rumor, dmParts, secrets }: Shown): string[] {
  const called = name === note.title ? "" : ` "${note.title}"`;
  return [
    noteIsNew ? `The pin and its whole note${called}.` : `The pin. They have its note${called}.`,
    ...(rumor ? ["Told as a rumour."] : []),
    ...(noteIsNew && dmParts ? ["The DM only parts of the text stay hidden."] : []),
    ...(noteIsNew ? lockedWords(secrets) : []),
  ];
}

export function ShowManyDialog({
  atlas,
  campaign,
  mapId,
  pins,
  load,
  alsoTable = "",
  onShow,
  onGo,
  onClose,
}: {
  atlas: Atlas;
  campaign: string;
  mapId: string;
  pins: readonly PinV2[];
  /** Read a note's text. */
  load: (path: string) => Promise<string | null>;
  /** What to say when they have a table window. */
  alsoTable?: string;
  /** Do it: one step. */
  onShow: (plan: ShowPlan) => void;
  /** Open a map, to show that one first. */
  onGo: (mapId: string) => void;
  onClose: () => void;
}) {
  const { set, notes, texts } = atlas;
  const back = useFocusBack();
  const [read, setRead] = useState(false);
  const [letAlong, setLetAlong] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let left = false;
    const wanted = new Set(pins.map((p) => p.note));
    void Promise.all(notes.filter((n) => wanted.has(n.id)).map((n) => load(n.path))).then(
      () => !left && setRead(true),
    );
    return () => {
      left = true;
    };
    // Once: the texts it reads change `notes`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, pins]);
  const plan = useMemo(
    () => (read ? planShow({ set, notes, texts }, campaign, mapId, pins, letAlong) : undefined),
    [read, set, notes, texts, campaign, mapId, pins, letAlong],
  );
  const to = campaignName(set, campaign);
  const others = set.atlas.campaigns.filter((c) => c !== campaign);
  const count = plan?.shows.length ?? 0;
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent
        onCloseAutoFocus={back}
        className="flex max-h-[90vh] max-w-xl flex-col gap-4"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {plan && count === 0 ? `Nothing to show to ${to}` : `Show to ${to}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {count > 0 &&
              `The players of ${to} get this the next time you publish. You can undo it until then.${alsoTable}${
                others.length > 0
                  ? ` Nothing changes for ${others.map((c) => campaignName(set, c)).join(" and ")}.`
                  : ""
              }`}
            {plan === undefined && "Working out what they will see."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {plan === null && (
          <Problem>
            This would show more than you picked, so nothing is changed. Set it yourself, one at a
            time, under Who sees the pin and Who sees the note.
          </Problem>
        )}
        {plan && (
          // Reachable with the keyboard, to read a long list.
          <div
            tabIndex={0}
            role="group"
            aria-label="What changes"
            className="editor-scroll min-h-0 flex-1 space-y-4 overflow-y-auto rounded text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {count > 0 && (
              <Group title={`Players will see (${count})`}>
                <ul className="space-y-2">
                  {plan.shows.map((x, i) => (
                    <li key={i}>
                      <span className="font-medium">{x.name}</span>{" "}
                      <span className="text-xs text-muted-foreground">{typeName(x.note.type)}</span>
                      <p className="text-xs text-muted-foreground">{gets(x).join(" ")}</p>
                    </li>
                  ))}
                </ul>
              </Group>
            )}
            {plan.along.length > 0 && (
              <Group title={`Kept hidden, unless you tick it (${plan.along.length})`}>
                <Hint>
                  You set these to be seen earlier, so they would come out too. Without a tick they
                  become DM only for {to}.
                </Hint>
                <ul className="space-y-1">
                  {plan.along.map((x) => (
                    <li key={x.key}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-primary"
                          checked={x.comes}
                          onChange={(e) => {
                            const next = new Set(letAlong);
                            if (e.target.checked) next.add(x.key);
                            else next.delete(x.key);
                            setLetAlong(next);
                          }}
                        />
                        <span>
                          Show {x.name || "one without a name"} too{" "}
                          <span className="text-xs text-muted-foreground">
                            {WHAT[x.what]}
                            {x.on && ` on ${x.on}`}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </Group>
            )}
            {plan.stays.length > 0 && (
              <Group title={`Left as it is (${plan.stays.length})`}>
                <ul className="space-y-2">
                  {plan.stays.map((x, i) => (
                    <li key={i}>
                      <span className="font-medium">{x.name}</span>
                      <p className="text-xs text-primary">{x.why}</p>
                      {x.first && (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="mt-1"
                          onClick={() => onGo(x.first!.id)}
                        >
                          Go to {x.first.name}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </Group>
            )}
            {plan.clashes.length > 0 && (
              <Problem>
                Something hidden from {to} is also called{" "}
                {plan.clashes.map((n) => `"${n}"`).join(" and ")}. Publishing stops until you rename
                one of the two.
              </Problem>
            )}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{count > 0 ? "Keep them hidden" : "Close"}</AlertDialogCancel>
          {plan && count > 0 && (
            <Button
              onClick={() => {
                onShow(plan);
                onClose();
              }}
            >
              Show {count + plan.along.filter((x) => x.comes).length} to {to}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
