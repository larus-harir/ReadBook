import { defineConfig } from "vite";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const brand = JSON.parse(readFileSync("brand.json"));
const manifest = JSON.stringify({
  ...JSON.parse(readFileSync("manifest.template.json")),
  name: brand.name,
  short_name: brand.name,
  theme_color: brand.theme,
  background_color: brand.background,
});
const assets = {
  "ocr-worker.js": "tesseract.js/dist/worker.min.js",
  "core.wasm.js": "tesseract.js-core/tesseract-core-lstm.wasm.js",
  "kor.traineddata.gz":
    "@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz",
};
const data = (name) => readFileSync("node_modules/" + assets[name]);
export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "local-ocr",
      transformIndexHtml(html) {
        return html
          .replace("APP_NAME", () =>
            brand.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;"),
          )
          .replace("THEME_COLOR", brand.theme);
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const name = req.url.slice(1);
          if (name === "manifest.webmanifest") {
            res.setHeader("Content-Type", "application/manifest+json");
            res.end(manifest);
            return;
          }
          if (!Object.hasOwn(assets, name)) return next();
          res.setHeader(
            "Content-Type",
            name.endsWith(".js")
              ? "application/javascript"
              : "application/octet-stream",
          );
          res.end(data(name));
        });
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "manifest.webmanifest",
          source: manifest,
        });
        const licenses = [
          "react/LICENSE",
          "react-dom/LICENSE",
          "scheduler/LICENSE",
          "lucide-react/LICENSE",
          "idb/LICENSE",
          "zod/LICENSE",
          "tesseract.js/LICENSE.md",
          "tesseract.js/dist/worker.min.js.LICENSE.txt",
          "tesseract.js-core/LICENSE",
        ];
        this.emitFile({
          type: "asset",
          fileName: "licenses.txt",
          source: licenses
            .map((f) => f + "\n" + readFileSync("node_modules/" + f, "utf8"))
            .join("\n\n"),
        });
        for (const fileName in assets)
          this.emitFile({ type: "asset", fileName, source: data(fileName) });
      },
      writeBundle() {
        const files = readdirSync("dist", { recursive: true }).filter(
          (f) => f !== "assets" && f !== "sw.js",
        );
        const hash = createHash("sha256").update(readFileSync("sw.js"));
        for (const file of files) hash.update(readFileSync("dist/" + file));
        writeFileSync(
          "dist/sw.js",
          'const version="' +
            hash.digest("hex") +
            '",files=' +
            JSON.stringify(files) +
            ";\n" +
            readFileSync("sw.js", "utf8"),
        );
      },
    },
  ],
});
