import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Builds ui/dist/{extension.js,extension.css,assets/} against Chauffeur's extension UI SDK, read
// from a Core source folder: $CHAUFFEUR_CORE_DIR, else the frozen SDK extracted to .sdk/core
// (`python3 scripts/sdk.py --extract .sdk/core`, which scripts/check-ui.sh also runs).
const core = resolve(process.env.CHAUFFEUR_CORE_DIR ?? join(import.meta.dirname, "../.sdk/core"));
const sdk: { chauffeurExtension(options: { core: string }): Plugin } = await import(
  pathToFileURL(join(core, "app/sdk/vite.ts")).href
);

export default defineConfig({
  plugins: [sdk.chauffeurExtension({ core }), react(), tailwindcss()],
});
