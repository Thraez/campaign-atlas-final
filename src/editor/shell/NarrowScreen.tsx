/**
 * The editor needs room for a map between its two sides (R-99). On a narrow
 * window it says so, over the editor: what is being done there is kept.
 */
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { useFocusBack } from "./focusBack";

export function NarrowScreen({ onGoOn }: { onGoOn: () => void }) {
  const back = useFocusBack();
  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          onCloseAutoFocus={back}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-background p-6 text-center text-foreground [color-scheme:dark] focus:outline-none"
        >
          <DialogPrimitive.Title className="font-display text-xl">
            The editor needs a wider screen
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="max-w-prose text-sm text-muted-foreground">
            There is no room here for the map beside the tools. Make this window wider, zoom the
            page out, or open the editor on a bigger screen. What you were doing stays as it is.
          </DialogPrimitive.Description>
          <Button variant="secondary" onClick={onGoOn}>
            Go on anyway
          </Button>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
