import { matchPath, useLocation } from "react-router";
import { Toaster } from "@/components/ui/sonner";

/**
 * The messages on every page. In the editor each stands in full: a pile hides all but the newest,
 * and shows three at most, so a warning of what players now see could go unread (R-130).
 */
export function Messages() {
  const { pathname } = useLocation();
  // The gate comes first: a player build must not hold the editor's address.
  const editing = __INCLUDE_EDITOR__ && matchPath("/atlas/edit", pathname);
  return <Toaster {...(editing && { expand: true, visibleToasts: Infinity })} />;
}
