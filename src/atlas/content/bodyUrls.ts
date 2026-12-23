/** The links and pictures in a note body that aren't on the web. The build and the editor both refuse them. */
import { Marked } from "marked";
import { markdownToHtml } from "./markdownCore";

const URL_ATTR =
  /[\s/"'](src|srcset|href|poster|data|action|formaction|background|cite|longdesc|xlink:href|ping|content)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const NOT_LOCAL = /^(https?:|data:|blob:|mailto:|#)/i;

function decodeEntities(v: string): string {
  return v
    .replace(/&#x([0-9a-f]+);?/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(
      /&(colon|sol|period|amp|quot|apos|lt|gt);/gi,
      (_, n: string) =>
        ({ colon: ":", sol: "/", period: ".", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" })[
          n.toLowerCase()
        ] ?? "",
    );
}

/**
 * Every URL a note body yields that isn't external (`http(s):`, `data:`,
 * `blob:`, `mailto:` or a `#fragment`): each `src`, `srcset` candidate,
 * `href`, `poster` and the like of the body rendered as the site renders
 * it (so markdown links, images and reference-style ones are read as marked
 * resolves them), every `url(...)`, and every reference definition, used or
 * not. Wikilinks and `![[embeds]]` aren't URLs here: the build resolves them.
 */
export function localBodyUrls(body: string): string[] {
  const urls: string[] = [];
  const html = markdownToHtml(body);
  for (const m of html.matchAll(URL_ATTR)) {
    const value = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    const attr = m[1].toLowerCase();
    if (attr === "srcset") {
      for (const c of value.split(",")) urls.push(c.trim().split(/\s+/)[0] ?? "");
    } else if (attr === "content") {
      // <meta http-equiv=refresh content="0;url=...">: only the part after url=.
      const at = value.search(/url\s*=/i);
      if (at >= 0)
        urls.push(
          value
            .slice(at)
            .replace(/^url\s*=\s*['"]?/i, "")
            .replace(/['"]$/, ""),
        );
    } else urls.push(value);
  }
  for (const m of html.matchAll(/url\(\s*(?:&quot;|["'])?([^"')\s&]+)/gi)) urls.push(m[1]);
  for (const def of Object.values(new Marked().lexer(body).links ?? {})) urls.push(def.href);
  return [...new Set(urls.map((u) => u.trim()))].filter((u) => u !== "" && !NOT_LOCAL.test(u));
}
