import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { readFileSync } from "node:fs";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { VitePWA } from "vite-plugin-pwa";
import {
  PRECACHE_GLOB_IGNORES,
  PRECACHE_GLOB_PATTERNS,
  precacheShippedOnlyPlugin,
} from "./scripts/pwaPrecache";
import { SIGN_IN_NAVIGATION, SIGN_IN_PRECACHE, storableStatuses } from "./scripts/pwaSignIn";
import { atlasSavePlugin } from "./scripts/vite-plugin-atlas-save";
import { campaignStoresPlugin } from "./scripts/vite-plugin-campaign-stores";
import { prunePlayerFilesPlugin } from "./scripts/vite-plugin-prune-player-files";
import { newEditorOwnsLive } from "./scripts/atlas/liveContent";
import { sitePublicDir } from "./scripts/atlas/campaignSitePublicDir";
import {
  brandIndexHtml,
  brandManifest,
  campaignSiteName,
} from "./scripts/atlas/campaignSiteBranding";
import {
  ATLAS_ASSETS_CACHE,
  ATLAS_DATA_CACHE,
  ATLAS_HTML_CACHE,
  EXTERNAL_IMAGES_CACHE,
  FONT_CSS_CACHE,
  FONT_FILES_CACHE,
} from "./src/pwaCacheNames";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Editor build gate. The /atlas/edit route and AtlasPlacementEditor are
  // included only in development, the explicit "editor" mode, or when the
  // INCLUDE_EDITOR env var is "true". Production player builds tree-shake
  // the editor entirely (see src/App.tsx).
  const includeEditor =
    mode === "development" || mode === "editor" || process.env.INCLUDE_EDITOR === "true";
  const publicDir = sitePublicDir(process.env, includeEditor);
  // A campaign site's own name (R-19): from its staged store, null for v1 and
  // the editor. It replaces the v1 world's name in index.html and the manifest.
  const siteName = campaignSiteName(process.env);

  return {
    // For GitHub Pages project sites, set ATLAS_BASE=/<repo>/ at build time.
    // Defaults to "/" for local dev and Lovable preview.
    base: process.env.ATLAS_BASE || "/",
    define: {
      __INCLUDE_EDITOR__: JSON.stringify(includeEditor),
      // /atlas/edit opens the new editor once content/ is schema v2 (R-67).
      __LIVE_CONTENT_V2__: JSON.stringify(newEditorOwnsLive(__dirname)),
      // A v2 campaign's player site opens on the ocean, not on a menu page (R-79).
      __CAMPAIGN_SITE__: JSON.stringify(siteName !== null),
      // Shown at the foot of the menu; what changed is in CHANGELOG.md.
      __APP_VERSION__: JSON.stringify(
        JSON.parse(readFileSync(path.join(__dirname, "package.json"), "utf8")).version,
      ),
    },
    // public/, or a campaign site's staged public dir (R-19, atlas:publish with a
    // v2 config): the app's static files and that campaign's store only. Refused
    // in an editor build. See scripts/atlas/campaignSitePublicDir.ts.
    publicDir,
    server: {
      // Loopback by default. The dev server mounts /__atlas/* — file reads and
      // writes, vault scans, character keys, and publish-to-main. Binding every
      // interface put all of that on the LAN, and its guard reads the `Host` and
      // `Origin` headers, which any non-browser client can simply set. The
      // socket-level check in scripts/vite-plugin-atlas-save.ts closes that hole;
      // this closes the port it was reachable on.
      //
      // Not for showing the atlas to players: with --host this server refuses
      // every other computer once content/ is schema v2 (R-67). Show them the
      // published site instead:
      //   npm run atlas:publish, then npm run preview -- --host
      host: "127.0.0.1",
      port: 8080,
      // Build output. On Windows a watched folder can't be renamed, so watching it
      // makes a v2 publish fail while the editor is open; a new site page in
      // dist-campaigns would reload the editor and drop its undo steps.
      watch: {
        ignored: [
          "**/.atlas-campaigns/**",
          "**/.atlas-cache/**",
          "**/dist-campaigns/**",
          "**/.local-atlas/player-preview/**",
        ],
      },
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      siteName && {
        name: "atlas-campaign-site-name",
        transformIndexHtml: {
          order: "pre" as const,
          handler: (html: string) => brandIndexHtml(html, siteName),
        },
      },
      // Dev-only middleware that writes allowlisted source files to disk.
      // Auto-disabled in build modes via apply: "serve".
      atlasSavePlugin(),
      // Dev-only, read-only server of the v2 campaign stores for the shared
      // canvas's harness (/__canvas, R-31). Editor dev server only; after
      // atlasSavePlugin so its /__atlas/ loopback gate runs first as well.
      includeEditor && campaignStoresPlugin(),
      // Production-only PWA. devOptions.enabled = false so the service
      // worker is NEVER active during `vite dev` or in the Lovable editor
      // preview — registration is also iframe/host-guarded in src/main.tsx.
      VitePWA({
        registerType: "prompt",
        injectRegister: null, // we register manually in src/main.tsx
        // A campaign site's manifest is behind a sign-in: ask for it with the cookie.
        useCredentials: siteName !== null,
        devOptions: { enabled: false },
        includeAssets: [
          "icons/icon-192.png",
          "icons/icon-512.png",
          "icons/apple-touch-icon.png",
          "robots.txt",
        ],
        manifest: {
          ...(siteName
            ? brandManifest(siteName)
            : {
                name: "AstrathDeeprealm Atlas",
                short_name: "Astrath Atlas",
                description: "Interactive fantasy world atlas for AstrathDeeprealm.",
              }),
          start_url: "./atlas",
          scope: "./",
          display: "standalone",
          theme_color: "#18313f",
          background_color: "#0f1a22",
          icons: [
            { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
            {
              src: "icons/icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          // Precache the built shell (HTML/JS/CSS) + small bundled assets.
          // atlas/ is left to the runtime caches below: the prunes delete
          // from it after this service worker is written. See the module.
          globPatterns: PRECACHE_GLOB_PATTERNS,
          globIgnores: PRECACHE_GLOB_IGNORES,
          // OAuth-style callbacks must always hit the network.
          navigateFallbackDenylist: [/^\/~oauth/, /^\/auth/],
          cleanupOutdatedCaches: true,
          ...(siteName ? SIGN_IN_PRECACHE : {}),
          // Allow caching the larger published atlas.json safely.
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          runtimeCaching: [
            // First match wins, so a campaign site never reaches the next rule.
            ...(siteName ? [SIGN_IN_NAVIGATION] : []),
            // HTML navigations: network-first so users see new builds.
            {
              urlPattern: ({ request }) => request.mode === "navigate",
              handler: "NetworkFirst",
              options: {
                cacheName: ATLAS_HTML_CACHE,
                networkTimeoutSeconds: 3,
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 7 },
              },
            },
            // Player atlas data: prefer fresh, fall back to cache when offline.
            {
              urlPattern: ({ url }) =>
                url.pathname.endsWith("/atlas/atlas.json") ||
                url.pathname.endsWith("/atlas/search-index.json") ||
                url.pathname.endsWith("/atlas/revealed.json"),
              handler: "NetworkFirst",
              options: {
                cacheName: ATLAS_DATA_CACHE,
                networkTimeoutSeconds: 4,
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: storableStatuses(siteName !== null, [0, 200]) },
              },
            },
            // Local atlas assets (maps/images/icons/audio committed to /public/atlas/assets).
            // rangeRequests + status 206 are required for audio streaming (browsers use
            // HTTP range requests for <audio> elements).
            {
              urlPattern: ({ url }) => url.pathname.includes("/atlas/assets/"),
              handler: "CacheFirst",
              options: {
                cacheName: ATLAS_ASSETS_CACHE,
                // Room for a whole saved atlas ("Save the whole atlas"): the oldest go first.
                expiration: { maxEntries: 2000, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: storableStatuses(siteName !== null, [0, 200, 206]) },
                rangeRequests: true,
              },
            },
            // Google Fonts stylesheet + files.
            {
              urlPattern: ({ url }) => url.origin === "https://fonts.googleapis.com",
              handler: "StaleWhileRevalidate",
              options: { cacheName: FONT_CSS_CACHE },
            },
            {
              urlPattern: ({ url }) => url.origin === "https://fonts.gstatic.com",
              handler: "CacheFirst",
              options: {
                cacheName: FONT_FILES_CACHE,
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            // External http(s) images (e.g. pinimg) are NOT promised offline,
            // but we cache opportunistically so repeat online visits are fast.
            {
              urlPattern: ({ url, request, sameOrigin }) =>
                request.destination === "image" && !sameOrigin,
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: EXTERNAL_IMAGES_CACHE,
                expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 14 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
      }),
      // Fail the build if sw.js precaches a file the build doesn't ship. Its
      // closeBundle is ordered "post", so it runs after the SW is written and
      // after the prunes below, wherever it sits in this list.
      precacheShippedOnlyPlugin(),

      // Player builds only: strip images no player note shows and any file
      // off the player allowlist (the DM's asset store lives in public/ too).
      // That includes the source-named audio beds, which exist only for the
      // DM picker; the player references content-hashed copies. See the plugin.
      !includeEditor && prunePlayerFilesPlugin(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    build: {
      rollupOptions: {
        output: {
          // Group stable third-party deps into their own chunks so repeat
          // visitors only re-download changed app/content chunks, not the
          // whole vendor graph, when unrelated app code changes.
          manualChunks(id) {
            if (!id.includes("node_modules")) return;
            if (/[\\/]node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) {
              return "vendor-react";
            }
            if (/[\\/]node_modules[\\/](leaflet|react-leaflet)[\\/]/.test(id)) {
              return "vendor-leaflet";
            }
            if (/[\\/]node_modules[\\/]@radix-ui[\\/]/.test(id)) {
              return "vendor-radix";
            }
          },
        },
      },
    },
  };
});
