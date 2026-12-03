import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const androidDir = path.join(root, "android");
const releaseDir = path.join(root, "release_android");
const mode = process.argv.includes("--debug") ? "debug" : process.argv.includes("--release") ? "release" : "both";

function firstExisting(candidates) {
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

function findJavaHome() {
  const fromEnv = process.env.JAVA_HOME;
  if (fromEnv && fs.existsSync(path.join(fromEnv, "bin", process.platform === "win32" ? "java.exe" : "java"))) {
    const out = spawnSync(path.join(fromEnv, "bin", "java"), ["-version"], { encoding: "utf8" });
    const ver = (out.stderr || out.stdout || "").match(/version "(\d+)/);
    if (ver && Number(ver[1]) >= 17) return fromEnv;
  }
  return firstExisting([
    "C:\\Program Files\\Microsoft\\jdk-21.0.10.7-hotspot",
    "C:\\Program Files\\Eclipse Adoptium\\jdk-21",
    "C:\\Program Files\\Java\\jdk-21",
    "C:\\Program Files\\Java\\jdk-17",
    "/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home",
    "/usr/lib/jvm/java-21-openjdk-amd64",
    "/usr/lib/jvm/java-17-openjdk-amd64",
  ]);
}

function findAndroidSdk() {
  const localAppData = process.env.LOCALAPPDATA || "";
  return firstExisting([
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\Repository\\Android\\Sdk",
    localAppData ? path.join(localAppData, "Android", "Sdk") : "",
    path.join(os.homedir(), "AppData", "Local", "Android", "Sdk"),
    path.join(os.homedir(), "Library", "Android", "sdk"),
    path.join(os.homedir(), "Android", "Sdk"),
  ]);
}

function findGradleCmd() {
  const wrapper = path.join(androidDir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
  if (fs.existsSync(wrapper)) return wrapper;
  const dists = path.join(os.homedir(), ".gradle", "wrapper", "dists");
  if (fs.existsSync(dists)) {
    const entries = fs.readdirSync(dists).filter(n => n.startsWith("gradle-8."));
    entries.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const d of entries) {
      const sub = path.join(dists, d);
      for (const h of fs.readdirSync(sub)) {
        const inner = path.join(sub, h);
        if (!fs.statSync(inner).isDirectory()) continue;
        for (const g of fs.readdirSync(inner)) {
          const bin = path.join(inner, g, "bin", process.platform === "win32" ? "gradle.bat" : "gradle");
          if (fs.existsSync(bin)) return bin;
        }
      }
    }
  }
  return process.platform === "win32" ? "gradle.bat" : "gradle";
}

const javaHome = findJavaHome();
if (!javaHome) throw new Error("JDK 17+ is required for Android builds. Set JAVA_HOME.");
const androidSdk = findAndroidSdk();
if (!androidSdk) throw new Error("Android SDK is required. Set ANDROID_HOME.");

const localProps = `sdk.dir=${androidSdk.replace(/\\/g, "/")}\n`;
fs.writeFileSync(path.join(androidDir, "local.properties"), localProps, "utf8");

const gradleCmd = findGradleCmd();
const tasks = mode === "debug"
  ? ["assembleDebug"]
  : mode === "release"
    ? ["assembleRelease"]
    : ["assembleDebug", "assembleRelease"];

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk,
  PATH: `${path.join(javaHome, "bin")}${path.delimiter}${process.env.PATH || ""}`,
};

console.log(`Using JAVA_HOME=${javaHome}`);
console.log(`Using ANDROID_HOME=${androidSdk}`);
console.log(`Using Gradle=${gradleCmd} tasks=${tasks.join(" ")}`);

const spawnCmd = process.platform === "win32" && gradleCmd.toLowerCase().endsWith(".bat")
  ? (process.env.ComSpec || "cmd.exe")
  : gradleCmd;
const spawnArgs = process.platform === "win32" && gradleCmd.toLowerCase().endsWith(".bat")
  ? ["/d", "/s", "/c", gradleCmd, ...tasks]
  : tasks;

const res = spawnSync(spawnCmd, spawnArgs, {
  cwd: androidDir,
  env,
  stdio: "inherit",
  shell: false,
});
if (res.status !== 0) {
  process.exit(res.status ?? 1);
}

fs.mkdirSync(releaseDir, { recursive: true });
const copied = [];
const candidates = [
  ["app/build/outputs/apk/debug/app-debug.apk", "uw2-remake-debug.apk"],
  ["app/build/outputs/apk/release/app-release.apk", "uw2-remake-release.apk"],
  ["app/build/outputs/apk/release/app-release-unsigned.apk", "uw2-remake-release-unsigned.apk"],
];
for (const [srcRel, dstName] of candidates) {
  const src = path.join(androidDir, srcRel);
  if (fs.existsSync(src)) {
    const dst = path.join(releaseDir, dstName);
    fs.copyFileSync(src, dst);
    copied.push(dst);
  }
}
console.log("APK outputs:", copied.join(", "));
