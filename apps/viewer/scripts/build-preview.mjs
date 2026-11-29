// Builds the viewer in demo mode (no API) and inlines JS and CSS into one HTML file that opens by
// double-click (file://). Output: <repo>/preview/world-preview.html (gitignored).
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "dist-preview");
execSync("npx vite build --config vite.preview.config.ts", { cwd: root, stdio: "inherit" });

let html = readFileSync(join(out, "index.html"), "utf8");
const assets = join(out, "assets");
const file = (ext) => readdirSync(assets).filter((f) => f.endsWith(ext));
// eslint-disable-next-line no-useless-escape
const safe = (s) => s.replace(/<\/script/gi, "<\/script");

for (const css of file(".css")) {
  const body = readFileSync(join(assets, css), "utf8");
  html = html.replace(new RegExp(`<link[^>]*${css}[^>]*>`), () => `<style>${body}</style>`);
}
let js = "";
for (const f of file(".js")) {
  js += readFileSync(join(assets, f), "utf8") + "\n";
  html = html.replace(new RegExp(`<script[^>]*${f}[^>]*></script>`), "");
}
html = html.replace(/<link[^>]*favicon[^>]*>/, "");
html = html.replace("</body>", () => `<script type="module">${safe(js)}</script></body>`);

const dir = resolve(root, "..", "..", "preview");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "world-preview.html"), html);
console.log(`wrote ${join(dir, "world-preview.html")} (${(html.length / 1024).toFixed(0)} KB)`);
