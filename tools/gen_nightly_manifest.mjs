import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "coldshineb/koukai2";

function parseArgs(argv) {
  const out = { count: 40, tag: "nightly", outPath: "", notesPath: "", sha: "" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" && argv[i + 1]) out.outPath = argv[++i];
    else if (a === "--notes" && argv[i + 1]) out.notesPath = argv[++i];
    else if (a === "--sha" && argv[i + 1]) out.sha = argv[++i];
    else if (a === "--tag" && argv[i + 1]) out.tag = argv[++i];
    else if (a === "--count" && argv[i + 1]) out.count = Math.max(1, Math.min(100, Number(argv[++i]) || 40));
  }
  return out;
}

function readGit(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const sha = opts.sha || process.env.GITHUB_SHA || readGit(["rev-parse", "HEAD"]);
  const shortSha = sha.slice(0, 7);
  const builtAt = process.env.UW2_BUILD_TIME || new Date().toISOString();
  const baseDownload = `https://github.com/${REPO}/releases/download/${opts.tag}`;

  const logRaw = readGit([
    "log",
    sha,
    `-n`,
    String(opts.count),
    "--date=iso-strict",
    "--format=%H%x1f%h%x1f%cd%x1f%an%x1f%s",
  ]);

  const commits = logRaw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [cSha = "", cShort = "", date = "", author = "", subject = ""] = line.split("\x1f");
      return {
        sha: cSha,
        short: cShort || cSha.slice(0, 7),
        date,
        author,
        subject,
      };
    });

  const manifest = {
    channel: "nightly",
    tag: opts.tag,
    version: String(pkg.version || "0.1.0"),
    sha,
    shortSha,
    builtAt,
    repo: REPO,
    releaseUrl: `https://github.com/${REPO}/releases/tag/${opts.tag}`,
    assets: {
      "win-x64": `${baseDownload}/uw2-remake-win-x64.zip`,
      "linux-appimage": `${baseDownload}/uw2-remake-linux-x64.AppImage`,
      "linux-targz": `${baseDownload}/uw2-remake-linux-x64.tar.gz`,
      "mac-arm64": `${baseDownload}/uw2-remake-mac-arm64.dmg`,
      "mac-x64": `${baseDownload}/uw2-remake-mac-x64.dmg`,
      "android": `${baseDownload}/uw2-remake-android.apk`,
    },
    commits,
  };

  const json = JSON.stringify(manifest, null, 2) + "\n";
  if (opts.outPath) {
    fs.mkdirSync(path.dirname(path.resolve(opts.outPath)), { recursive: true });
    fs.writeFileSync(opts.outPath, json, "utf8");
  } else {
    process.stdout.write(json);
  }

  if (opts.notesPath) {
    const shanghaiStamp = new Date(builtAt).toLocaleString("zh-CN", {
      timeZone: "Asia/Shanghai",
      hour12: false,
    });
    const recentLines = commits.slice(0, 20).map(
      (c) => `- \`${c.short}\` ${c.subject} (${c.author}, ${c.date.slice(0, 10)})`,
    );
    const notes = [
      `滚动更新的 \`main\` 分支最新测试版（固定覆盖 \`${opts.tag}\` 标签，每次构建先删除旧附件再上传新包）。`,
      "",
      `- **构建提交**：\`${sha}\`（\`${shortSha}\`）`,
      `- **构建时间**：${shanghaiStamp} UTC+8`,
      "",
      "### 最近更新日志",
      ...recentLines,
      "",
      "> 未配置仓库签名密钥时，Android APK 默认使用调试签名构建。",
      "",
    ].join("\n");
    fs.mkdirSync(path.dirname(path.resolve(opts.notesPath)), { recursive: true });
    fs.writeFileSync(opts.notesPath, notes, "utf8");
  }
}

main();
