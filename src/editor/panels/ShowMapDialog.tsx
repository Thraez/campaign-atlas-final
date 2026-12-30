/** Before the map a pin opens is shown to one campaign too (R-125): all its players will get. */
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
import type { MapPlan } from "../model/showMap";
import { useFocusBack } from "../shell/focusBack";
import { Group, Hint, Problem } from "./fields";
import { WHAT } from "./ShowManyDialog";

export function ShowMapDialog({
  plan,
  to,
  onShow,
  onClose,
}: {
  plan: MapPlan;
  /** The campaign's name. */
  to: string;
  /** Do it: one step. */
  onShow: (plan: MapPlan) => void;
  onClose: () => void;
}) {
  const back = useFocusBack();
  const { map, fogged, along, clashes } = plan;
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent
        onCloseAutoFocus={back}
        className="flex max-h-[90vh] max-w-xl flex-col gap-4"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            Show {map.name} to {to}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            The players of {to} get this the next time you publish. You can undo it until then.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div
          tabIndex={0}
          role="group"
          aria-label="What players will see"
          className="editor-scroll min-h-0 flex-1 space-y-4 overflow-y-auto rounded text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <p>
            The map and its pictures,{" "}
            {fogged ? "with the fog you painted for them." : "whole and without fog."}
          </p>
          {along.length > 0 ? (
            <Group title={`These come out with it (${along.length})`}>
              <Hint>You set these to be seen earlier. To keep one hidden, change it first.</Hint>
              <ul className="space-y-1">
                {along.map((x) => (
                  <li key={x.key}>
                    {x.name || "One without a name"}{" "}
                    <span className="text-xs text-muted-foreground">
                      {x.what === "world" ? "World: its name and calendar" : WHAT[x.what]}
                      {x.on && ` on ${x.on}`}
                    </span>
                  </li>
                ))}
              </ul>
            </Group>
          ) : (
            <p>Nothing else comes out with it.</p>
          )}
          {clashes.length > 0 && (
            <Problem>
              Something hidden from {to} is also called {clashes.map((n) => `"${n}"`).join(" and ")}
              . Publishing stops until you rename one of the two.
            </Problem>
          )}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it hidden</AlertDialogCancel>
          <Button
            onClick={() => {
              onShow(plan);
              onClose();
            }}
          >
            Show it to {to}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
