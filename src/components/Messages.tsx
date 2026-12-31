import { useMatch } from "react-router";
import { Toaster } from "@/components/ui/sonner";

/**
 * The messages on every page. In the editor each stands in full: a pile hides all but the newest,
 * and shows three at most, so a warning of what players now see could go unread (R-130).
 */
export function Messages() {
  const editing = useMatch("/atlas/edit") !== null;
  return (
    <Toaster {...(__INCLUDE_EDITOR__ && editing && { expand: true, visibleToasts: Infinity })} />
  );
}
