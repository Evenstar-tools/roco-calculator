import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// A local resource namespace for Dimina. Never copied to the QDMP project.
const namespace = "local-emp-preview";
const sdk = fileURLToPath(new URL("./node_modules/", import.meta.url));
const html = `<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>洛克计算器 · 本地 EMP 预览</title>
<link rel="stylesheet" href="/sdk/index.css">
<style>body{margin:0}main{position:relative;width:min(100vw,460px);height:100dvh;margin:auto;overflow:clip}</style>
<main></main>
<script type="importmap">{"imports":{"mitt":"/mitt.mjs"}}</script>
<script type="module">
import {createContainer} from "/sdk/index.js";
try {
  const host = createContainer({mount:document.querySelector("main"), resourceBaseUrl: location.origin+"/", appTransitions: false });
  const app = await host.openApp({appId:"${namespace}",path:"pages/index/index"});
  await app.whenReady();
  document.body.dataset.ready="yes";
} catch (e) {console.error(e);document.body.dataset.ready="failed"}
</script>`;
const frame = `<!doctype html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/sdk/pageFrame.css"><script>window.process={env:{NODE_ENV:"production"}}</script>
<script type="module" src="/sdk/pageFrame.js"></script><body></body>`;
const mime = {".css":"text/css",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json"};
export function preview(directory, port=0) {
  const source = resolve(directory);
  if (!existsSync(resolve(source, "main/app-config.json")) || !existsSync(resolve(sdk, "@dimina/fe-container-sdk/dist/index.js"))) {
    throw new Error("请检查 EMP 目录和本地 Dimina 预览依赖");
  }
  const server = createServer((req,res) => {
    const url = new URL(req.url,"http://127.0.0.1").pathname;
    let file;
    if (/^\/sdk\/[a-zA-Z0-9._-]+\.(?:js|css)$/.test(url)) file=resolve(sdk,"@dimina/fe-container-sdk/dist",url.slice(5));
    if (url==="/mitt.mjs") file=resolve(sdk,"mitt/dist/mitt.mjs");
    const path=url.slice(namespace.length+2);
    if (url.startsWith("/"+namespace+"/") && /^(?:main|sub_[\w-]+)\/[\w-]+\.(js|css|json)$/.test(path)) file=resolve(source,path);
    const page=url==="/" ? html : url==="/pageFrame.html" ? frame : null;
    res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; frame-src 'self' blob:");
    if (!page && (!file || !existsSync(file))) return res.writeHead(404).end();
    res.writeHead(200,{"Content-Type":(page?"text/html":mime[extname(file)])+";charset=utf-8","Cache-Control":"no-store"});
    res.end(page ?? readFileSync(file));
  });
  return new Promise((ok,fail)=>server.on("error",fail).listen(port,"127.0.0.1",()=>ok(server)));
}
if (process.argv[1]===fileURLToPath(import.meta.url)){
  const server=await preview(process.argv[2],Number(process.argv[3]||0));
  console.log("http://127.0.0.1:"+server.address().port+"/");
}
