import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { crx } from "@crxjs/vite-plugin";
import manifest from "./manifest.json" with { type: "json" };

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: mode !== "production",
    // Pages the manifest doesn't name: crxjs only builds the ones it does.
    rollupOptions: { input: { sidepanel: "src/sidepanel/sidepanel.html" } },
  },
}));
