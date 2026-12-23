import { copyToClipboard } from "@/lib/clipboard";

export type ShareResult = "shared" | "copied" | "dismissed" | "failed";

/**
 * Hand a link to someone: the phone's own share sheet on a touch device, else
 * the clipboard. "dismissed" means the reader closed the sheet: say nothing.
 */
export async function shareLink({
  title,
  url,
}: {
  title: string;
  url: string;
}): Promise<ShareResult> {
  const touch = !!window.matchMedia?.("(pointer: coarse)").matches;
  if (touch && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "dismissed";
      // Refused or unsupported here: the clipboard still works.
    }
  }
  return (await copyToClipboard(url)) ? "copied" : "failed";
}
