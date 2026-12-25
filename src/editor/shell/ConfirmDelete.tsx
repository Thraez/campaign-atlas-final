/** The question before something big is deleted. Draw it only while it is asked. */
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
import { useFocusBack } from "./focusBack";

export function ConfirmDelete({
  name,
  what,
  undo = "You can undo this.",
  submit,
  onDelete,
  onClose,
}: {
  name: string;
  /** What else goes, and what stays. */
  what: string;
  undo?: string;
  submit: string;
  onDelete: () => void;
  onClose: () => void;
}) {
  const back = useFocusBack();
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent onCloseAutoFocus={back}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {what} {undo}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={onDelete}>{submit}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
