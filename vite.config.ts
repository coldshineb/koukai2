import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { buildSync as esbuildSync } from "esbuild";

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

function uw2SfxWorkletPlugin(): Plugin {
  const entry = path.join(ROOT, "web/src/core/sfx_worklet.ts");
  return {
    name: "uw2-sfx-worklet",
    configureServer(server) {
      server.middlewares.use("/src/core/sfx_worklet.js", (_req, res) => {
        const out = esbuildSync({
          entryPoints: [entry],
          bundle: true,
          format: "esm",
          write: false,
        });
        res.setHeader("Content-Type", "application/javascript; charset=utf-8");
        res.end(out.outputFiles[0].text);
      });
    },
    closeBundle() {
      const outFile = path.join(ROOT, "dist/src/core/sfx_worklet.js");
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      esbuildSync({
        entryPoints: [entry],
        bundle: true,
        format: "esm",
        outfile: outFile,
      });
    },
  };
}

export default defineConfig({
  plugins: [uw2SfxWorkletPlugin()],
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
          if (id.includes("opencc-js") && id.includes("cn2t")) return "cn2t";
          if (id.includes("opencc-js")) return "t2s";
          if (id.includes("/src/game/opening.js") || id.includes("/src/game/ending")) return "cinematics";
          if (id.includes("/src/scenes/")) return "scenes";
        },
      },
    },
  },
});
