import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wwwSrc = path.join(root, "www");
const androidAssetsWww = path.join(root, "android", "app", "src", "main", "assets", "www");

if (!fs.existsSync(wwwSrc)) {
  throw new Error(`Missing ${wwwSrc}. Run "npm run build && node tools/prepare_www.mjs" first.`);
}

fs.rmSync(androidAssetsWww, { recursive: true, force: true });
fs.mkdirSync(androidAssetsWww, { recursive: true });
fs.cpSync(wwwSrc, androidAssetsWww, { recursive: true });
const assetsSrc = path.join(root, "web", "assets");
const isDevOnlyAsset = src => /[\\/](?:gaiden[\\/])?scenario[\\/]snr\d+\.json$/i.test(src);
fs.cpSync(assetsSrc, path.join(androidAssetsWww, "assets"), {
  recursive: true,
  filter: src => !isDevOnlyAsset(src),
});
fs.cpSync(path.join(root, "web", "bgm"), path.join(androidAssetsWww, "bgm"), { recursive: true });

console.log(`Prepared full offline web bundle + assets + bgm in ${androidAssetsWww}`);
