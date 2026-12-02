import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const www = path.join(root, "www");

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(www, { recursive: true });

// 仅将轻量的 Vite 前端代码放入 www/（打包为 ~2MB app.asar），大容量贴图与音轨由 extraResources/game_data 承载
fs.cpSync(path.join(root, "dist"), www, { recursive: true });

// AudioWorklet 动态模块及其同级依赖
const coreDst = path.join(www, "src", "core");
fs.mkdirSync(coreDst, { recursive: true });
for (const f of ["opl.js", "sfx.js", "sfx_worklet.js"]) {
  fs.copyFileSync(path.join(root, "web", "src", "core", f), path.join(coreDst, f));
}

console.log(`Prepared slim Electron app code bundle in ${www}`);
