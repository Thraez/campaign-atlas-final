/**
 * The heading font (Cinzel, `--font-display`). Asked for from here and not by
 * a stylesheet link in index.html: that link held back the first paint until
 * another site had answered, and on a train it never did. Headings show in
 * Georgia until the font is in (`display=swap`).
 *
 * PLAYER-SAFE.
 */
export const DISPLAY_FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Cinzel:wght@500;600;700&display=swap";

export function loadDisplayFont(): void {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = DISPLAY_FONT_CSS;
  document.head.appendChild(link);
}
