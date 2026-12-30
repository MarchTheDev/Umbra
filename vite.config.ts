import { readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const version = readFileSync(new URL("./VERSION", import.meta.url), "utf8").trim();

// PDF.js asks for its fonts, letter tables, colour profiles and decoders by file name.
const pdfBase = new URL("./node_modules/pdfjs-dist/", import.meta.url);
const pdfFolders = ["cmaps", "standard_fonts", "wasm", "iccs"];
const pdfResources: Plugin = {
  name: "pdf-resources",
  configureServer(server) {
    server.middlewares.use("/pdfjs", (request, response, next) => {
      const [folder, file, ...rest] = (request.url ?? "").split("?")[0].split("/").filter(Boolean);
      if (!pdfFolders.includes(folder) || !/^[\w-]+(\.[\w-]+)+$/.test(file ?? "") || rest.length) return next();
      response.setHeader("Content-Type", file.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
      response.end(readFileSync(new URL(`${folder}/${file}`, pdfBase)));
    });
  },
  generateBundle() {
    for (const folder of pdfFolders) {
      for (const file of readdirSync(new URL(folder, pdfBase))) {
        this.emitFile({ type: "asset", fileName: `pdfjs/${folder}/${file}`, source: readFileSync(new URL(`${folder}/${file}`, pdfBase)) });
      }
    }
  },
};

export default defineConfig({
  plugins: [react(), pdfResources],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 1420, strictPort: true },
});
