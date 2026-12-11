// platform/updater.ts — Nightly 更新检查、提交日志拉取与跨端跳转下载
import { getBuildInfo, type BuildInfo } from "./build_info.ts";
import type { UserPrefs } from "./prefs.ts";

export interface RuntimeAppInfo {
  platform: string;
  arch?: string;
  appVersion?: string;
}

export interface RawNativeAppBridge {
  platform?: string;
  getRuntimeInfo?: () => string | RuntimeAppInfo | Promise<string | RuntimeAppInfo>;
  openExternalUrl?: (url: string) => boolean | void | Promise<boolean | void>;
  fetchExternalText?: (url: string) => Promise<{ ok: boolean; status: number; text: string; error?: string }>;
  fetchExternalTextAsync?: (reqId: string, url: string) => void;
}

export interface UpdateCommit {
  sha: string;
  short: string;
  date: string;
  author: string;
  subject: string;
  isNew?: boolean;
}

export interface NightlyManifest {
  channel: string;
  tag: string;
  version: string;
  sha: string;
  shortSha: string;
  builtAt: string;
  repo: string;
  releaseUrl: string;
  assets: Record<string, string>;
  commits: UpdateCommit[];
}

export type UpdateStatusKind = "up-to-date" | "update-available" | "dev-ahead" | "error";

export interface UpdateCheckResult {
  ok: boolean;
  status: UpdateStatusKind;
  current: BuildInfo;
  latest?: NightlyManifest;
  newCommits: UpdateCommit[];
  allCommits: UpdateCommit[];
  compareUrl: string;
  recommendedAssetUrl: string;
  recommendedAssetLabel: string;
  checkedAt: number;
  errorMessage?: string;
}

let cachedResult: UpdateCheckResult | null = null;
let inFlightCheck: Promise<UpdateCheckResult> | null = null;
let startupCheckScheduled = false;
let nativeFetchSeq = 0;

const listeners = new Set<(res: UpdateCheckResult | null) => void>();
const pendingNativeFetches = new Map<
  string,
  (res: { ok: boolean; status: number; text: string; error?: string }) => void
>();

function getNativeAppBridge(): RawNativeAppBridge | null {
  const g = globalThis as { uw2App?: RawNativeAppBridge };
  return g?.uw2App ?? null;
}

function ensureNativeFetchCallback(): void {
  const g = globalThis as {
    __uw2NativeFetchDone?: (reqId: string, ok: boolean, status: number, text: string, error?: string) => void;
  };
  if (g.__uw2NativeFetchDone) return;
  g.__uw2NativeFetchDone = (reqId, ok, status, text, error) => {
    const done = pendingNativeFetches.get(reqId);
    if (!done) return;
    pendingNativeFetches.delete(reqId);
    done({ ok: Boolean(ok), status: Number(status) || 0, text: String(text || ""), error: error || undefined });
  };
}

export async function fetchExternalText(
  url: string,
): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  const app = getNativeAppBridge();
  if (app?.fetchExternalText) {
    try {
      return await app.fetchExternalText(url);
    } catch (e) {
      return { ok: false, status: 0, text: "", error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (app?.fetchExternalTextAsync) {
    ensureNativeFetchCallback();
    const reqId = `upd_${++nativeFetchSeq}_${Date.now()}`;
    return await new Promise(resolve => {
      const timer = globalThis.setTimeout(() => {
        if (pendingNativeFetches.delete(reqId)) {
          resolve({ ok: false, status: 0, text: "", error: "请求超时" });
        }
      }, 10_000);
      pendingNativeFetches.set(reqId, res => {
        globalThis.clearTimeout(timer);
        resolve(res);
      });
      try {
        app.fetchExternalTextAsync!(reqId, url);
      } catch (e) {
        globalThis.clearTimeout(timer);
        pendingNativeFetches.delete(reqId);
        resolve({ ok: false, status: 0, text: "", error: e instanceof Error ? e.message : String(e) });
      }
    });
  }
  try {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? globalThis.setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text, ...(res.ok ? {} : { error: `HTTP ${res.status}` }) };
    } finally {
      if (timer !== null) globalThis.clearTimeout(timer);
    }
  } catch (e) {
    return { ok: false, status: 0, text: "", error: e instanceof Error ? e.message : String(e) };
  }
}

export async function openExternalUrl(url: string): Promise<boolean> {
  if (!url || !url.startsWith("https://")) return false;
  const app = getNativeAppBridge();
  if (app?.openExternalUrl) {
    try {
      const res = await app.openExternalUrl(url);
      return res !== false;
    } catch {
      return false;
    }
  }
  try {
    const win = globalThis.open?.(url, "_blank", "noopener,noreferrer");
    return Boolean(win);
  } catch {
    return false;
  }
}

async function resolveRuntimeAppInfo(): Promise<RuntimeAppInfo | null> {
  const app = getNativeAppBridge();
  if (!app?.getRuntimeInfo) return null;
  try {
    const raw = await app.getRuntimeInfo();
    if (typeof raw === "string") {
      return JSON.parse(raw) as RuntimeAppInfo;
    }
    return raw ?? null;
  } catch {
    return null;
  }
}

function selectRecommendedAsset(
  runtime: RuntimeAppInfo | null,
  assets: Record<string, string>,
  releaseUrl: string,
): { url: string; label: string } {
  if (runtime?.platform === "android" && assets["android"]) {
    return { url: assets["android"], label: "Android APK" };
  }
  if (runtime?.platform === "win32" && assets["win-x64"]) {
    return { url: assets["win-x64"], label: "Windows x64 ZIP" };
  }
  if (runtime?.platform === "darwin") {
    const key = runtime.arch === "arm64" ? "mac-arm64" : "mac-x64";
    if (assets[key]) {
      return {
        url: assets[key],
        label: runtime.arch === "arm64" ? "macOS Apple Silicon DMG" : "macOS Intel DMG",
      };
    }
  }
  if (runtime?.platform === "linux" && assets["linux-appimage"]) {
    return { url: assets["linux-appimage"], label: "Linux AppImage" };
  }
  return { url: releaseUrl, label: "Release 下载页" };
}

function normalizeCommitItem(c: Partial<UpdateCommit>): UpdateCommit {
  const sha = String(c.sha || "");
  return {
    sha,
    short: String(c.short || sha.slice(0, 7) || "—"),
    date: String(c.date || ""),
    author: String(c.author || ""),
    subject: String(c.subject || "").split(/\r?\n/)[0].trim(),
  };
}

async function fetchManifestPrimary(info: BuildInfo): Promise<NightlyManifest | null> {
  const url = `https://github.com/${info.repo}/releases/download/${info.releaseTag}/nightly-manifest.json?t=${Math.floor(Date.now() / 60_000)}`;
  const res = await fetchExternalText(url);
  if (!res.ok || !res.text) return null;
  try {
    const parsed = JSON.parse(res.text) as Partial<NightlyManifest>;
    if (!parsed || !parsed.sha) return null;
    const releaseUrl = parsed.releaseUrl || `https://github.com/${info.repo}/releases/tag/${info.releaseTag}`;
    return {
      channel: String(parsed.channel || "nightly"),
      tag: String(parsed.tag || info.releaseTag),
      version: String(parsed.version || info.version),
      sha: String(parsed.sha),
      shortSha: String(parsed.shortSha || parsed.sha.slice(0, 7)),
      builtAt: String(parsed.builtAt || ""),
      repo: String(parsed.repo || info.repo),
      releaseUrl,
      assets: typeof parsed.assets === "object" && parsed.assets ? parsed.assets : {},
      commits: Array.isArray(parsed.commits) ? parsed.commits.map(normalizeCommitItem) : [],
    };
  } catch {
    return null;
  }
}

async function fetchManifestFallbackViaGitHubApi(info: BuildInfo): Promise<{ manifest: NightlyManifest | null; error?: string }> {
  const relRes = await fetchExternalText(`https://api.github.com/repos/${info.repo}/releases/tags/${info.releaseTag}`);
  const comRes = await fetchExternalText(`https://api.github.com/repos/${info.repo}/commits?sha=${info.releaseTag}&per_page=30`);
  if (!relRes.ok && !comRes.ok) {
    return { manifest: null, error: relRes.error || comRes.error || `HTTP ${relRes.status || comRes.status}` };
  }
  let releaseUrl = `https://github.com/${info.repo}/releases/tag/${info.releaseTag}`;
  let builtAt = "";
  const assets: Record<string, string> = {};
  if (relRes.ok && relRes.text) {
    try {
      const rel = JSON.parse(relRes.text) as {
        html_url?: string;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      if (rel.html_url) releaseUrl = rel.html_url;
      if (rel.published_at) builtAt = rel.published_at;
      for (const a of rel.assets || []) {
        const nm = String(a.name || "");
        const dl = String(a.browser_download_url || "");
        if (!nm || !dl) continue;
        if (nm.endsWith("win-x64.zip")) assets["win-x64"] = dl;
        else if (nm.endsWith(".apk")) assets["android"] = dl;
        else if (nm.includes("mac-arm64")) assets["mac-arm64"] = dl;
        else if (nm.includes("mac-x64")) assets["mac-x64"] = dl;
        else if (nm.endsWith(".AppImage")) assets["linux-appimage"] = dl;
        else if (nm.endsWith(".tar.gz")) assets["linux-targz"] = dl;
      }
    } catch { /* ignore */ }
  }

  let commits: UpdateCommit[] = [];
  if (comRes.ok && comRes.text) {
    try {
      const arr = JSON.parse(comRes.text) as Array<{
        sha?: string;
        commit?: { message?: string; author?: { name?: string; date?: string } };
      }>;
      if (Array.isArray(arr)) {
        commits = arr.map(item =>
          normalizeCommitItem({
            sha: item.sha || "",
            short: (item.sha || "").slice(0, 7),
            date: item.commit?.author?.date || "",
            author: item.commit?.author?.name || "",
            subject: item.commit?.message || "",
          }),
        );
      }
    } catch { /* ignore */ }
  }

  const headSha = commits[0]?.sha || "";
  if (!headSha && !builtAt) {
    return { manifest: null, error: "无法解析 Nightly 版本信息" };
  }
  return {
    manifest: {
      channel: "nightly",
      tag: info.releaseTag,
      version: info.version,
      sha: headSha,
      shortSha: headSha ? headSha.slice(0, 7) : "nightly",
      builtAt: builtAt || commits[0]?.date || "",
      repo: info.repo,
      releaseUrl,
      assets,
      commits,
    },
  };
}

async function tryFetchCompareCommits(
  repo: string,
  baseSha: string,
  headSha: string,
): Promise<{ relation: "ahead" | "identical" | "behind" | "diverged" | "unknown"; commits: UpdateCommit[] }> {
  const url = `https://api.github.com/repos/${repo}/compare/${encodeURIComponent(baseSha)}...${encodeURIComponent(headSha)}`;
  const res = await fetchExternalText(url);
  if (!res.ok || !res.text) return { relation: "unknown", commits: [] };
  try {
    const data = JSON.parse(res.text) as {
      status?: string;
      ahead_by?: number;
      behind_by?: number;
      commits?: Array<{ sha?: string; commit?: { message?: string; author?: { name?: string; date?: string } } }>;
    };
    const rel = data.status === "ahead" || data.status === "identical" || data.status === "behind" || data.status === "diverged"
      ? data.status
      : "unknown";
    const list = Array.isArray(data.commits)
      ? [...data.commits].reverse().map(c =>
          normalizeCommitItem({
            sha: c.sha || "",
            short: (c.sha || "").slice(0, 7),
            date: c.commit?.author?.date || "",
            author: c.commit?.author?.name || "",
            subject: c.commit?.message || "",
            isNew: true,
          }),
        )
      : [];
    return { relation: rel, commits: list };
  } catch {
    return { relation: "unknown", commits: [] };
  }
}

export function getCachedUpdateResult(): UpdateCheckResult | null {
  return cachedResult;
}

export function subscribeUpdateResult(cb: (res: UpdateCheckResult | null) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function notifyUpdateStateChanged(): void {
  for (const cb of listeners) {
    try { cb(cachedResult); } catch { /* ignore */ }
  }
}

export function isUpdateAvailableForUser(
  res: UpdateCheckResult | null | undefined,
  prefs?: Pick<UserPrefs, "ignoredNightlySha"> | null,
): boolean {
  if (!res || !res.ok || res.status !== "update-available" || !res.latest?.sha) return false;
  if (prefs?.ignoredNightlySha && prefs.ignoredNightlySha === res.latest.sha) return false;
  return true;
}

export async function checkNightlyUpdate(opts: { force?: boolean } = {}): Promise<UpdateCheckResult> {
  if (!opts.force && cachedResult && Date.now() - cachedResult.checkedAt < 60_000) {
    return cachedResult;
  }
  if (!opts.force && inFlightCheck) {
    return await inFlightCheck;
  }

  const run = (async (): Promise<UpdateCheckResult> => {
    const current = getBuildInfo();
    const runtime = await resolveRuntimeAppInfo();
    let manifest = await fetchManifestPrimary(current);
    let errMsg = "";
    if (!manifest) {
      const fb = await fetchManifestFallbackViaGitHubApi(current);
      manifest = fb.manifest;
      errMsg = fb.error || "";
    }

    if (!manifest) {
      const failRes: UpdateCheckResult = {
        ok: false,
        status: "error",
        current,
        newCommits: [],
        allCommits: [],
        compareUrl: `https://github.com/${current.repo}/releases/tag/${current.releaseTag}`,
        recommendedAssetUrl: `https://github.com/${current.repo}/releases/tag/${current.releaseTag}`,
        recommendedAssetLabel: "Release 下载页",
        checkedAt: Date.now(),
        errorMessage: errMsg || "无法连接到 GitHub，请检查网络后重试。",
      };
      cachedResult = failRes;
      notifyUpdateStateChanged();
      return failRes;
    }

    const baseCompareUrl = current.sha && manifest.sha && current.sha !== manifest.sha
      ? `https://github.com/${manifest.repo}/compare/${current.sha.slice(0, 7)}...${manifest.shortSha}`
      : manifest.releaseUrl;

    let status: UpdateStatusKind = "up-to-date";
    let newCommits: UpdateCommit[] = [];
    let allCommits = manifest.commits.map(c => ({ ...c }));

    if (!current.sha) {
      status = "dev-ahead";
    } else if (current.sha === manifest.sha) {
      status = "up-to-date";
    } else {
      const idx = allCommits.findIndex(c => c.sha === current.sha || (current.shortSha && c.short === current.shortSha));
      if (idx === 0) {
        status = "up-to-date";
      } else if (idx > 0) {
        status = "update-available";
        newCommits = allCommits.slice(0, idx).map(c => ({ ...c, isNew: true }));
        allCommits = allCommits.map((c, i) => ({ ...c, isNew: i < idx }));
      } else {
        const cmp = await tryFetchCompareCommits(manifest.repo, current.sha, manifest.sha);
        if (cmp.relation === "identical") {
          status = "up-to-date";
        } else if (cmp.relation === "ahead" || cmp.relation === "diverged") {
          status = "update-available";
          newCommits = cmp.commits.length ? cmp.commits : allCommits.map(c => ({ ...c, isNew: true }));
          if (cmp.commits.length > allCommits.length) {
            allCommits = cmp.commits;
          } else {
            const newSet = new Set(newCommits.map(c => c.sha));
            allCommits = allCommits.map(c => ({ ...c, isNew: newSet.has(c.sha) }));
          }
        } else if (cmp.relation === "behind") {
          status = "dev-ahead";
        } else if (current.channel === "nightly") {
          status = "update-available";
          allCommits = allCommits.map(c => ({ ...c, isNew: true }));
          newCommits = allCommits;
        } else {
          status = "dev-ahead";
        }
      }
    }

    const rec = selectRecommendedAsset(runtime, manifest.assets, manifest.releaseUrl);
    const out: UpdateCheckResult = {
      ok: true,
      status,
      current,
      latest: manifest,
      newCommits,
      allCommits,
      compareUrl: baseCompareUrl,
      recommendedAssetUrl: rec.url,
      recommendedAssetLabel: rec.label,
      checkedAt: Date.now(),
    };
    cachedResult = out;
    notifyUpdateStateChanged();
    return out;
  })();

  inFlightCheck = run;
  try {
    return await run;
  } finally {
    if (inFlightCheck === run) inFlightCheck = null;
  }
}

export async function maybeRunStartupUpdateCheck(
  prefs?: Pick<UserPrefs, "autoCheckUpdate" | "ignoredNightlySha"> | null,
): Promise<UpdateCheckResult | null> {
  if (startupCheckScheduled) return cachedResult;
  startupCheckScheduled = true;
  if (prefs && prefs.autoCheckUpdate === false) return null;

  const info = getBuildInfo();
  if (info.channel !== "nightly") return null;

  return await checkNightlyUpdate();
}
