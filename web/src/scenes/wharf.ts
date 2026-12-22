import { MessageId } from "../text/message_ids.ts";
// scenes/wharf.ts — 码头状态与船坞扫描桥接 (现代工作台逻辑见 ui/buildings/wharf.ts)
import { GameConst, ShipSlotFlag, TreatyFlag, PersonFleet, PortRegion, PersonFace, PersonTrait } from "../model/flags.ts";
import { isMirandaOttomanDisguised, WorldConst, getPartySalaryUnit, setPartySalaryUnit, setPortNpc } from "../model/world_helpers.ts";
import { getWorkState } from "../model/story/business.ts";
import type { Buildings } from "./buildings.ts";
import { PORT_NPC_HIDDEN } from "./port/util.ts";

/** 由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上 */
export class WharfMethods {
  async wharf(this: Buildings): Promise<unknown> {
    const m = this.m;
    const g = m.globals;
    const w = getWorkState(m);
    const hero = m.heroPerson();
    if (this.port >= WorldConst.NORMAL_PORTS && this.port < WorldConst.TOTAL_PORTS) {
      return await this.ui.workbenches.runWharf?.(this);
    }
    this.guards();
    await this.crewDemands();
    if (!g.commonChap && (w.commissionFameEligible || w.royalRequestPending) && !w.royalAudienceStarted && !(((m.port(this.port).region & PortRegion.OWNER_MASK) ^ hero.face) & PersonFace.NATION_MASK)) {
      this.greet(0x199);
      this.c.message!(MessageId.KingManuel + (hero.face & PersonFace.NATION_MASK));
      this.c.message!(MessageId.SeekingHeroSuffix);
      await this.wait();
      w.royalRequestPending = true;
    }
    return await this.ui.workbenches.runWharf?.(this);
  }

  // 夜间 (时刻 ≤ 0x12 或 ≥ 0x36) random(3)=0 且港口所属国与主角舰队国家敌对时, 站立行人 4..7 改成卫兵站在入口旁
  guards(this: Buildings): void {
    const m = this.m;
    const t = this.c.rt!.time;
    const nation = m.port(this.port).region & PortRegion.OWNER_MASK;
    if (!(t <= 18 || t >= 54)) return;
    if (this.c.sys.rng.random(3)) return;
    if (nation >= WorldConst.TOTAL_COUNTRIES) return;
    const fn = Math.trunc(m.heroPerson().fleet / 10);
    if (nation === 2 && isMirandaOttomanDisguised(m)) return;
    if (!(m.country(nation).getTreaties(fn) & TreatyFlag.BLOCKADE)) return;
    for (let i = 0, extra = 0; i < 4; i++) {
      if (i === 3) extra++;
      const [doorX, doorY] = this.p.entrance(i + extra);
      const gy = (this.p.doorEntryY ? this.p.doorEntryY(doorY) : doorY) + 1;
      setPortNpc(m, 4 + i, 0, doorX + 2);
      setPortNpc(m, 4 + i, 1, gy);
      setPortNpc(m, 4 + i, 2, i);
      if (i === 2) {
        setPortNpc(m, 4 + i, 0, PORT_NPC_HIDDEN);
        setPortNpc(m, 4 + i, 1, PORT_NPC_HIDDEN);
      }
    }
  }

  // 忠诚 (+2b) < 30 的船员 random(4 − (+2f & 3)) = 0 时要求加薪
  async crewDemands(this: Buildings): Promise<void> {
    const m = this.m;
    const { message, menu, sys } = this.c;
    for (const who of this.captainCandidates()) {
      const p = m.person(who);
      if (p.loyalty >= 30) continue;
      if (sys.rng.random(4 - (p.flags & PersonTrait.TEMPER_MASK))) continue;
      for (let slot = 0; slot < GameConst.PARTY_SLOTS; slot++) {
        if (who !== m.partyCrew(slot) || getPartySalaryUnit(m, slot) >= 19) continue;
        this.talkPerson(who);
        message!(MessageId.CrewWantsToLeave);
        await this.wait();
        await this.closeTalk();
        if (this.crewSpeaks() === who) message!(MessageId.CrewAsksToStay);
        else message!(MessageId.ConfirmRetainCrew, p.givenName);
        if (await menu!.yesNo()) {
          await this.closeTalk();
          this.talkPerson(who);
          message!(MessageId.CrewRequestsRaise, (getPartySalaryUnit(m, slot) + 1) * 10);
          if (await menu!.yesNo()) {
            await this.closeTalk();
            setPartySalaryUnit(m, slot, getPartySalaryUnit(m, slot) + 1);
            p.loyalty = 30;
            continue;
          }
        }
        await this.closeTalk();
        this.dismissMate(who);
      }
    }
  }

  // 船员离开舰队, 留在本港
  dismissMate(this: Buildings, n: number): void {
    const m = this.m;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === n) {
        m.setPartyCrew(i, null);
        setPartySalaryUnit(m, i, 0);
        break;
      }
    }
    const p = m.person(n);
    p.role = 0;
    p.fleet = PersonFleet.NONE;
    p.stayPort = this.port;
  }

  // 本港船坞的船 → dockList[0..dockedCount), 再补空船坞位到 dockCapacity (最多 5)
  dockScan(this: Buildings): void {
    const m = this.m;
    this.fleetShipCount = this.fleetSlots().length;
    this.captainLimit = Math.min(this.heroAndCrew().length, 10);
    this.dockList = [null, null, null, null, null];
    this.dockedCount = 0;
    for (let i = 10; i < WorldConst.TOTAL_SHIPS; i++) {
      if (m.crewSlot(i).captain === (this.port | GameConst.DOCKED_CAPTAIN) && this.slotState(i) === ShipSlotFlag.ACTIVE) {
        this.dockList[this.dockedCount++] = i;
      }
    }
    this.dockCapacity = this.dockedCount;
    for (let i = 10; i < WorldConst.TOTAL_SHIPS && this.dockCapacity < 5; i++) {
      const f = this.slotState(i);
      if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) this.dockList[this.dockCapacity++] = i;
    }
  }
}
