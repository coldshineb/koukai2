// scenes/port/entry.ts — PortScene: 建筑拒绝 / 关门提示、输入与主循环
// 这组方法由 port.ts 的 mixinMethods 挂到 PortScene.prototype 上； 方法里的 this 即 PortScene（ThisType）。
import type { PortScene } from "../port.ts";
import { MessageId } from "../../text/message_ids.ts";
import { PORT_COMMANDS } from "../../model/port_input.ts";
import type { HeroDataView } from "../../model/schema_views.ts";
import { getBuildingLabel } from "../../game/speaker_names.ts";
import { Buildings } from "../buildings.ts";
import { Commands } from "../commands.ts";
import { PortMove } from "../portmove.ts";
import { Key, MouseCode } from "../../platform/keys.ts";
import { GameConst } from "../../model/flags.ts";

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
      let strength = hero.getStats(5);
      b.talkPerson(m.globals.hero);
      const r = sys.rng.random(150);
      strength = strength + Math.trunc((hero.battleLevel * strength) / 100);
      if (strength < r) {
        message!(MessageId.Surrounded);
        await menu!.waitPrompt();
        b.greet(0x34d);
        await menu!.waitPrompt();
        b.money -= Math.trunc(b.money * 3 / 4);
        hd.setCountryStanding(nation, hd.getCountryStanding(nation) + 20);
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

  // 走路循环
  readInput(): number {
    const { menu, sys } = this.c;
    const src = menu!.source();
    if (src === 1) return sys.mouseEvent() === MouseCode.LEFT ? Key.CLICK : 0;
    if (src !== 2) return 0;
    const k = sys.getKey();
    if (k === Key.UNKNOWN) return 0;
    // 功能键换成港口按钮的快捷键（PORT_COMMANDS 的 key）
    switch (k) {
      case 0x2d /* - */: case Key.F3: return 0x2b;   // 命令 +
      case Key.F2: return 0x2a;                      // 经营 *
      case Key.F1: return 0x2f;                      // 情报 /
      case Key.F4: case 0x2b: return 0x3d;           // 航海 =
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
    let dir = 0;
    for (;;) {
      if (palette!.ending) return 0;
      const key = this.readInput();
      if (this.pendingCmd !== undefined) {
        const cmd = this.pendingCmd;
        this.pendingCmd = undefined;
        const cmds = (this.commands ??= new Commands(this));
        if (typeof cmd === "number") await cmds.button(cmd);
        else await cmds.runAction(cmd);
        if (this.port === null || this.timeAbort()) return 0;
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
        prevDir: dir,
        resolveButton: (k: number) => this.buttons(k),
      });
      const effKey = step.effKey;
      dir = step.dir;
      if (this.port === null) return 0;
      if (this.timeAbort()) return 0;
      sys.timer.set(Math.round(8 / 1.5));
      if (effKey && dir) {
        face = dir - 1;
        await this.move(dir - 1);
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
        if (this.pendingCmd !== undefined || this.pmTarget !== undefined || this.port === null || this.timeAbort()) break;
        if (!effKey && sys.timeScale !== 0 && (this.c.menu!.source() || step.shouldWakeIdle())) break;
        await sys.poll();
      }
    }
  },

  timeAbort(): boolean {
    const r = this.c.rt!;
    return r.month >= GameConst.TIME_ABORT || r.day >= GameConst.TIME_ABORT || r.time >= GameConst.TIME_ABORT;
  },

  async action(): Promise<number> {
    const { palette, menu } = this.c;
    this.panels();
    for (;;) {
      if (palette!.ending || this.port === null || this.timeAbort()) return 0;
      await menu!.waitRelease();
      const r = await this.walk();
      await menu!.waitRelease();
      if (r) return r;
    }
  },
} satisfies ThisType<PortScene>;

export type EntryMethods = typeof entryMethods;
