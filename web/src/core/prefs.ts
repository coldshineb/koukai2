// core/prefs.ts — 跨存档全局用户偏好与复刻扩展开关 (保存于原生配置目录 uw2_prefs_v1.json 与 localStorage "uw2.prefs.v1")
// 规则扩展项多数默认关闭，以保持与原版 DOS 差分行为一致；海盗追踪与委任航线等体验修复默认开启，可随时在设置中关闭还原原版行为。
import { GameConst } from "../model/flags.ts";
import { readNativePrefsSync, writeNativePrefs } from "../save/storage_bridge.ts";

export type BgmPackId = "ps1" | "cd30";
export type UiScalePref = "auto" | "1" | "1.25" | "1.5" | "1.75" | "2";

export interface UserPrefs {
  bgmPack: BgmPackId;
  uiScale: UiScalePref;
  unlock1552: boolean;
  unlockCashCap: boolean;
  fixItemShopNight: boolean;
  fixPalaceHeroCaptain: boolean;
  fixScoutSpeedArgs: boolean;
  fixPirateChase: boolean;
  fixDelegateRoute: boolean;
  fixSupplyMorale: boolean;
  unlockTradeLogCap: boolean;
  expeditionConsole: boolean;
  autoCheckUpdate: boolean;
  keepTabAlive: boolean;
  ignoredNightlySha: string;
}

export const PREFS_STORAGE_KEY = "uw2.prefs.v1";

export const DEFAULT_PREFS: Readonly<UserPrefs> = Object.freeze({
  bgmPack: "ps1",
  uiScale: "auto",
  unlock1552: false,
  unlockCashCap: false,
  fixItemShopNight: false,
  fixPalaceHeroCaptain: false,
  fixScoutSpeedArgs: false,
  fixPirateChase: true,
  fixDelegateRoute: true,
  fixSupplyMorale: true,
  unlockTradeLogCap: false,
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
    out.unlock1552 = Boolean(parsed.unlock1552);
    out.unlockCashCap = Boolean(parsed.unlockCashCap);
    out.fixItemShopNight = Boolean(parsed.fixItemShopNight);
    out.fixPalaceHeroCaptain = Boolean(parsed.fixPalaceHeroCaptain);
    out.fixScoutSpeedArgs = Boolean(parsed.fixScoutSpeedArgs);
    if (parsed.fixPirateChase !== undefined) out.fixPirateChase = Boolean(parsed.fixPirateChase);
    if (parsed.fixDelegateRoute !== undefined) out.fixDelegateRoute = Boolean(parsed.fixDelegateRoute);
    if (parsed.fixSupplyMorale !== undefined) out.fixSupplyMorale = Boolean(parsed.fixSupplyMorale);
    out.unlockTradeLogCap = Boolean(parsed.unlockTradeLogCap);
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
  const json = JSON.stringify(prefs);
  writeNativePrefs(json);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, json);
  } catch {
    // 忽略容量限制等写入错误
  }
}

/** 取得当前规则下的现金硬上限：默认 6 亿，开启 unlockCashCap 时放宽至 20 亿 (有符号 i32 安全范围) */
export function getCashCap(ctx: { prefs?: Partial<UserPrefs> } | null | undefined): number {
  return ctx?.prefs?.unlockCashCap ? GameConst.MAX_CASH_UNLOCKED : GameConst.MAX_CASH;
}

/** 将现金变动钳位到 [0, getCashCap(ctx)]（使用浮点加法避免 i32 位运算提前溢出） */
export function addCashClamped(curCash: number, delta: number, ctx: { prefs?: Partial<UserPrefs> } | null | undefined): number {
  const cap = getCashCap(ctx);
  const next = curCash + delta;
  return next > cap ? cap : next | 0;
}

export interface RuleToggleMeta {
  key: Exclude<keyof UserPrefs, "bgmPack" | "uiScale" | "expeditionConsole" | "autoCheckUpdate" | "keepTabAlive" | "ignoredNightlySha">;
  label: string;
  hint: string;
}

export const RULE_TOGGLES: readonly RuleToggleMeta[] = [
  {
    key: "unlock1552",
    label: "解除 1552 年结档",
    hint: "跨越 1552 年底继续航海",
  },
  {
    key: "unlockCashCap",
    label: "放宽现金硬上限",
    hint: "随身现金上限由 6 亿提升至 20 亿",
  },
  {
    key: "fixItemShopNight",
    label: "修复道具店夜市问候",
    hint: "仅在凌晨 2:00–3:00 触发夜市问候",
  },
  {
    key: "fixPalaceHeroCaptain",
    label: "修复王宫援船船长判定",
    hint: "王宫援船正确计入主角可用船长",
  },
  {
    key: "fixScoutSpeedArgs",
    label: "修复侦察船速参数顺序",
    hint: "修正侦察船速的风向与海流参数传反",
  },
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
  {
    key: "unlockTradeLogCap",
    label: "解锁航海日志上限",
    hint: "取消 48 笔覆盖限制，保留全部日志",
  },
];
