// palette.ts — 原版调色盘系统 (MAIN.EXE seg0:98fe..9a4c, 0FEA 段 1975a..197f6, 1b1d2)
import type { Screen } from "./screen.ts";
import type { Sys } from "./sys.ts";

// DS 地址 -> 名称 (用途由调用点推定, 见 docs/RE_NOTES.md 第 10 节)
export const PALETTE_ADDR = {
  default: 0x8c36,   // 目标调色盘初值
  unused8c66: 0x8c66,
  battle: 0x9c76,    // 海战 (0a899 移动 / 0abef 白刃战 / 0b61f 待命·撤退)
  heroSelect: 0xa2ac, // 主角选择画面 (GRAPH2.DAT #1 + 头像, 颜色 8..15 另有循环动画 DS:a32c)
  night: 0xa4ac,     // 时段 0 (时刻 0-11, 60-71)
  dawn: 0xa4dc,      // 时段 1 (12-23)
  day: 0xa50c,       // 时段 2 (24-47)
  dusk: 0xa53c,      // 时段 3 (48-59)
  overcast: 0xa56c,  // 海上天候码 3
  chart: 0xa700,     // 航海图 / 经纬度测量 (GRAPH.DAT #25, #2/#3)
  ships: 0xa730,     // 舰队/舰船情报、造船厂、保管、水手配置、战利品
} as const;

// DS:a4a4 时段表: index = 时刻 [0535] / 12
export const TIME_TABLE = [0, 1, 2, 2, 3, 0] as const;
const TIME_PALETTES = ["night", "dawn", "day", "dusk", "overcast"] as const;   // a4ac + 0x30*n

export type PaletteTables = Record<string, Uint8Array>;

export interface PaletteCycleState {
  frames: number[][];
  speed: number;
  count: number;
  frame: number;
}

export interface PaletteJsonEntry {
  imageOffset: number;
  raw: number[];
}

export interface PaletteJsonFile {
  palettes: PaletteJsonEntry[];
}

export class Palette {
  scr: Screen;
  sys: Sys;
  T: PaletteTables;
  cur: Uint8Array;
  target: Uint8Array;
  ending = 0;      // [03ea]
  invert = 0;      // [c2d6]
  fadeState = 0;   // DS:a4aa
  onStep: ((cur: Uint8Array) => void) | null = null;
  cycle: PaletteCycleState | null = null;
  cycleTimer: ReturnType<typeof setInterval> | null = null;

  // scr: Screen (有 setPaletteRaw), sys: Sys (waitTicks), tables: {name: raw[48]}
  constructor(scr: Screen, sys: Sys, tables: PaletteTables) {
    this.scr = scr;
    this.sys = sys;
    this.T = tables;
    this.cur = new Uint8Array(48);
    this.target = Uint8Array.from(tables.default);
    this.scr.setTargetPaletteRaw?.(this.target);
  }

  table(name: string): Uint8Array { return this.T[name]; }

  setTarget(raw: Uint8Array | ArrayLike<number>): void {
    const slice = raw instanceof Uint8Array ? raw.subarray(0, 48) : Array.prototype.slice.call(raw, 0, 48);
    this.target.set(slice);
    this.scr.setTargetPaletteRaw?.(this.target);
  }   // 98fe

  // 160a 写一色到 DAC (以 Screen 的 4bit 原始格式保存)
  writeDAC(): void {
    if (!this.invert) { this.scr.setPaletteRaw(this.cur); return; }
    const inv = this.cur.map(v => 15 - v);
    this.scr.setPaletteRaw(inv);
  }

  // 9918 一步; 返回是否有变化
  fadeStepSync(raw: Uint8Array): number {
    let changed = 0;
    for (let i = 0; i < 48; i++) {
      const t = raw[i];
      if (this.cur[i] !== t) { changed = 1; if (this.cur[i] > t) this.cur[i]--; else this.cur[i]++; }
    }
    if (!changed) return 0;
    this.writeDAC();
    this.onStep?.(this.cur);
    return 1;
  }

  async fadeStep(raw: Uint8Array): Promise<number> {
    const changed = this.fadeStepSync(raw);
    if (!changed) return 0;
    await this.sys.waitTicks(1);
    return 1;
  }

  async fadeStepTarget(): Promise<number> { return this.fadeStep(this.target); }                      // 99c5
  async fadeTo(raw: Uint8Array): Promise<void> { if (this.ending) return; while (await this.fadeStep(raw)); }    // 99ce
  async fadeToTarget(): Promise<void> { return this.fadeTo(this.target); }                           // 99e8
  async fadeBlack(): Promise<void> { return this.fadeTo(new Uint8Array(48)); }                      // 99f2

  // ---------------- 调色盘循环 (seg0:16ee 安装 INT 1Ch 处理 seg0:3f44, seg0:1743 移除) ----------------
  startCycle(frames: number[][], speed: number): void {                                              // 16ee
    if (this.cycle) return;                                                                        // [cs:16ed] 已安装
    this.cycle = { frames, speed, count: speed, frame: 0 };
    if (!this.sys.timer.virtual && typeof setInterval === "function") {
      this.cycleTimer = setInterval(() => this.cycleTick(), 1000 / 18.2065);
    }
  }

  stopCycle(): void {                                                                              // 1743
    if (this.cycleTimer) clearInterval(this.cycleTimer);
    this.cycle = null;
    this.cycleTimer = null;
  }

  cycleTick(): void {                                                                              // 3f44
    const c = this.cycle;
    if (!c) return;
    if (c.count) { c.count--; return; }
    c.count = c.speed;
    c.frame = (c.frame + 1) % c.frames.length;
    this.scr.setPaletteRaw(Palette.wordsToRaw(c.frames[c.frame]), 8, 8);
  }

  static wordsToRaw(ws: number[]): Uint8Array {
    const raw = new Uint8Array(ws.length * 3);
    ws.forEach((w, i) => { raw[i * 3] = w & 15; raw[i * 3 + 1] = (w >> 4) & 15; raw[i * 3 + 2] = (w >> 8) & 15; });
    return raw;
  }

  // 9a10 保留前 8 色 (取目标), 后 8 色淡到黑; 并把淡出前的目前调色盘存到 out
  async fadeUpperBlack(out?: Uint8Array | null): Promise<void> {
    if (out) out.set(this.cur);
    const t = Uint8Array.from(this.target);
    t.fill(0, 24);
    return this.fadeTo(t);
  }

  // ---------------- 时段 / 天候 (0FEA 段) ----------------
  static timeSlot(time: number): number { return TIME_TABLE[Math.floor((time & 0xff) / 12)] ?? 0; }

  // 1976e 依时刻/位置/天候选目标调色盘. atSea: [0cae]==ff; weather: [0cb3]&15
  selectTimePalette(time: number, atSea: boolean | number, weather: number): string {
    let name: string;
    if (this.invert) name = "day";
    else {
      const w = atSea ? weather & 15 : 0;
      if (w === 1) name = "night";
      else if (w === 3) name = "overcast";
      else name = TIME_PALETTES[Palette.timeSlot(time)];
    }
    this.setTarget(this.T[name]);
    this.scr.setAtmosphere?.({ mode: name, weather: weather & 15, atSea: !!atSea });
    return name;
  }

  // 197b4 到了特定时刻就换目标调色盘并返回 1
  timeTransition(time: number): number {
    if (this.invert) return 0;
    const nameMap: Record<number, string> = { 12: "dawn", 24: "day", 48: "dusk", 60: "night" };
    const name = nameMap[time & 0xff];
    if (!name) return 0;
    this.setTarget(this.T[name]);
    this.scr.setAtmosphere?.({ mode: name });
    return 1;
  }

  // 1b1d2 开头的渐变状态机 (每次时间推进调用一次); weather: [0cb3]
  async tickFade(time: number, weather: number): Promise<void> {
    switch (this.fadeState) {
      case 0: if (!(weather & 15)) this.fadeState = this.timeTransition(time); break;
      case 1: this.fadeState = await this.fadeStepTarget(); break;
      case 2: this.fadeState = 0; await this.fadeToTarget(); break;
    }
  }
}

// palettes.json -> {name: Uint8Array(48)}
export function paletteTables(json: PaletteJsonFile): PaletteTables {
  const byAddr = new Map(json.palettes.map(p => [p.imageOffset - 0x38150, Uint8Array.from(p.raw)]));
  const out: PaletteTables = {};
  for (const [name, addr] of Object.entries(PALETTE_ADDR)) {
    const raw = byAddr.get(addr);
    if (raw) out[name] = raw;
  }
  return out;
}
