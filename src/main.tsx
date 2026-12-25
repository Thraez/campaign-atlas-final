import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { registerServiceWorker, watchInstallPrompt } from "./pwa";
import { loadDisplayFont } from "./lib/displayFont";
import { requestAtlasEarly } from "./lib/earlyAtlas";
import { normalizeAtlasAssetUrl } from "./atlas/url";
import { watchTouchInput } from "./lib/touchInput";
import { installGlobalErrorHandlers } from "./lib/installGlobalErrorHandlers";
import { syncCalmModeToDocument } from "./hooks/use-reduce-motion";

installGlobalErrorHandlers();
syncCalmModeToDocument();
watchInstallPrompt();
watchTouchInput();
// Every page of a player site shows the atlas; the editor has its own loading.
if (!__INCLUDE_EDITOR__) requestAtlasEarly(normalizeAtlasAssetUrl("atlas/atlas.json"));

createRoot(document.getElementById("root")!).render(<App />);
loadDisplayFont();

// Production-only PWA registration — see src/pwa.ts for the iframe and dev
// guards.
// The DM's editor never reloads by itself.
registerServiceWorker(!__INCLUDE_EDITOR__);
