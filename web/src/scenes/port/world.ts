// scenes/port/world.ts — PortScene: 场景绘制、碰撞与 NPC 移动
// 这组方法由 port.ts 的 mixinMethods 挂到 PortScene.prototype 上； 方法里的 this 即 PortScene（ThisType）。
import type { PortScene } from "../port.ts";
import { P_VIEW, P_MAP_W, PORT_NPC_HIDDEN } from "./util.ts";

export const worldMethods = {

  // 夜间 (时刻 < 12 或 >= 60)
  night(): boolean {
    const t = this.time;
    return t < 12 || t >= 60;
  },

  // 依地区播放港口音乐
  portBgm(): void {
    const T = [0, 0, 0, 1, 2, 1, 1, 1, 1, 2, 3, 4, 4];
    const song = this.port! < 100 ? T[this.m.portEconomy(this.port!).priceRegion] + 10 : 15;
    this.c.bgm.playSong(song);
  },

  clearCache(): void { this.cache.fill(-1); },

  invalidate(k: number): void {
    for (const d of [0, 1, P_VIEW, P_VIEW + 1]) {
      if (k + d < this.cache.length) this.cache[k + d] = -1;
    }
  },

  drawFigure(x: number, y: number, _off: number): void {
    this.invalidate(y * P_VIEW + x);
  },

  drawHero(x: number, y: number, dir: number): void {
    this._lastDir = dir;
    this.phase ^= 0x280;
    this.drawFigure(x, y, dir * 0x500 + this.phase);
    this.invalidate(y * P_VIEW + x);
  },

  redraw(): void {
    this.ui.primitives.setDialog(null);
    this.ui.stage.clearOverlays();
    this.clearCache();
    this.drawHero(this.hx, this.hy, 2);
    if (this.port !== null) this.ui.stage.enterPort(this);
    this.c.scr.dirty = true;
  },

  // 罗盘指针方向 (needle) 由 world_hud 显示
  compass(dir: number): void {
    if (this.needle === dir) return;
    this.needle = dir;
  },

  panels(): void {
  },

  async interior(_k: number): Promise<void> {
    if (this.port === null) return;
    await this.ui.stage.enterPortInterior(this);
  },

  colonyChurch(): boolean { return this.port! < 100 && this.P.portLayouts.ports[this.port!].styleId === 2; },

  // ================= 行人 =================
  outOfView(x: number, y: number): boolean {
    return !(this.vx <= x && this.vx + P_VIEW - 1 > x && this.vy <= y && this.vy + P_VIEW - 1 > y);
  },

  blockedAt(i: number): number {
    const map = this.solidMap;
    if (!map || i < 0 || i + 1 >= map.length) return 1;
    return (map[i] | map[i + 1]) ? 1 : 0;
  },

  heroBlocked(): number {
    return this.blockedAt((this.hy + this.vy) * P_MAP_W + this.hx + this.vx + P_MAP_W);
  },

  collide(self: number, x: number, y: number): number {
    if (this.night()) return 0;
    for (let b = 0; b < 8; b++) {
      if (b === self) continue;
      const n = this.npc(b);
      if (n.x - 1 <= x && n.x + 1 >= x && n.y - 1 <= y && n.y + 1 >= y) return b > 3 && n.d === 2 ? 7 : b + 1;
    }
    if (self === -1) return 0;
    const hx = this.hx + this.vx;
    const hy = this.hy + this.vy;
    if (hx >= x - 1 && hx <= x + 1 && hy >= y - 1 && hy <= y + 1) return 1;
    return 0;
  },

  npcs(): void {
    if (this.night()) {
      this._needNpcClean = true;
      this.initNpcs();
      return;
    }
    if (this._needNpcClean) {
      this._needNpcClean = false;
      this.placeNpcsCleanly();
    }
    const rng = this.c.sys.rng;
    const frames = (this._npcFrames ??= [0, 0, 0, 0]);
    for (let i = 4; i < 8; i++) {
      const n = this.npc(i);
      if (this.outOfView(n.x, n.y)) {
        frames[i - 4] = (this.toggle ^ i) & 1;
        continue;
      }
      const f = rng.random(2);
      frames[i - 4] = f;
      const fr = f + (n.d + 12) * 2;
      this.drawFigure(n.x - this.vx, n.y - this.vy, fr * 0x280);
    }
    for (let i = 0; i < 4; i++) {
      const n = this.npc(i);
      if (n.x === PORT_NPC_HIDDEN || n.y === PORT_NPC_HIDDEN) continue;
      const canStep = (tx: number, ty: number): boolean => {
        const stayOnRoad = !this.groundMap || this.npcSafeSpot(tx, ty);
        return !this.collide(i, tx, ty) && tx >= 0 && ty >= 0 && tx < P_MAP_W - 2 && ty < P_MAP_W - 2 && !this.blockedAt((ty + 1) * P_MAP_W + tx) && stayOnRoad;
      };
      const stepDelta = (d: number): [number, number] => (d & 1 ? [d === 1 ? n.x + 1 : n.x - 1, n.y] : [n.x, d === 0 ? n.y - 1 : n.y + 1]);
      const dir = rng.random(10) === 0 ? rng.random(4) : n.d;
      let nd = n.d;
      if (rng.random(3) === 0) {
        const [x, y] = stepDelta(dir);
        if (canStep(x, y)) {
          const set = (i & 1) * 4 + dir + 4;
          if (!this.outOfView(x, y)) this.drawFigure(x - this.vx, y - this.vy, set * 0x500 + (((x + y) & 1) === 0 ? 0x280 : 0));
          this.setNpc(i, 0, x);
          this.setNpc(i, 1, y);
          nd = dir;
        } else {
          // 前方受阻时只挑选真正可通行的新方向（优先掉头），全堵死则保持原朝向，不再原地乱转
          const candidates = [dir ^ 2, (dir + 1) & 3, (dir + 3) & 3];
          const openDir = candidates.find(cd => {
            const [cx, cy] = stepDelta(cd);
            return canStep(cx, cy);
          });
          if (openDir !== undefined) nd = openDir;
          const set = (i & 1) * 4 + nd + 4;
          if (!this.outOfView(n.x, n.y)) this.drawFigure(n.x - this.vx, n.y - this.vy, set * 0x500 + (((n.x + n.y) % 2) === 0 ? 0x280 : 0));
        }
      } else {
        const set = (i & 1) * 4 + nd + 4;
        if (!this.outOfView(n.x, n.y)) this.drawFigure(n.x - this.vx, n.y - this.vy, set * 0x500 + (((n.x + n.y) % 2) === 0 ? 0x280 : 0));
      }
      this.setNpc(i, 2, nd);
    }
  },
} satisfies ThisType<PortScene>;

export type WorldMethods = typeof worldMethods;
