// scenes/portmove.ts — 港内移动: **非原版的扩充功能（仿《大航海时代外传》）**
import type { GameContext } from "../ports/context.ts";
import type { PortScene } from "./port.ts";
import { P_MAP_W, P_VIEW_MAX, PORT_NPC_HIDDEN } from "./port/util.ts";

const PM_W = 96;
const PM_LAST = P_MAP_W - 2;
const pmClamp = (v: number): number => (v < 0 ? 0 : v > P_VIEW_MAX ? P_VIEW_MAX : v);

export class PortMove {
  static enabled(ctx: GameContext): boolean { return !!ctx.portMove; }
  static label(): string { return "港内移动"; }

  static present(p: PortScene, k: number): boolean {
    const x = p.entrance(k)[0];
    const y = p.entrance(k)[1];
    return !(x === 0 && y === 0) && !(x === PORT_NPC_HIDDEN && y === PORT_NPC_HIDDEN) && x <= PM_LAST && y <= PM_LAST;
  }

  static walkable(p: PortScene, x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x <= PM_LAST && y <= PM_LAST && !p.blockedAt((y + 1) * PM_W + x);
  }

  // 卫兵: 站立行人 4..7 中 6172 会返回 7 的 (种类 2); 夜间 6172 不判断碰撞 → 没有卫兵
  static guards(p: PortScene): Array<{ x: number; y: number; d: number }> {
    const g: Array<{ x: number; y: number; d: number }> = [];
    if (p.night()) return g;
    for (let b = 4; b < 8; b++) {
      const n = p.npc(b);
      if (n.d === 2 && n.x !== PORT_NPC_HIDDEN) g.push(n);
    }
    return g;
  }

  // 能否从主角目前位置走到入口 k (4 方向 BFS; 主角每步只走上下左右一格, 被挡住时也只横移一格)
  static reachable(p: PortScene, k: number): boolean {
    const G = PortMove.guards(p);
    const tx = p.entrance(k)[0];
    const rawTy = p.entrance(k)[1];
    const ty = p.doorEntryY ? p.doorEntryY(rawTy) : rawTy;
    const nearGuard = (x: number, y: number): boolean => G.some(n => n.x - 1 <= x && n.x + 1 >= x && n.y - 1 <= y && n.y + 1 >= y);
    const openDoor = new Set<number>();
    for (let j = 0; j < 12; j++) {
      if (j !== k && PortMove.present(p, j) && p.isOpen(j)) {
        const oy = p.doorEntryY ? p.doorEntryY(p.entrance(j)[1]) : p.entrance(j)[1];
        openDoor.add(oy * PM_W + p.entrance(j)[0]);
      }
    }
    if (!PortMove.walkable(p, tx, ty) || nearGuard(tx, ty)) return false;
    const sx = p.hx + p.vx;
    const sy = p.hy + p.vy;
    if (sx === tx && sy === ty) return true;
    const seen = new Uint8Array(PM_W * PM_W);
    const q = [sy * PM_W + sx];
    seen[q[0]] = 1;
    for (let h = 0; h < q.length; h++) {
      const x = q[h] % PM_W;
      const y = Math.trunc(q[h] / PM_W);
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        const i = ny * PM_W + nx;
        if (!PortMove.walkable(p, nx, ny) || seen[i] || nearGuard(nx, ny)) continue;
        if (nx === tx && ny === ty) return true;
        seen[i] = 1;
        if (openDoor.has(i)) continue;                                 // 踩到营业中的门会直接进去 (出来时回到门下一格)
        q.push(i);
      }
    }
    return false;
  }

  // 瞬移到入口 k: 主角座标 = 入口, 窗口照进港的规则; 然后清缓存、画地图、主角朝下。之后由调用端照原版进门
  static teleport(p: PortScene, k: number): void {
    const ex = p.entrance(k)[0];
    const rawEy = p.entrance(k)[1];
    const ey = p.doorEntryY ? p.doorEntryY(rawEy) : rawEy;
    if (!p.night() && !p.isOpen(k)) PortMove.clearDoor(p, ex, ey);
    const vx = pmClamp(ex - 12);
    const vy = pmClamp(ey - 13);
    p.vx = vx;
    p.vy = vy;
    p.hx = ex - vx;
    p.hy = ey - vy;
    p.viewBufOffset = vy * PM_W + vx;
    p.redraw();
  }

  // 门口那一格的行人挪到最近的空格 (4 方向 BFS, 上/右/下/左; 地形可走、x,y < 0x5e、离主角 ≥ 3 格 (切比雪夫距离)、不在其他行人 ±1)
  static clearDoor(p: PortScene, ex: number, ey: number): void {
    for (let b = 0; b < 8; b++) {
      const n = p.npc(b);
      if (n.x !== ex || n.y !== ey) continue;
      const free = (x: number, y: number): boolean => {
        if (x >= P_MAP_W - 2 || y >= P_MAP_W - 2) return false;
        if (Math.abs(x - ex) <= 2 && Math.abs(y - ey) <= 2) return false;   // 主角往任何方向走第一步都不会撞到 (目标格 ±1)
        for (let o = 0; o < 8; o++) {
          if (o === b) continue;
          const m = p.npc(o);
          if (m.x - 1 <= x && m.x + 1 >= x && m.y - 1 <= y && m.y + 1 >= y) return false;
        }
        return true;
      };
      const seen = new Uint8Array(PM_W * PM_W);
      const q = [ey * PM_W + ex];
      seen[q[0]] = 1;
      for (let h = 0; h < q.length; h++) {
        const x = q[h] % PM_W;
        const y = Math.trunc(q[h] / PM_W);
        if (h && free(x, y)) {
          p.setNpc(b, 0, x);
          p.setNpc(b, 1, y);
          break;
        }
        for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
          const nx = x + dx;
          const ny = y + dy;
          const i = ny * PM_W + nx;
          if (!PortMove.walkable(p, nx, ny) || seen[i]) continue;
          seen[i] = 1;
          q.push(i);
        }
      }
    }
  }
}
