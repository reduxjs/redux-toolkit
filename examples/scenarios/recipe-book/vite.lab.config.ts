import { defineConfig } from "vite";

export default defineConfig({
  root: "lab",
  build: { outDir: "../dist-lab", emptyOutDir: true },
  server: { port: 4361, strictPort: true },
  preview: { port: 4362, strictPort: true },
});
