import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

function resolveBuildInfo() {
  let version = "0.1.0";
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    if (pkg?.version) version = String(pkg.version);
  } catch { /* ignore */ }
  let sha = process.env.GITHUB_SHA || "";
  if (!sha) {
    try {
      sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    } catch { /* ignore */ }
  }
  const shortSha = sha ? sha.slice(0, 7) : "local";
  const builtAt = process.env.UW2_BUILD_TIME || new Date().toISOString();
  const channel = process.env.UW2_BUILD_CHANNEL === "nightly" ? "nightly" : "dev";
  return {
    version,
    sha,
    shortSha,
    builtAt,
    channel,
    repo: "coldshineb/koukai2",
    releaseTag: "nightly",
  };
}

export default defineConfig({
  plugins: [{
    name: "uw2-runtime-assets",
    apply: "build",
    async writeBundle({ dir }) {
      if (!dir) return;
      // 运行期按路径加载的资源不会进入 Vite 的模块依赖图。
      for (const folder of ["assets", "bgm"]) {
        await fs.promises.cp(path.join(ROOT, "web", folder), path.join(dir, folder), { recursive: true });
      }
    },
  }],
  root: "web",
  publicDir: false,
  define: {
    __UW2_BUILD_INFO__: JSON.stringify(resolveBuildInfo()),
  },
  server: {
    port: 8080,
    open: false,
  },
  build: {
    target: "es2022",
    outDir: "../dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/src/game/opening.js") || id.includes("/src/game/ending")) return "cinematics";
          if (id.includes("/src/scenes/")) return "scenes";
        },
      },
    },
  },
});
