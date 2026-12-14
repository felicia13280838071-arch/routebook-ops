import { build, transform } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const images = ["sayram", "nalati", "jilin"];
const data = await Promise.all(images.map(async name => {
  const path = "/scenery/" + name + ".jpg";
  return [path, "data:image/jpeg;base64," + (await readFile("public" + path)).toString("base64")];
}));
const js = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["app/field/demo.tsx"], bundle: true, format: "iife", jsx: "automatic",
  target: "es2020", minify: true, legalComments: "inline", write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});
const css = await transform(await readFile("app/field/field.css", "utf8"), {loader: "css", minify: true});
let script = js.outputFiles[0].text;
for (const [path, value] of data) script = script.replaceAll(path, value);
const notices = await Promise.all(["react","react-dom","scheduler"].map(async pkg =>
  pkg + "\n" + await readFile("node_modules/" + pkg + "/LICENSE","utf8")));
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Routebook Ops · 现场调度演练</title>
<meta name="description" content="大雪封路，怎么只调整受影响的车组？用三种场景体验分工、现场变更、报价比较和交接。">
<style>body{margin:0;background:#f4f6f2}${css.code}</style></head>
<body><div id="root"></div><noscript>请启用 JavaScript 体验本地演练。</noscript>
<!-- ${notices.join("\n")} -->
<script>${script.replace(/<\/script/gi,"<\\/script")}</script></body></html>`;
await writeFile("public/demo.html", html);
if (process.argv.includes("--release")) {
  await mkdir("../docs",{recursive:true});
  await writeFile("../docs/index.html",html);
}
console.log("Routebook Ops demo · " + Math.round(Buffer.byteLength(html) / 1024) + " KiB");
