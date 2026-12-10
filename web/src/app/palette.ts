// palette.ts — 原版调色盘系统 (MAIN.EXE seg0:98fe..9a4c, 0FEA 段 1975a..197f6, 1b1d2)
// 现代画面只用它的亮度做全屏淡入淡出 (Screen.present 叠黑) 与昼夜 / 天候光照 (lightingMode)；
// 原版的调色盘循环 (seg0:16ee / 1743, 海战水面) 与反色 ([c2d6]) 只改 DOS 索引色, 已移除 (旧版见 legacy 分支)。
import type { Screen } from "./screen.ts";
import type { Sys } from "../platform/sys.ts";
import { PALETTE_RAW } from "../data/palette_data.ts";

// DS:a4a4 时段表: index = 时刻 [0535] / 12
export const TIME_TABLE = [0, 1, 2, 2, 3, 0] as const;
const TIME_PALETTES = ["night", "dawn", "day", "dusk", "overcast"] as const;   // a4ac + 0x30*n

export type PaletteTables = Record<string, Uint8Array>;

export class Palette {
  scr: Screen;
  sys: Sys;
  T: PaletteTables;
  cur: Uint8Array;
  target: Uint8Array;
  ending = 0;      // [03ea]
  fadeState = 0;   // DS:a4aa
  onStep: ((cur: Uint8Array) => void) | null = null;

  // scr: Screen (有 setPaletteRaw), sys: Sys (waitTicks), tables: {name: raw[48]}
  constructor(scr: Screen, sys: Sys, tables: PaletteTables) {
    this.scr = scr;
    this.sys = sys;
    this.T = tables;
    this.cur = new Uint8Array(48);
    this.target = Uint8Array.from(tables.default);
  }

  table(name: string): Uint8Array { return this.T[name]; }

  setTarget(raw: Uint8Array | ArrayLike<number>): void {
    const slice = raw instanceof Uint8Array ? raw.subarray(0, 48) : Array.prototype.slice.call(raw, 0, 48);
    this.target.set(slice);
  }   // 98fe

  // 160a 写一色到 DAC (以 Screen 的 4bit 原始格式保存)
  writeDAC(): void {
    this.scr.setPaletteRaw(this.cur);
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

  // ---------------- 时段 / 天候 (0FEA 段) ----------------
  static timeSlot(time: number): number { return TIME_TABLE[Math.floor((time & 0xff) / 12)] ?? 0; }

  // 1976e 依时刻/位置/天候选目标调色盘. atSea: [0cae]==ff; weather: [0cb3]&15
  selectTimePalette(time: number, atSea: boolean | number, weather: number): string {
    const w = atSea ? weather & 15 : 0;
    const name = w === 1 ? "night" : w === 3 ? "overcast" : TIME_PALETTES[Palette.timeSlot(time)];
    this.setTarget(this.T[name]);
    this.scr.setLightingMode?.(name);
    return name;
  }

  // 197b4 到了特定时刻就换目标调色盘并返回 1
  timeTransition(time: number): number {
    const nameMap: Record<number, string> = { 12: "dawn", 24: "day", 48: "dusk", 60: "night" };
    const name = nameMap[time & 0xff];
    if (!name) return 0;
    this.setTarget(this.T[name]);
    this.scr.setLightingMode?.(name);
    return 1;
  }

}

// Each consumer gets its own writable palette bytes.
export function paletteTables(): PaletteTables {
  return Object.fromEntries(Object.entries(PALETTE_RAW).map(([name, raw]) => [name, Uint8Array.from(raw)]));
}
