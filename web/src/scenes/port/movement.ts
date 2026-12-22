// scenes/port/movement.ts — PortScene: 对话、主角移动与进出建筑
// 这组方法由 port.ts 的 mixinMethods 挂到 PortScene.prototype 上； 方法里的 this 即 PortScene（ThisType）。
import type { PortScene } from "../port.ts";
import { MessageId } from "../../text/message_ids.ts";
import { StorySession, ENV_COMMON, ENV_HERO } from "../../game/story/session.ts";
import { PortRegion, PersonFace } from "../../model/flags.ts";
import { isMirandaOttomanDisguised } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import type { TextSink } from "../../ports/context.ts";
import { Buildings } from "../buildings.ts";

import type { PortLayoutsJson } from "./types.ts";
import { P_MAP_W, P_VIEW_MAX, P_VIEW, PORT_NPC_NONE } from "./util.ts";

export const movementMethods = {

  async talk(code: number): Promise<void> {
    const { sys } = this.c;
    const m = this.m;
    const P = this.port!;
    const port = m.port(P);
    const nation = port.region & PortRegion.OWNER_MASK;
    const emit = (t: TextSink): void => {
      switch (code) {
        case 1:
          if (P < 100) t.message(MessageId.DukeResidenceHint + P);
          else t.message(MessageId.RareShipVisit, port.name);
          break;
        case 2: t.message((this.c.rt!.day % 10) + 0x276); break;
        case 3: {
          const cache = m.usedShipCache(0);
          let k = 0;
          while (k < 5 && cache.getShipTypes(k) === null) k++;
          const used = k < 5 ? cache.getShipTypes(k) : null;
          if (used !== null) t.message(MessageId.UsedShipAvailable, m.ship(used + 40).name);
          else t.message(MessageId.UsedShipsSoldOut);
          break;
        }
        case 4: t.message(nation + 0x26f); break;
        case 5:
          if (P >= 100) {
            t.message(MessageId.RareShipVisit, port.name);
            break;
          }
          if (this.isCapital()) {
            t.message(MessageId.IntroduceCapital, this.nations[nation], port.name);
            break;
          }
          if (nation !== 6) t.message(MessageId.IntroduceNationalPort, this.nations[nation], port.region & PortRegion.COLONY ? this.F.colony : this.F.ally, port.name);
          else t.message(MessageId.IntroducePort, port.name);
          break;
        case 6: t.message((P % 3) + 0x26b); break;
        case 7: t.message(MessageId.NationalityLandingForbidden, this.nations[m.heroPerson().face & PersonFace.NATION_MASK]); break;
        case 8: {
          t.message(MessageId.MerchantGreeting);
          const g = P < 100 ? m.portEconomy(P).specialtyGood : null;
          if (g !== null && g < this.goods.length && this.goods[g]) t.message(MessageId.PortSpecialty, this.goods[g]);
          else t.message(MessageId.NoPortSpecialty);
          break;
        }
      }
    };
    const npcSpeaker = code === 7 ? "卫兵" : code === 6 ? "市民" : "港内行人";
    await this.ui.primitives.promptDialog(
      {
        buildText: () => this.c.composeText!(emit),
        speaker: npcSpeaker,
        beforeWait: () => sys.flush(),
      },
    );
  },

  isCapital(): boolean {
    for (let i = 0; i < 6; i++) if (this.m.country(i).capitalPort === this.port) return true;
    return false;
  },

  // 主角移动
  async move(dir: number): Promise<0 | 1> {
    const { sys } = this.c;
    const dx = dir === 1 ? 1 : dir === 3 ? -1 : 0;
    const dy = dir === 2 ? 1 : dir < 1 ? -1 : 0;
    let face = dir;
    const ox = this.hx;
    const oy = this.hy;
    let stepX = dx;
    let stepY = dy;
    moved: {
      if (ox + dx < 0 || ox + dx >= P_VIEW - 1 || oy + dy < 0 || oy + dy >= P_VIEW - 1) break moved;
      const code = this.collide(-1, this.vx + ox + dx, oy + this.vy + dy);
      if (code && (code !== this.lastTalkCode || this.talkCool >= 3)) {
        await this.talk(code);
        this.lastTalkCode = code;
        this.talkCool = 0;
        return 0;
      }
      if (this.talkCool < 10) this.talkCool++;
      this.hx += dx;
      this.hy += dy;
      if (this.heroBlocked() || this.collide(-1, this.hx + this.vx, this.hy + this.vy)) {
        // 被挡住: 往两侧找最近的空隙 (各试 1..19 格)
        const tryside = (sgn: number): number => {
          for (let k = 1; k < 20; k++) {
            this.hy = oy + sgn * dx * k;
            this.hx = ox + sgn * dy * k;
            let mapX = this.hx + this.vx;
            let mapY = this.hy + this.vy;
            if (mapX < 0 || mapX >= P_MAP_W - 1 || mapY < 0 || mapY >= P_MAP_W - 1) return 20;
            if (this.heroBlocked() || this.collide(-1, mapX, mapY)) return 20;
            mapY += dy;
            mapX += dx;
            if (mapX < 0 || mapX >= P_MAP_W - 1 || mapY < 0 || mapY >= P_MAP_W - 1) return 20;
            this.hx += dx;
            this.hy += dy;
            if (!this.heroBlocked() && !this.collide(-1, this.hx + this.vx, this.hy + this.vy)) return k;
          }
          return 20;
        };
        const plus = tryside(1);
        const minus = tryside(-1);
        if (plus === 20 && minus === 20) {
          this.hx = ox;
          this.hy = oy;
          stepY = dy;
          stepX = dx;
        } else {
          if (plus < minus) { stepX = dy; stepY = dx; }
          else { stepX = -dy; stepY = -dx; }
          this.hx = ox + stepX;
          this.hy = oy + stepY;
        }
      }
      // 靠近边缘时滚动窗口
      if ((stepX === -1 && this.hx < 4 && this.vx !== 0) || (stepX === 1 && this.hx > 18 && this.vx !== P_VIEW_MAX)) {
        this.hx -= stepX;
        if (this.vx + stepX >= 0 && this.vx + stepX < P_VIEW_MAX + 1) this.vx += stepX;
      }
      if ((stepY === -1 && this.hy < 4 && this.vy !== 0) || (stepY === 1 && this.hy > 18 && this.vy !== P_VIEW_MAX)) {
        this.hy -= stepY;
        if (this.vy + stepY >= 0 && this.vy + stepY < P_VIEW_MAX + 1) this.vy += stepY;
      }
      face = stepY < 0 ? 0 : stepY > 0 ? 2 : stepX >= 0 ? 1 : 3;
    }
    this.viewBufOffset = this.vy * P_MAP_W + this.vx;
    this.compass(face);
    this.toggle ^= 1;
    sys.flush();
    this.drawHero(this.hx, this.hy, face);
    this.npcs();
    return 1;
  },

  doorEntryY(ey: number): number {
    if (ey <= 0 || ey >= PORT_NPC_NONE) return ey;
    const m = Math.min(this.port!, 100);
    const layoutPack = this.P.portLayouts as PortLayoutsJson | null | undefined;
    const layoutRecord = layoutPack?.ports[m];
    const hasLayout = Boolean(this.solidMap || (layoutRecord && layoutPack?.styles[layoutRecord.styleId]));
    return hasLayout ? ey - 1 : ey;
  },

  doorAt(): number {
    const x = this.hx + this.vx;
    const y = this.hy + this.vy;
    for (let k = 0; k < 12; k++) {
      if (this.entrance(k)[0] === x && this.doorEntryY(this.entrance(k)[1]) === y) return k;
    }
    return -1;
  },

  isOpen(k: number): boolean {
    const t = this.time;
    switch (k) {
      case 0: case 2: case 5: case 6: case 8: return t >= 12 && t < 60;
      case 1: return t < 12 || t >= 24;
      case 9:
        if (t >= 24 && t < 60) return true;
        return t >= 6 && t < 9;
      case 10: return t >= 12;
      case 11: return t >= 48;
      default: return true;
    }
  },

  // 高清港口模式下撞上关门建筑时退回门外一格，避免角色停在门洞凹槽内
  stepOutOfClosedDoor(): void {
    const wx = this.vx + this.hx;
    const wy = this.vy + this.hy;
    if (wy + 1 >= P_MAP_W - 1 || this.blockedAt((wy + 2) * P_MAP_W + wx)) return;
    this.hy++;
    if (this.hy > 18 && this.vy < P_VIEW_MAX) {
      this.hy--;
      this.vy++;
    } else if (this.hy >= P_VIEW - 1) {
      this.hy = 22;
      if (this.vy < P_VIEW_MAX) this.vy++;
    }
    this.viewBufOffset = this.vy * P_MAP_W + this.vx;
    this.drawHero(this.hx, this.hy, 0);
    this.c.scr.dirty = true;
  },

  // 返回消耗的时间 (0 = 没有进入)
  async tryEnter(): Promise<number> {
    const { sys, bgm } = this.c;
    const k = this.doorAt();
    if (k < 0) return 0;
    if (!this.isOpen(k)) {
      if (this.solidMap) this.stepOutOfClosedDoor();
      await this.closed(k);
      return 0;
    }
    const cost = sys.rng.random(3) + 2;
    await this.interior(k);
    if (k === 1) bgm.playSong(0x13);
    else if (k === 5) bgm.playSong(0x12);
    else if (k === 7 && this.m.isGaiden && this.port === 4) bgm.playGaidenSong?.(13);
    this.hy++;
    let r1: unknown = 1;
    let r2: unknown = 1;
    if (!this.c.noEvents) {
      const sc = (this.c.events ??= new StorySession(this.c));
      sc.scene = this;
      if (!getWorkState(this.m).commonEvent) void sc.preload();
      if (await sc.check(ENV_COMMON, this.port!, k)) r1 = await sc.run(ENV_COMMON);
      if (!getWorkState(this.m).commonEvent && await sc.check(ENV_HERO, this.port!, k)) r2 = await sc.run(ENV_HERO);
      if (this.c.gaidenForceHarborCheck) {
        this.c.gaidenForceHarborCheck = false;
        if (await sc.check(ENV_HERO, this.port!, 0x13)) await sc.run(ENV_HERO);
      }
    }
    if (!((r1 && r2) || k === 4)) {
      this.portBgm();
      this.redraw();
      return cost;
    }
    const m = this.m;
    const hd = m.heroInfo();
    const nation = m.port(this.port!).region & PortRegion.OWNER_MASK;
    const ottomanDisguised = nation === 2 && isMirandaOttomanDisguised(m);
    if (![5, 7, 3, 10].includes(k) && nation !== 6 && !ottomanDisguised && hd.getCountryStanding(nation) < 80) {
      if (sys.rng.random(3) === 0 && sys.rng.random(100) > hd.getCountryStanding(nation) + 20) {
        await this.refused(nation, hd, k);
        if (this.port !== null) {
          this.portBgm();
          this.redraw();
        }
        return cost;
      }
      const b = (this.buildings ??= new Buildings(this));
      b.crewSpeaks();
      this.c.message!(MessageId.HostilePortWarning, this.nations[nation]);
      await this.c.menu!.waitPrompt();
      await b.closeTalk();
    }
    await this.building(k);
    if (this.port !== null) {
      this.portBgm();
      this.redraw();
    }
    return cost;
  },
} satisfies ThisType<PortScene>;

export type MovementMethods = typeof movementMethods;
