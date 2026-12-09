// core/prefs.ts — 跨存档的用户偏好（原生配置与 localStorage）
import { readNativePrefsSync, writeNativePrefs } from "../save/storage_bridge.ts";

export type BgmPackId = "ps1" | "cd30";
export type UiScalePref = "auto" | "1" | "1.25" | "1.5" | "1.75" | "2";

export interface UserPrefs {
  bgmPack: BgmPackId;
  uiScale: UiScalePref;
  fixPirateChase: boolean;
  fixDelegateRoute: boolean;
  fixSupplyMorale: boolean;
  expeditionConsole: boolean;
  autoCheckUpdate: boolean;
  keepTabAlive: boolean;
  ignoredNightlySha: string;
}

export const PREFS_STORAGE_KEY = "uw2.prefs.v1";

export const DEFAULT_PREFS: Readonly<UserPrefs> = Object.freeze({
  bgmPack: "ps1",
  uiScale: "auto",
  fixPirateChase: true,
  fixDelegateRoute: true,
  fixSupplyMorale: true,
  expeditionConsole: false,
  autoCheckUpdate: true,
  keepTabAlive: true,
  ignoredNightlySha: "",
});

export function createDefaultPrefs(): UserPrefs {
  return { ...DEFAULT_PREFS };
}

export function loadPrefs(): UserPrefs {
  const out = createDefaultPrefs();
  const nativeRaw = readNativePrefsSync();
  const lsRaw = (() => {
    if (typeof localStorage === "undefined") return null;
    try { return localStorage.getItem(PREFS_STORAGE_KEY); } catch { return null; }
  })();
  const raw = nativeRaw ?? lsRaw;
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    if (parsed.bgmPack === "ps1" || parsed.bgmPack === "cd30") out.bgmPack = parsed.bgmPack;
    if (
      parsed.uiScale === "auto" ||
      parsed.uiScale === "1" ||
      parsed.uiScale === "1.25" ||
      parsed.uiScale === "1.5" ||
      parsed.uiScale === "1.75" ||
      parsed.uiScale === "2"
    ) {
      out.uiScale = parsed.uiScale;
    }
    if (parsed.fixPirateChase !== undefined) out.fixPirateChase = Boolean(parsed.fixPirateChase);
    if (parsed.fixDelegateRoute !== undefined) out.fixDelegateRoute = Boolean(parsed.fixDelegateRoute);
    if (parsed.fixSupplyMorale !== undefined) out.fixSupplyMorale = Boolean(parsed.fixSupplyMorale);
    out.expeditionConsole = Boolean(parsed.expeditionConsole);
    if (parsed.autoCheckUpdate !== undefined) out.autoCheckUpdate = Boolean(parsed.autoCheckUpdate);
    if (parsed.keepTabAlive !== undefined) out.keepTabAlive = Boolean(parsed.keepTabAlive);
    if (typeof parsed.ignoredNightlySha === "string") out.ignoredNightlySha = parsed.ignoredNightlySha;
    if (!nativeRaw && lsRaw) writeNativePrefs(JSON.stringify(out));
  } catch {
    // 忽略损坏的本地存储
  }
  return out;
}

export function savePrefs(prefs: UserPrefs): void {
  const json = JSON.stringify(prefs, Object.keys(DEFAULT_PREFS));
  writeNativePrefs(json);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, json);
  } catch {
    // 忽略容量限制等写入错误
  }
}

export interface RuleToggleMeta {
  key: Exclude<keyof UserPrefs, "bgmPack" | "uiScale" | "expeditionConsole" | "autoCheckUpdate" | "keepTabAlive" | "ignoredNightlySha">;
  label: string;
  hint: string;
}

export const RULE_TOGGLES: readonly RuleToggleMeta[] = [
  {
    key: "fixPirateChase",
    label: "优化海盗追踪与脱战机制",
    hint: "防止海盗堵港，撤离后解除追踪并获免战缓冲",
  },
  {
    key: "fixDelegateRoute",
    label: "优化委任起航与靠港路线",
    hint: "修正起航绕远，进入目的海域后就近靠港",
  },
  {
    key: "fixSupplyMorale",
    label: "修复借补给士气错算与水手清零",
    hint: "按本船统率结算士气，消除士气 ≥ 20 下溢清零",
  },
];
