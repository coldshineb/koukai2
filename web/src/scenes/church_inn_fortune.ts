import { MenuId, DailyFlag, GameConst, PersonFace } from "../model/flags.ts";
import { isMirandaOttomanDisguised } from "../model/world_helpers.ts";
import { MessageId } from "../text/message_ids.ts";
// scenes/church_inn_fortune.ts — 旅馆 (4) / 教会 (10) / 占卜师 (11) 状态与文本桥接
import type { Buildings } from "./buildings.ts";

/** 由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上 */
export class ChurchInnFortuneMethods {
  async inn(this: Buildings): Promise<unknown> {
    this.c.sys.rng.random(0x3fff); // Keep the original inn-entry RNG advance.
    return this.ui.workbenches.runInn?.(this);
  }

  innGreetText(this: Buildings, n: number): string {
    const m = this.m;
    const { sys } = this.c;
    const hero = m.heroPerson();
    const mate = m.person(n);
    const f = mate.fleet;
    if (hero.fleet === f) return this.captureMessage(MessageId.CrewGladToBeAshore + sys.rng.random(3));
    if (f < 70 && f >= 60) return this.captureMessage(MessageId.HostileCaptainWarning + sys.rng.random(2));
    const lead = this.captureMessage(MessageId.AskCrewBusiness);
    if (f === GameConst.EMPTY_SLOT) return `${lead}\n${this.captureMessage(MessageId.IntroduceDrifter)}`;
    const kinds = this.c.menuItems!(MenuId.FLEET_KINDS);
    const r = f % 10;
    const kind = kinds[r ? Math.trunc(r / 5) + 1 : 0];
    const nation = this.p.nations[Math.trunc(f / 10)];
    const body = mate.role === 1
      ? this.captureMessage(MessageId.IntroduceCaptain, nation, kind, mate.givenName)
      : this.captureMessage(MessageId.IntroduceCrewMember, nation, kind, this.T.crewRoles[mate.role], mate.givenName);
    return `${lead}\n${body}`;
  }

  async innTalkAction(this: Buildings, who: number, action: "info" | "hire" | "stats" | string): Promise<number> {
    const m = this.m;
    this.mateNo = who;
    this.mate = m.person(who).ref;
    this.talkPerson(who);
    let r = 1;
    if (action === "info") r = await this.mateInfo();
    else if (action === "hire") r = await this.mateHire(0);
    else if (action === "stats") r = await this.mateStats();
    await this.closeTalk();
    return r;
  }

  async innSleep(this: Buildings, wakeHour = 8): Promise<void> {
    const hr = Math.max(0, Math.min(23, Math.trunc(wakeHour) || 0));
    this.c.innWakeSlot = hr * 3;
    this.m.globals.dailyFlags |= DailyFlag.SLEPT_AT_INN;
    await this.c.palette!.fadeBlack();
    await this.c.bgm?.playJingleAndWait?.("gaiden/gd_inn_sleep.wav");
  }

  async church(this: Buildings): Promise<unknown> {
    const m = this.m;
    this.worship = 1;
    const nation = m.heroPerson().face & PersonFace.NATION_MASK;
    this.mosque = this.p.colonyChurch() ? 1 : 0;
    if (!this.mosque && nation === 2) {
      this.greet(0x5a);
      await this.wait();
      return;
    }
    if (this.mosque && nation !== 2 && !isMirandaOttomanDisguised(m)) {
      this.greet(0x322);
      await this.wait();
      return;
    }
    const base = this.mosque * 712;
    return this.ui.workbenches.runChurch?.(this, base);
  }

  async fortune(this: Buildings): Promise<unknown> {
    return this.ui.workbenches.runFortune?.(this);
  }

}
