// scenes/port/entry.ts — PortScene: 建筑拒绝 / 关门提示、输入与主循环
// 这组方法由 port.ts 的 mixinMethods 挂到 PortScene.prototype 上； 方法里的 this 即 PortScene（ThisType）。
import type { PortScene } from "../port.ts";
import { MessageId } from "../../text/message_ids.ts";
import { PORT_COMMANDS } from "../../model/port_input.ts";
import { GameConst } from "../../model/flags.ts";
import type { HeroDataView } from "../../model/schema_views.ts";
import { getBuildingLabel } from "../../game/speaker_names.ts";
import { Buildings } from "../buildings.ts";
import { Commands } from "../commands.ts";
import { PortMove } from "../portmove.ts";

export const entryMethods = {

  async refused(nation: number, hd: HeroDataView, buildingKind = -1): Promise<void> {
    const b = (this.buildings ??= new Buildings(this));
    const { sys, message, menu } = this.c;
    const m = this.m;
    const hero = m.heroPerson();
    const prevKind = b._curBuildingKind;
    const prevName = b._curBuildingName;
    let restoreCtx: (() => void) | null = null;
    if (buildingKind >= 0 && buildingKind <= 11) {
      b._curBuildingKind = buildingKind;
      b._curBuildingName = getBuildingLabel(buildingKind, this) ?? "";
      restoreCtx = this.ui.primitives.pushBuildingContext(buildingKind, this, b._curBuildingName);
    }
    try {
      b.crewSpeaks();
      message!(MessageId.SuspiciousPeopleApproach);
      await menu!.waitPrompt();
      await b.closeTalk();
      b.greet(0x348, hero.familyName);
      await menu!.waitPrompt();
      let si = hero.getStats(5);
      b.talkPerson(m.globals.hero);
      const r = sys.rng.random(150);
      si = (si + Math.trunc((hero.battleLevel * si) / 100)) & 0xffff;
      if (si < r) {
        message!(MessageId.Surrounded);
        await menu!.waitPrompt();
        b.greet(0x34d);
        await menu!.waitPrompt();
        b.money -= Math.trunc(b.money * 3 / 4);
        hd.setCountryStanding(nation, (hd.getCountryStanding(nation) + 20) & 0xff);
      } else {
        message!(MessageId.RefuseCapture);
        await menu!.waitPrompt();
        await b.closeTalk();
        b.crewSpeaks();
        message!(MessageId.EscapedCapture);
        await menu!.waitPrompt();
      }
      await b.closeTalk();
    } finally {
      restoreCtx?.();
      b._curBuildingKind = prevKind;
      b._curBuildingName = prevName;
    }
  },

  async building(k: number): Promise<unknown> {
    return (this.buildings ??= new Buildings(this)).enter(k);
  },

  async closed(buildingKind = -1): Promise<void> {
    const bldUrl = buildingKind >= 0 ? this.ui.primitives.getBuildingArtUrl(buildingKind, this) : null;
    const bldLabel = buildingKind >= 0 ? getBuildingLabel(buildingKind, this) : null;
    await this.ui.primitives.promptDialog(
      {
        buildText: () => this.c.messageString!(MessageId.BuildingClosed),
        portraitUrl: bldUrl,
        portraitKind: bldUrl ? "building" : undefined,
        speaker: bldLabel,
      },
    );
  },

  // ================= 走路循环 1b966 =================
  readInput(): number {
    const { menu, sys } = this.c;
    const src = menu!.source();
    if (src === 1) return sys.mouseEvent() === 0x81 ? 0xff : 0;
    if (src !== 2) return 0;
    const k = sys.getKey();
    if (k === 0xff) return 0;
    switch (k) {
      case 0x2d: case 0x02: return 0x2b;
      case 0x14: return 0x2a;
      case 0x16: return 0x2f;
      case 0x19: case 0x2b: return 0x3d;
    }
    return k;
  },

  async buttons(key: number): Promise<number> {
    const command = PORT_COMMANDS.findIndex(button => button.key === key);
    if (command >= 0) {
      await (this.commands ??= new Commands(this)).button(command);
      return 0xff;
    }
    return this.ui.stage.resolvePortDirection({ key });
  },

  async walk(): Promise<number> {
    const { sys, palette } = this.c;
    let face = 2;
    let di = 0;
    for (;;) {
      if (palette!.ending) return 0;
      const key = this.readInput();
      if (this.pendingCmd !== undefined) {
        const cmd = this.pendingCmd;
        this.pendingCmd = undefined;
        const cmds = (this.commands ??= new Commands(this));
        if (typeof cmd === "number") await cmds.button(cmd);
        else await cmds.runAction(cmd);
        if (this.port === 0xff || this.timeAbort()) return 0;
        if (this.pmTarget === undefined && !palette!.ending) this.panels();
        continue;
      }
      if (this.pmTarget !== undefined) {
        const k = this.pmTarget;
        this.pmTarget = undefined;
        PortMove.teleport(this, k);
        const r = await this.tryEnter();
        if (r) return r;
        continue;
      }
      const step = await this.ui.stage.stepPortWalk({
        key,
        sys,
        prevDi: di,
        resolveButton: (k: number) => this.buttons(k),
      });
      const effKey = step.effKey;
      di = step.di;
      if (this.port === 0xff) return 0;
      if (this.timeAbort()) return 0;
      sys.timer.set(Math.round(8 / 1.5));
      if (effKey && di) {
        face = di - 1;
        await this.move(di - 1);
        const r = await this.tryEnter();
        if (r) return r;
      } else {
        this.toggle ^= 1;
        this.drawHero(this.hx, this.hy, face);
        this.drawHero(this.hx, this.hy, face);
        this.npcs();
        this.c.scr.dirty = true;
      }
      await sys.poll();
      while (sys.timer.get()) {
        if (this.pendingCmd !== undefined || this.pmTarget !== undefined || this.port === GameConst.EMPTY_SLOT || this.timeAbort()) break;
        if (!effKey && sys.timeScale !== 0 && (this.c.menu!.source() || step.shouldWakeIdle())) break;
        await sys.poll();
      }
    }
  },

  timeAbort(): boolean {
    const r = this.c.rt!;
    return r.month >= 0xf0 || r.day >= 0xf0 || r.time >= 0xf0;
  },

  async action(): Promise<number> {
    const { palette, menu } = this.c;
    this.panels();
    for (;;) {
      if (palette!.ending || this.port === 0xff || this.timeAbort()) return 0;
      await menu!.waitRelease();
      const r = await this.walk();
      await menu!.waitRelease();
      if (r) return r;
    }
  },
} satisfies ThisType<PortScene>;

export type EntryMethods = typeof entryMethods;
