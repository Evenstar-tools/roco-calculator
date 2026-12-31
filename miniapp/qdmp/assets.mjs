import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { unzipSync } from "fflate";

// Only include images already referenced by this snapshot. Use the same
// checked-in skill icon keyed by ID for the original BWIKI image URLs.
export async function bundleImages(root, src) {
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const { sourceRevision, seasonId } = read(path.join(root, "config/miniapp-release.json"));
  const data = read(path.join(src, "data/bundled-runtime.json"));
  if (!/^[a-f0-9]{40}$/.test(sourceRevision) || data.meta.seasonId !== seasonId)
    throw new Error("千岛图片与小程序数据的赛季不匹配");
  const zip = execFileSync("git", ["archive", "--format=zip", "-0", sourceRevision,
    "--", "public/assets/spirits", "public/assets/skills", "public/assets/season", "data/desktop-skill-icons"],
    {cwd: root, maxBuffer: 96 * 1024 * 1024, windowsHide:true});
  const files = unzipSync(zip);
  const urls = new Map();
  const assets = [];
  const tasks = [];
  const add = (url, file, size) => {
    if (!files[file]) throw new Error("缺少千岛图标 " + file);
    const key = url.split("?")[0];
    if (urls.has(key)) return;
    urls.set(key, tasks.length);
    tasks.push({file, size});
  };
  for (const spirit of data.spirits) {
    if (spirit.imageUrl) add(spirit.imageUrl, "public" + new URL(spirit.imageUrl).pathname, 88);
  }
  for (const skill of data.skills) {
    if (!skill.iconUrl) continue;
    const url = new URL(skill.iconUrl);
    add(skill.iconUrl, url.hostname === "patchwiki.biligame.com"
      ? "data/desktop-skill-icons/" + skill.id + ".png" : "public" + url.pathname, 56);
  }
  const backdrop = path.join(src, "components/SeasonBackdrop.jsx");
  const scene = readFileSync(backdrop, "utf8");
  for (const [url] of scene.matchAll(/\/assets\/season\/[A-Za-z0-9_-]+\.webp/g)) {
    if (!scene.includes(".." + url)) add("https://rococalc.top" + url, "public" + url, 960);
  }
  // Limit concurrency, keeping compression deterministic and offline.
  let cursor = 0;
  async function work() {
    while (cursor < tasks.length) {
      const index = cursor++;
      const {file,size} = tasks[index];
      const thumbnail = await sharp(files[file])
        .resize({width:size,height:size,fit:"inside",withoutEnlargement:true})
        .webp({quality:78}).toBuffer();
      assets[index] = "data:image/webp;base64," + thumbnail.toString("base64");
    }
  }
  await Promise.all(Array.from({length: 4}, work));
  const module = [
    "const map = " + JSON.stringify(Object.fromEntries(urls)) + ";",
    "const images = " + JSON.stringify(assets) + ";",
    'export default function asset(url) { return images[map[url?.split("?")[0]]] ?? url; }',
  ].join("\n");
  writeFileSync(path.join(src, "components/qdmp-assets.js"), module);
  const inject = (file, original, replacement) => {
    const text = readFileSync(file,"utf8");
    if (!text.includes(original)) throw new Error("千岛资源入口有变化 " + file);
    writeFileSync(file, 'import asset from "./qdmp-assets.js";\n' + text.replace(original,replacement));
  };
  inject(backdrop, "src={scenes[id]}", "src={asset(scenes[id])}");
  inject(path.join(src, "components/SeasonAssetImage.jsx"), "const { src } = props;",
    "const { src } = props;\n  const offline = asset(src);\n  if (offline !== src) return <Image {...props} src={offline} />;");
  console.log("Embedded QDMP assets",assets.length,"bytes",Buffer.byteLength(module));
}
