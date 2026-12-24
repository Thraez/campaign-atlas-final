/**
 * The campaign chosen at the top, kept on this computer (R-93). Only its id: one
 * that isn't in the open atlas is no choice, and shows everything.
 */
const KEY = "atlas-editor-campaign";

export function rememberedCampaign(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    // The browser may keep nothing.
    return "";
  }
}

export function rememberCampaign(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // It holds until the page is closed.
  }
}
