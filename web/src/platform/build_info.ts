// platform/build_info.ts — 编译期注入的版本与构建元数据

export interface BuildInfo {
  version: string;
  sha: string;
  shortSha: string;
  builtAt: string;
  channel: "nightly" | "dev";
  repo: string;
  releaseTag: string;
}

declare const __UW2_BUILD_INFO__: Partial<BuildInfo> | undefined;

const FALLBACK_INFO: BuildInfo = {
  version: "0.1.0",
  sha: "",
  shortSha: "local",
  builtAt: "",
  channel: "dev",
  repo: "coldshineb/koukai2",
  releaseTag: "nightly",
};

export function getBuildInfo(): BuildInfo {
  if (typeof __UW2_BUILD_INFO__ === "object" && __UW2_BUILD_INFO__ !== null) {
    return {
      version: __UW2_BUILD_INFO__.version || FALLBACK_INFO.version,
      sha: __UW2_BUILD_INFO__.sha || "",
      shortSha: __UW2_BUILD_INFO__.shortSha || (__UW2_BUILD_INFO__.sha ? __UW2_BUILD_INFO__.sha.slice(0, 7) : "local"),
      builtAt: __UW2_BUILD_INFO__.builtAt || "",
      channel: __UW2_BUILD_INFO__.channel === "nightly" ? "nightly" : "dev",
      repo: __UW2_BUILD_INFO__.repo || FALLBACK_INFO.repo,
      releaseTag: __UW2_BUILD_INFO__.releaseTag || FALLBACK_INFO.releaseTag,
    };
  }
  return { ...FALLBACK_INFO };
}

export function formatBuildTimestamp(iso: string | undefined | null): string {
  if (!iso) return "未知时间";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getBuildBadgeLabel(info: BuildInfo = getBuildInfo()): string {
  const prefix = info.channel === "nightly" ? "Nightly" : "开发版";
  return `${prefix} · ${info.shortSha}`;
}
