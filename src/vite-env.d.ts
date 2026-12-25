/// <reference types="vite/client" />

// Build-time flag injected by vite.config.ts `define`. True in dev / editor
// builds, false in player production builds — used to dead-code the editor
// route and its import of src/editor/ in src/App.tsx.
declare const __INCLUDE_EDITOR__: boolean;

// True only in a v2 campaign's player site (a campaign public dir is staged for
// the build): the site's home is then the ocean. False in v1 and editor builds.
declare const __CAMPAIGN_SITE__: boolean;

// package.json's version, at the foot of the player's menu. What changed: CHANGELOG.md.
declare const __APP_VERSION__: string;
