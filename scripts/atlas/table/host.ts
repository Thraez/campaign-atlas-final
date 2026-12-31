/**
 * The table window's own page (R-123, part 5), on a fixed port so that it finds its way back after a
 * restart. The page holds a cover and the player page of one version; the stream tells it which, and
 * where to look. Nothing here names a campaign or a place.
 */
import type http from "node:http";
import type { TableState } from "../../../src/atlas/table/messages";
import { BIND_HOST, guarded, listen } from "../serveCampaigns";

/** Below the local site picker's ports (4300 and up). */
export const TABLE_PORT = 4290;
const BEAT_MS = 15_000;

/** The page's script. The whole state comes each time, so it needs no memory of what was. */
function page(port: number) {
  const READY_MS = 15_000;
  const FADE_MS = 300;
  type Frame = {
    key: string;
    n: number;
    el: HTMLIFrameElement;
    origin: string;
    hears: boolean;
    view: TableState["view"];
  };
  const cover = document.getElementById("cover")!;
  const hint = document.getElementById("hint")!;
  const making = document.getElementById("making")!;
  let state: TableState | null = null;
  let now: Frame | null = null;
  let next: Frame | null = null;
  let slow = "";
  let gaveUp = "";
  /** Who this is to the server, new for each stream; and what it was told on it that is drawn. */
  let who = "";
  let toldOf = "";
  /** Nothing was heard on this stream yet. */
  let fresh = true;
  let timer = 0;

  const drop = (f: Frame | null) => f?.el.remove();
  const tell = (f: Frame) => {
    if (f.hears) f.el.contentWindow?.postMessage({ n: f.n, view: f.view }, f.origin);
  };
  const said = (n: number, drawn: boolean) =>
    void fetch(`/said?w=${who}&n=${n}&drawn=${drawn ? 1 : 0}`, { cache: "no-store" }).catch(
      () => {},
    );
  const setCover = () => {
    const dark = !state || state.covered || !now;
    cover.className = dark ? "" : "off";
    if (!dark) hint.hidden = true;
    making.hidden = !state?.making;
  };
  const drew = (f: Frame) => {
    if (toldOf !== f.key) said(f.n, true);
    toldOf = f.key;
  };
  const load = (key: string, site: { n: number; url: string }) => {
    const el = document.createElement("iframe");
    el.setAttribute("sandbox", "allow-scripts allow-same-origin");
    el.tabIndex = -1;
    const view = state?.view ?? null;
    next = { key, n: site.n, el, origin: new URL(site.url).origin, hears: false, view };
    el.src = `${site.url}?host=${port}`;
    document.body.insertBefore(el, cover);
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      drop(next);
      next = null;
      said(site.n, false);
      // Once more: the computer may only have been busy.
      if (slow === key) gaveUp = key;
      else {
        slow = key;
        load(key, site);
      }
    }, READY_MS);
  };
  const swap = (f: Frame) => {
    clearTimeout(timer);
    const old = now;
    now = f;
    next = null;
    f.el.className = "on";
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => drop(old), still ? 0 : FADE_MS);
    setCover();
    drew(f);
  };
  const take = (s: TableState) => {
    state = s;
    const first = fresh;
    fresh = false;
    if (!s.site) {
      now?.el.remove();
      drop(next);
      now = next = null;
      clearTimeout(timer);
      // It may be the same version that comes back, and it can be read again then.
      slow = gaveUp = toldOf = "";
      return setCover();
    }
    const key = `${s.run}:${s.site.n}`;
    // Another version than the one on screen came while nobody could tell: that one may have gone for a hide.
    if (first && now && now.key !== key) {
      now.el.remove();
      now = null;
    }
    // A new connection may load again what this window gave up on.
    if (first) slow = gaveUp = "";
    setCover();
    if (now?.key === key) {
      drop(next);
      next = null;
      clearTimeout(timer);
      now.view = s.view;
      tell(now);
      return drew(now);
    }
    // The one on screen until then closes its card, and opens none: its text may be older.
    if (now?.view?.place && now.view.place !== s.view?.place) {
      now.view = { ...now.view, place: null };
      tell(now);
    }
    if (next?.key === key) {
      next.view = s.view;
      tell(next);
    } else if (gaveUp !== key) {
      drop(next);
      load(key, s.site);
    }
  };
  addEventListener("message", (e) => {
    const f = [now, next].find(
      (x) => x && x.el.contentWindow === e.source && x.origin === e.origin,
    );
    const ready = (e.data as { ready?: unknown } | null)?.ready;
    if (!f || typeof ready !== "number") return;
    if (ready === 0) {
      f.hears = true;
      tell(f);
    } else if (f === next && ready === f.n) swap(f);
  });
  addEventListener("click", () => {
    hint.hidden = true;
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  });
  addEventListener("contextmenu", (e) => e.preventDefault());

  // While the server is gone the last picture stays: it was allowed.
  const connect = () => {
    who = crypto.randomUUID();
    toldOf = "";
    fresh = true;
    // What is on screen is drawn: nothing of it has to be read again.
    const has = now ? `&has=${encodeURIComponent(now.key)}` : "";
    const stream = new EventSource(`/events?w=${who}${has}`);
    stream.onmessage = (e) => take(JSON.parse(e.data as string) as TableState);
    stream.onerror = () => {
      stream.close();
      setTimeout(connect, 1000);
    };
  };
  connect();
}

// tsx names inner functions with a helper of its own, which a page doesn't have.
const script = (port: number) => `const __name = (f) => f;(${page.toString()})(${port});`;

const html = (port: number) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="robots" content="noindex" />
    <title>Atlas</title>
    <style>
      html, body { height: 100%; margin: 0; overflow: hidden; background: #0b0e13; cursor: none; }
      iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; opacity: 0; pointer-events: none; transition: opacity 0.3s linear; }
      iframe.on { opacity: 1; }
      #cover { position: fixed; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #0b0e13; color: #6d7683; font: 1.4rem/1.4 system-ui, sans-serif; }
      #cover.off { opacity: 0; transition: opacity 0.3s linear; }
      @media (prefers-reduced-motion: reduce) { iframe, #cover.off { transition: none; } }
    </style>
  </head>
  <body>
    <div id="cover"><p id="making" hidden>The map is being made ready.</p><p id="hint">Click for full screen</p></div>
    <script>${script(port)}</script>
  </body>
</html>
`;

export interface TableHost {
  port: number;
  windows(): number;
  /** Whether one of them is told to be dark. */
  dark(): boolean;
  /** Tell every window how it is now. */
  send(): void;
  close(): void;
}

export interface HostEvents {
  /** For a window that said it drew version `drew`, and still has it. */
  state(drew: number | null): TableState;
  /** A window opened or closed. */
  onWindows(): void;
  /** A window drew version `n`, or gave up waiting for it. */
  onSaid(n: number, drawn: boolean): void;
}

const HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export async function openHost(on: HostEvents, port = TABLE_PORT): Promise<TableHost> {
  /** The windows: what each calls itself, the version it was last told of, the one on its screen, and whether it is dark. */
  type Window = { id: string | null; told: number | null; drew: number | null; dark: boolean };
  const open = new Map<http.ServerResponse, Window>();
  const tell = (w: Window, res: http.ServerResponse) => {
    const s = on.state(w.drew);
    w.dark = s.covered;
    w.told = s.site?.n ?? null;
    if (w.told === null) w.drew = null;
    res.write(`data: ${JSON.stringify(s)}\n\n`);
  };
  const server = await listen(
    guarded((req, res, at) => {
      const refuse = (status: number) => {
        res.writeHead(status, { ...HEADERS, "Content-Type": "text/plain; charset=utf-8" });
        res.end(`${status}\n`);
      };
      const url = new URL(req.url ?? "/", `http://${BIND_HOST}`);
      const site = req.headers["sec-fetch-site"];
      // The bare page may be opened by a link from anywhere, the editor on "localhost" too: it says nothing.
      const opened = url.pathname === "/" && req.headers["sec-fetch-dest"] === "document";
      if (site === "cross-site" && !opened) return refuse(403);
      if (url.pathname === "/") {
        // The player page answers to this one name only.
        if (!req.headers.host?.startsWith(BIND_HOST)) {
          res.writeHead(307, { ...HEADERS, Location: `http://${BIND_HOST}:${at}/` });
          return void res.end();
        }
        res.writeHead(200, {
          ...HEADERS,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; " +
            `connect-src 'self'; frame-src http://${BIND_HOST}:*; frame-ancestors 'none'; base-uri 'none'`,
        });
        return void res.end(req.method === "HEAD" ? undefined : html(at));
      }
      if (url.pathname === "/events" && req.method === "GET") {
        res.writeHead(200, { ...HEADERS, "Content-Type": "text/event-stream" });
        // One whose stream broke off still has its picture: of this run's versions only.
        const [run, n] = (url.searchParams.get("has") ?? "").split(":");
        const drew = run === on.state(null).run ? Number(n) : null;
        const w: Window = { id: url.searchParams.get("w"), told: null, drew, dark: true };
        open.set(res, w);
        tell(w, res);
        res.on("close", () => {
          open.delete(res);
          on.onWindows();
        });
        return on.onWindows();
      }
      if (url.pathname === "/said") {
        const n = Number(url.searchParams.get("n"));
        const drawn = url.searchParams.get("drawn") === "1";
        const id = url.searchParams.get("w");
        const w = [...open.values()].find((o) => o.id !== null && o.id === id);
        // Told something else since: that frame is gone.
        if (w && w.told === n) {
          if (drawn) w.drew = n;
          on.onSaid(n, drawn);
        }
        res.writeHead(204, HEADERS);
        return void res.end();
      }
      refuse(404);
    }),
    port,
  );
  server.unref();
  const beat = setInterval(() => open.forEach((_, res) => res.write(": \n\n")), BEAT_MS);
  beat.unref();
  return {
    port: (server.address() as { port: number }).port,
    windows: () => open.size,
    dark: () => [...open.values()].some((w) => w.dark),
    send: () => open.forEach(tell),
    close() {
      clearInterval(beat);
      server.close();
      open.forEach((_, res) => res.end());
      server.closeAllConnections();
    },
  };
}
