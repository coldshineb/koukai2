// core/prefs.ts — 跨存档全局用户偏好与复刻扩展开关 (保存于原生配置目录 uw2_prefs_v1.json 与 localStorage "uw2.prefs.v1")
// 规则扩展项多数默认关闭，以保持与原版 DOS 差分行为一致；海盗追踪与委任航线等体验修复默认开启，可随时在设置中关闭还原原版行为。
import { GameConst } from "../model/flags.ts";
import { readNativePrefsSync, writeNativePrefs } from "../save/storage_bridge.ts";

export type BgmPackId = "ps1" | "cd30";

export interface UserPrefs {
  bgmPack: BgmPackId;
  hdPortTextures: boolean;
  hdPortraits: boolean;
  unlock1552: boolean;
  unlockCashCap: boolean;
  fixItemShopNight: boolean;
  fixPalaceHeroCaptain: boolean;
  fixScoutSpeedArgs: boolean;
  fixPirateChase: boolean;
  fixDelegateRoute: boolean;
  unlockTradeLogCap: boolean;
  smoothPortMove: boolean;
  smoothSeaMove: boolean;
  smoothCamera: boolean;
  expeditionConsole: boolean;
  autoCheckUpdate: boolean;
  keepTabAlive: boolean;
  ignoredNightlySha: string;
}

export const PREFS_STORAGE_KEY = "uw2.prefs.v1";

export const DEFAULT_PREFS: Readonly<UserPrefs> = Object.freeze({
  bgmPack: "ps1",
  hdPortTextures: true,
  hdPortraits: true,
  unlock1552: false,
  unlockCashCap: false,
  fixItemShopNight: false,
  fixPalaceHeroCaptain: false,
  fixScoutSpeedArgs: false,
  fixPirateChase: true,
  fixDelegateRoute: true,
  unlockTradeLogCap: false,
  smoothPortMove: true,
  smoothSeaMove: false,
  smoothCamera: false,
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
    const parsed = JSON.parse(raw) as Partial<UserPrefs> & { smoothMove?: boolean };
    if (parsed.bgmPack === "ps1" || parsed.bgmPack === "cd30") out.bgmPack = parsed.bgmPack;
    if (parsed.hdPortTextures !== undefined) out.hdPortTextures = Boolean(parsed.hdPortTextures);
    if (parsed.hdPortraits !== undefined) out.hdPortraits = Boolean(parsed.hdPortraits);
    out.unlock1552 = Boolean(parsed.unlock1552);
    out.unlockCashCap = Boolean(parsed.unlockCashCap);
    out.fixItemShopNight = Boolean(parsed.fixItemShopNight);
    out.fixPalaceHeroCaptain = Boolean(parsed.fixPalaceHeroCaptain);
    out.fixScoutSpeedArgs = Boolean(parsed.fixScoutSpeedArgs);
    if (parsed.fixPirateChase !== undefined) out.fixPirateChase = Boolean(parsed.fixPirateChase);
    if (parsed.fixDelegateRoute !== undefined) out.fixDelegateRoute = Boolean(parsed.fixDelegateRoute);
    out.unlockTradeLogCap = Boolean(parsed.unlockTradeLogCap);
    if (parsed.smoothPortMove !== undefined) out.smoothPortMove = Boolean(parsed.smoothPortMove);
    if (parsed.smoothSeaMove !== undefined) out.smoothSeaMove = Boolean(parsed.smoothSeaMove);
    else if (parsed.smoothMove !== undefined) out.smoothSeaMove = Boolean(parsed.smoothMove);
    out.smoothCamera = Boolean(parsed.smoothCamera);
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
  key: Exclude<keyof UserPrefs, "bgmPack" | "hdPortTextures" | "hdPortraits" | "expeditionConsole" | "autoCheckUpdate" | "keepTabAlive" | "ignoredNightlySha">;
  label: string;
  hint: string;
}

export const RULE_TOGGLES: readonly RuleToggleMeta[] = [
  {
    key: "unlock1552",
    label: "解除 1552 年结档",
    hint: "跨越 1552 年底时不触发强制退休结局，可继续无限年航海",
  },
  {
    key: "unlockCashCap",
    label: "放宽现金硬上限",
    hint: "将随身现金上限由 6 亿提升至 20 亿金币",
  },
  {
    key: "fixItemShopNight",
    label: "修复道具店夜市问候",
    hint: "改为在真实夜市营业时段 (凌晨 2:00–3:00) 触发特殊夜市问候",
  },
  {
    key: "fixPalaceHeroCaptain",
    label: "修复王宫援船船长判定",
    hint: "不再因空船位初值 0 误判约翰已任船长，使王宫援助船计入其可用船长",
  },
  {
    key: "fixScoutSpeedArgs",
    label: "修复侦察船速参数顺序",
    hint: "纠正侦察情报计算船速时风向/风力与海流方向/强度传反的原版缺陷",
  },
  {
    key: "fixPirateChase",
    label: "优化海盗追踪与脱战机制",
    hint: "防止海盗在主角停港期间蹲守港外；撤离/休战/投降一次即解除追踪并获得脱战免疫缓冲，消除连脱数次与脱战秒重进（默认开启）",
  },
  {
    key: "fixDelegateRoute",
    label: "优化委任起航与靠港路线",
    hint: "避免委任起航先朝反方向绕远，并在进入目的海域后就近择泊位直接靠港，消除走过头再折返（默认开启）",
  },
  {
    key: "unlockTradeLogCap",
    label: "解锁航海日志上限",
    hint: "取消原版 48 笔环形覆盖限制，保留全部历史航海日志并随现代存档保存",
  },
];

export const EXPERIMENTAL_TOGGLES: readonly RuleToggleMeta[] = [
  {
    key: "smoothPortMove",
    label: "港内角色平滑移动",
    hint: "港口内主角与 NPC 步行采用 60fps 连续插值移动（默认开启）",
  },
  {
    key: "smoothSeaMove",
    label: "海上船只平滑航行",
    hint: "海上舰队航行改为 60fps 连续插值移动（默认关闭，使用原版逐格移动）",
  },
  {
    key: "smoothCamera",
    label: "摄像机平滑跟随",
    hint: "港口与海面镜头移动加入缓动跟随（默认使用原版即时居中）",
  },
];
