// platform/sys.ts — 现代底层服务: 随机数 / 原生计时器 (支持倍速与暂停) / 键盘 / 鼠标
import { Key, MouseCode, KeyDir, isCancelKey, keyDir } from "./keys.ts";
export const PIT_HZ = 1193181.67;
export const TICK_HZ = PIT_HZ / 4096 * 0x35 / 256;   // 60.309 Hz
export const TICK_MS = 1000 / TICK_HZ;                 // 16.581 ms

export interface BattleViewportRect {
  x: number;
  y: number;
  w: number;
  h: number;
  coreX?: number;
  coreY?: number;
  coreW?: number;
  coreH?: number;
  srcW: number;
  srcH: number;
}

export interface SysMouseState {
  x: number;
  y: number;
  buttons: number;
  vx?: number;
  vy?: number;
  dragActive?: boolean;
  lastClick?: { vx: number; vy: number; t: number } | null;
}

export interface HeldDirEntry {
  code: string;
  key: number;
}

export interface SysOptions {
  poll?: (() => Promise<void>) | null;
}

// rand(): 32 比特 LCG, state = state*0x41C64E6D + 0x3039, 返回 (state>>16)&0x7fff
export class Rng {
  state: number;

  constructor(seed = 0) { this.state = seed >>> 0; }
  seed(v: number): void { this.state = v & 0xffff; }
  rand(): number {
    this.state = (Math.imul(this.state, 0x41c64e6d) + 0x3039) >>> 0;
    return (this.state >>> 16) & 0x7fff;
  }
  random(n: number): number { const r = this.rand(); return n ? r % n : 0; }
}

// 功能键/方向键扫描码 -> 游戏内码
const SCAN_MAP: Record<number, number> = {
  0x3b: Key.F1, 0x3c: Key.F2, 0x3d: Key.F3, 0x3e: Key.F4,
  0x48: Key.UP, 0x49: Key.PAGE_UP, 0x4b: Key.LEFT, 0x4d: Key.RIGHT, 0x50: Key.DOWN, 0x51: Key.PAGE_DOWN, 0x53: Key.DELETE,
};

const nowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export class Timer {
  getScale: () => number;
  count = 0;
  remMs = 0;
  lastMs = 0;

  constructor(getScale: () => number = () => 1, private readonly clock = nowMs) {
    this.getScale = getScale;
  }
  set(n: number): void {
    this.count = n & 0xffff;
    this.remMs = this.count * TICK_MS;
    this.lastMs = this.clock();
  }
  get(): number {
    const t = this.clock(), dt = Math.max(0, Math.min(200, t - this.lastMs));
    this.lastMs = t;
    const scale = this.getScale();
    if (scale > 0 && this.remMs > 0) this.remMs = Math.max(0, this.remMs - dt * scale);
    this.count = Math.ceil(this.remMs / TICK_MS);
    return this.count;
  }
}

function yieldFrame(): Promise<void> {
  if (typeof requestAnimationFrame === "function") {
    return new Promise<void>(r => requestAnimationFrame(() => r()));
  }
  return new Promise<void>(r => setTimeout(r, 16));
}

export class Sys {
  rng: Rng;
  timeScale = 1;                  // 现代倍速: 0 = 暂停, 1 = 1x, 2 = 2x, 4 = 4x
  timer: Timer;
  keybuf: number[] = [];
  heldDirs: HeldDirEntry[] = [];
  /** x / y 是海战视口内的逻辑坐标（视口外为 -1），vx / vy 是画布视口坐标 */
  mouse: SysMouseState = { x: -1, y: -1, buttons: 0 };
  speed = 2;                      // 环境设置「显示速度」
  _frameWaiters: Array<() => void> = [];
  _frameDriverActive = false;
  lastFrameMs: number;
  private frameWallMs: number | null = null;
  poll: () => Promise<void>;
  _battleViewport?: BattleViewportRect | null;
  _touchSelectMode?: boolean;

  constructor({ poll = null }: SysOptions = {}) {
    this.rng = new Rng();
    this.lastFrameMs = nowMs();
    this.timer = new Timer(() => this.timeScale, () => this._frameDriverActive ? this.lastFrameMs : nowMs());
    this.poll = poll || (() => (
      this._frameDriverActive
        ? new Promise<void>(r => this._frameWaiters.push(r))
        : yieldFrame()
    ));
  }
  resetFrameTime(): void { this.frameWallMs = null; }
  /** Only time delivered by the active frame source is admitted. Never replay a suspended tab's backlog. */
  advanceFrame(wallMs: number): boolean {
    const dt = this.frameWallMs === null ? 0 : Math.max(0, Math.min(80, wallMs - this.frameWallMs));
    this.frameWallMs = wallMs;
    return this.flushFrameWaiters(this.lastFrameMs + dt);
  }
  flushFrameWaiters(ts = nowMs()): boolean {
    this.lastFrameMs = ts;
    if (this._frameWaiters.length === 0) return false;
    const waiters = this._frameWaiters.splice(0);
    for (let i = 0; i < waiters.length; i++) waiters[i]();
    return true;
  }
  // ---- 浏览器事件输入 ----
  pushKey(scan: number, ascii: number): void { if (this.keybuf.length < 15) this.keybuf.push((scan << 8) | ascii); }
  setDirHeld(code: string, key: number, down: boolean): void {
    this.heldDirs = this.heldDirs.filter(entry => entry.code !== code);
    if (down && key) this.heldDirs.push({ code, key });
  }
  clearHeldDirs(): void { this.heldDirs.length = 0; }
  heldDirKey(): number { return this.heldDirs.length ? this.heldDirs[this.heldDirs.length - 1].key : 0; }
  heldDirVector(): { dx: number; dy: number } | null {
    if (!this.heldDirs.length) return null;
    let dx = 0;
    let dy = 0;
    for (const entry of this.heldDirs) {
      switch (entry.key) {
        case Key.NUM7: dx -= 1; dy -= 1; break;
        case Key.NUM9: dx += 1; dy -= 1; break;
        case Key.NUM1: dx -= 1; dy += 1; break;
        case Key.NUM3: dx += 1; dy += 1; break;
        default: {
          const d = keyDir(entry.key);
          if (d === KeyDir.UP) dy -= 1; else if (d === KeyDir.DOWN) dy += 1;
          else if (d === KeyDir.LEFT) dx -= 1; else if (d === KeyDir.RIGHT) dx += 1;
        }
      }
    }
    return dx === 0 && dy === 0 ? null : { dx, dy };
  }
  // ---- 键盘 ----
  kbhit(): boolean { return this.keybuf.length > 0; }
  readRaw(): number { const w = this.keybuf.shift() ?? 0; const ascii = w & 0xff; return ascii ? ascii : 0x100 | (w >> 8); }
  flush(): void { while (this.kbhit()) this.readRaw(); }
  translate(): number {
    const v = this.readRaw();
    if (v >= 0x100) { const m = SCAN_MAP[v & 0xff]; return m ?? Key.UNKNOWN; }
    return v === 0x20 ? Key.ENTER : v;   // 空格当回车
  }
  getKey(): number { const k = this.translate(); this.flush(); return k & 0xff; }
  // ---- 鼠标 ----
  mouseLeft(): number { return this.mouse.buttons & 1 ? 1 : 0; }
  mouseRight(): number { return this.mouse.buttons & 2 ? 1 : 0; }
  mouseAny(): number { return this.mouseLeft() || this.mouseRight() ? 1 : 0; }
  mouseEvent(): number { return MouseCode.NONE | this.mouseLeft() | (this.mouseRight() << 1); }
  mousePos(): { x: number; y: number } {
    return { x: this.mouse.x, y: this.mouse.y };
  }
  // ---- 计时 ----
  async waitTicks(n: number): Promise<void> { this.timer.set(n); while (this.timer.get()) await this.poll(); }
  async waitTenths(n: number): Promise<void> { return this.waitTicks(6 * n); }
  async waitOrKey(n: number): Promise<number> {
    this.timer.set(n);
    for (;;) {
      if (!this.timer.get()) return 0;
      if (this.kbhit()) { const k = this.getKey(); if (k === Key.ENTER || isCancelKey(k)) return 1; }
      if (this.mouseAny()) return 1;
      await this.poll();
    }
  }
  async waitOrKeyTenths(n: number): Promise<number> { return this.waitOrKey(6 * n); }
}
