import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const www = path.join(root, "www");

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });

// 仅将轻量的 Vite 前端代码放入 www/（打包为 ~2MB app.asar），大容量贴图与音轨由 extraResources/game_data 承载
const dist = path.join(root, "dist");
// 保留 Vite 输出在 assets/ 根目录的脚本、字体和样式，跳过单独打包的游戏资源。
const external = new Set([
  path.join(dist, "bgm"),
  ...fs.readdirSync(path.join(root, "web", "assets")).map(name => path.join(dist, "assets", name)),
]);
fs.cpSync(dist, www, { recursive: true, filter: src => !external.has(src) });

console.log(`Prepared slim Electron app code bundle in ${www}`);
