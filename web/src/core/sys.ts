// sys.ts — 现代底层服务: 随机数 / 原生计时器 (支持倍速与暂停) / 键盘 / 鼠标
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
  present: boolean;
  hotspot: number;
  visible: number;
  shape: number;
  vx?: number;
  vy?: number;
  mdx?: number;
  mdy?: number;
  dragActive?: boolean;
  lastClick?: { vx: number; vy: number; t: number } | null;
}

export interface HeldDirEntry {
  code: string;
  key: number;
}

export interface SysOptions {
  virtual?: boolean;
  poll?: (() => Promise<void>) | null;
}

// seg0:4d92 rand(): 32 比特 LCG, state = state*0x41C64E6D + 0x3039, 返回 (state>>16)&0x7fff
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
  0x3b: 0x16, 0x3c: 0x14, 0x3d: 0x02, 0x3e: 0x19,
  0x48: 0x1e, 0x49: 0x3f, 0x4b: 0x1d, 0x4d: 0x1c, 0x50: 0x1f, 0x51: 0x3e, 0x53: 0x7f,
};

const nowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

export class Timer {
  virtual: boolean;
  getScale: () => number;
  count = 0;
  remMs = 0;
  lastMs = 0;

  constructor(virtual = false, getScale: () => number = () => 1, private readonly clock = nowMs) {
    this.virtual = virtual;
    this.getScale = getScale;
  }
  set(n: number): void {
    this.count = n & 0xffff;
    this.remMs = this.count * TICK_MS;
    this.lastMs = this.clock();
  }
  get(): number {
    if (this.virtual) { if (this.count) this.count--; return this.count; }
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
  mouse: SysMouseState = { x: 320, y: 240, buttons: 0, present: true, hotspot: 0, visible: 0, shape: 0x2570 };
  speed = 2;                      // 环境设置「显示速度」
  _frameWaiters: Array<() => void> = [];
  _frameDriverActive = false;
  lastFrameMs: number;
  private frameWallMs: number | null = null;
  poll: () => Promise<void>;
  onIO: ((sys: Sys) => void) | null = null;
  _battleViewport?: BattleViewportRect | null;
  _touchSelectMode?: boolean;
  mickeyRatio?: [number, number];

  constructor({ virtual = false, poll = null }: SysOptions = {}) {
    this.rng = new Rng();
    this.lastFrameMs = nowMs();
    this.timer = new Timer(virtual, () => this.timeScale, () => this._frameDriverActive ? this.lastFrameMs : nowMs());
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
        case 0x1e: case 0x38: case 0x77: case 0x57: dy -= 1; break;
        case 0x1f: case 0x32: case 0x73: case 0x53: dy += 1; break;
        case 0x1d: case 0x34: case 0x61: case 0x41: dx -= 1; break;
        case 0x1c: case 0x36: case 0x64: case 0x44: dx += 1; break;
        case 0x37: dx -= 1; dy -= 1; break;
        case 0x39: dx += 1; dy -= 1; break;
        case 0x31: dx -= 1; dy += 1; break;
        case 0x33: dx += 1; dy += 1; break;
      }
    }
    return dx === 0 && dy === 0 ? null : { dx, dy };
  }
  // ---- 键盘 ----
  kbhit(): boolean { this.onIO?.(this); return this.keybuf.length > 0; }
  readRaw(): number { const w = this.keybuf.shift() ?? 0; const al = w & 0xff; return al ? al : 0x100 | (w >> 8); }
  flush(): void { while (this.kbhit()) this.readRaw(); }
  translate(): number {
    const v = this.readRaw();
    if (v >= 0x100) { const m = SCAN_MAP[v & 0xff]; return m ?? 0xff; }
    return v === 0x20 ? 0x0d : v;
  }
  getKey(): number { const k = this.translate(); this.flush(); return k & 0xff; }
  // ---- 鼠标 ----
  mouseLeft(): number { if (!this.mouse.present) return 0; this.onIO?.(this); return this.mouse.buttons & 1 ? 1 : 0; }
  mouseRight(): number { if (!this.mouse.present) return 0; this.onIO?.(this); return this.mouse.buttons & 2 ? 1 : 0; }
  mouseAny(): number { return this.mouseLeft() || this.mouseRight() ? 1 : 0; }
  mouseEvent(): number { return 0x80 | this.mouseLeft() | (this.mouseRight() << 1); }
  mousePos(): { x: number; y: number } {
    if (!this.mouse.present) return { x: 0, y: 0 };
    this.onIO?.(this);
    return { x: this.mouse.x + this.mouse.hotspot, y: this.mouse.y + this.mouse.hotspot - 0x28 };
  }
  mickeys(): { h: number; v: number } {
    const m = this.mouse, r = { h: (m.mdx ?? 0) | 0, v: (m.mdy ?? 0) | 0 };
    m.mdx = 0; m.mdy = 0;
    return r;
  }
  setMousePos(x: number, y: number): void { this.mouse.x = x - this.mouse.hotspot; this.mouse.y = y + 0x28 - this.mouse.hotspot; }
  setCursorShape(off: number): void { this.mouse.shape = off; this.mouse.hotspot = off === 0x2840 ? 0x10 : 0; }
  mouseShow(): void {
    if (!this.mouse.present) return;
    const old = this.mouse.visible;
    this.mouse.visible = (old + 1) & 0xff;
    if (old === 0) this.onIO?.(this);
  }
  mouseHide(): void { if (!this.mouse.present) return; this.mouse.visible = (this.mouse.visible - 1) & 0xff; }
  // ---- 计时 ----
  async waitTicks(n: number): Promise<void> { this.timer.set(n); while (this.timer.get()) await this.poll(); }
  async waitTenths(n: number): Promise<void> { return this.waitTicks(6 * n); }
  async waitSpeed(n: number): Promise<void> { return this.waitTenths((this.speed * n * 2) & 0xffff); }
  async waitOrKey(n: number): Promise<number> {
    this.timer.set(n);
    for (;;) {
      if (!this.timer.get()) return 0;
      if (this.kbhit()) { const k = this.getKey(); if (k === 0x0d || k === 0x1b || k === 0x30) return 1; }
      if (this.mouseAny()) return 1;
      await this.poll();
    }
  }
  async waitOrKeyTenths(n: number): Promise<number> { return this.waitOrKey(6 * n); }
}
