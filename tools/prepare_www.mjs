import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const www = path.join(root, "www");

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });

// 仅将轻量的 Vite 前端代码放入 www/（打包为 ~2MB app.asar），大容量贴图与音轨由 extraResources/game_data 承载
fs.cpSync(path.join(root, "dist"), www, { recursive: true });

// 确认 Vite 构建产物已包含编译后的 AudioWorklet 模块
const workletOut = path.join(www, "src", "core", "sfx_worklet.js");
if (!fs.existsSync(workletOut)) {
  throw new Error(`Missing compiled AudioWorklet bundle at ${workletOut}`);
}

console.log(`Prepared slim Electron app code bundle in ${www}`);
