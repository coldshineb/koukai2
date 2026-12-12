// platform/storage_bridge.ts — 跨端统一持久化存储桥接（Electron 桌面文件 / Android 私有持久文件 / 浏览器回退）
export interface RawNativeStorage {
  platform?: string;
  getPlatform?: () => string;
  readSaves?: () => string | null | Promise<string | null>;
  writeSaves?: (json: string) => void | boolean | Promise<void | boolean>;
  readPrefsSync?: () => string | null;
  writePrefs?: (json: string) => void | boolean | Promise<void | boolean>;
  getSaveDir?: () => string | Promise<string>;
  openSaveDir?: () => boolean | Promise<boolean>;
  exportFile?: (filename: string, content: string) => boolean | { ok: boolean; canceled?: boolean; path?: string } | Promise<boolean | { ok: boolean; canceled?: boolean; path?: string }>;
  exportFileAsync?: (reqId: string, filename: string, content: string) => void;
}

export function getNativeStorage(): RawNativeStorage | null {
  const g = globalThis as { uw2Storage?: RawNativeStorage };
  return g?.uw2Storage ?? null;
}

export function getNativePlatform(): "electron" | "android" | null {
  const st = getNativeStorage();
  if (!st) return null;
  try {
    const p = typeof st.getPlatform === "function" ? st.getPlatform() : st.platform;
    if (p === "electron" || p === "android") return p;
  } catch {
    return null;
  }
  return null;
}

export function readNativePrefsSync(): string | null {
  const st = getNativeStorage();
  if (!st?.readPrefsSync) return null;
  try {
    const raw = st.readPrefsSync();
    return typeof raw === "string" && raw.length > 0 ? raw : null;
  } catch {
    return null;
  }
}

export function writeNativePrefs(json: string): void {
  const st = getNativeStorage();
  if (!st?.writePrefs) return;
  try {
    void Promise.resolve(st.writePrefs(json)).catch(() => {});
  } catch {
    /* ignore */
  }
}

/** null 表示尚无文件，undefined 表示本次未能确认文件内容，不能覆盖。 */
export async function readNativeSavesJson(): Promise<string | null | undefined> {
  const st = getNativeStorage();
  if (!st?.readSaves) return null;
  try {
    const raw = await st.readSaves();
    if (raw === null) return null;
    return typeof raw === "string" && raw.length > 0 ? raw : undefined;
  } catch {
    return undefined;
  }
}

export async function writeNativeSavesJson(json: string): Promise<boolean> {
  const st = getNativeStorage();
  if (!st?.writeSaves) return false;
  try {
    const res = await st.writeSaves(json);
    return res !== false;
  } catch {
    return false;
  }
}

export async function getNativeSaveDir(): Promise<string | null> {
  const st = getNativeStorage();
  if (!st?.getSaveDir) return null;
  try {
    const dir = await st.getSaveDir();
    return typeof dir === "string" && dir.length > 0 ? dir : null;
  } catch {
    return null;
  }
}

export async function openNativeSaveDir(): Promise<boolean> {
  const st = getNativeStorage();
  if (!st?.openSaveDir) return false;
  try {
    return Boolean(await st.openSaveDir());
  } catch {
    return false;
  }
}

type ExportStatus = "saved" | "canceled" | "unsupported";
const pendingExports = new Map<string, (status: ExportStatus) => void>();
let exportSeq = 0;

function ensureExportCallback(): void {
  const g = globalThis as {
    __uw2NativeExportDone?: (reqId: string, status: string) => void;
  };
  if (g.__uw2NativeExportDone) return;
  g.__uw2NativeExportDone = (reqId: string, status: string) => {
    const resolve = pendingExports.get(reqId);
    if (!resolve) return;
    pendingExports.delete(reqId);
    resolve(status === "saved" ? "saved" : status === "canceled" ? "canceled" : "unsupported");
  };
}

export async function exportViaNativeDialog(
  filename: string,
  content: string,
): Promise<ExportStatus> {
  const st = getNativeStorage();
  if (!st) return "unsupported";
  if (st.exportFileAsync) {
    try {
      ensureExportCallback();
      const reqId = `exp_${++exportSeq}_${Date.now()}`;
      return await new Promise<ExportStatus>(resolve => {
        pendingExports.set(reqId, resolve);
        try {
          st.exportFileAsync!(reqId, filename, content);
        } catch {
          pendingExports.delete(reqId);
          resolve("unsupported");
        }
      });
    } catch {
      return "unsupported";
    }
  }
  if (!st.exportFile) return "unsupported";
  try {
    const res = await st.exportFile(filename, content);
    if (typeof res === "object" && res !== null) {
      if (res.canceled) return "canceled";
      return res.ok ? "saved" : "unsupported";
    }
    return res ? "saved" : "canceled";
  } catch {
    return "unsupported";
  }
}
