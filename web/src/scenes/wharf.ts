import { MessageId } from "../text/message_ids.ts";
// scenes/wharf.ts — 码头状态与船坞扫描桥接 (现代工作台逻辑见 ui/buildings/wharf.ts)
import { GameConst, ShipSlotFlag, TreatyFlag } from "../model/flags.ts";
import { WorldConst, getPartySalaryUnit, getWorkState, setPartySalaryUnit, setPortNpc } from "../model/world_helpers.ts";
import { domUmin16 } from "../domain/economy.ts";
import type { Buildings } from "./buildings.ts";

class WharfMixin {
  async wharf(this: Buildings): Promise<unknown> {
    const m = this.m;
    const g = m.globals;
    const w = getWorkState(m);
    const hero = m.heroPerson();
    if (this.port >= 0x64 && this.port < 0x82) {
      return await this.ui.workbenches.runWharf?.(this);
    }
    this.guards();
    await this.crewDemands();
    if (!g.commonChap && (w.flags & 3) && !(w.flags & 4) && !(((m.port(this.port).region & 7) ^ hero.face) & 0x0f)) {
      this.greet(0x199);
      this.c.message!(MessageId.KingManuel + (hero.face & 15));
      this.c.message!(MessageId.SeekingHeroSuffix);
      await this.wait();
      w.flags |= 2;
    }
    return await this.ui.workbenches.runWharf?.(this);
  }

  // 28741: 夜间 (时刻 ≤ 0x12 或 ≥ 0x36) random(3)=0 且港口所属国与主角舰队国家敌对时, 站立行人 4..7 改成卫兵站在入口旁
  guards(this: Buildings): void {
    const m = this.m;
    const t = this.c.rt!.time;
    const nation = m.port(this.port).region & WorldConst.PORT_OWNER_MASK;
    if (!(t <= 0x12 || t >= 0x36)) return;
    if (this.c.sys.rng.random(3)) return;
    if (nation >= WorldConst.TOTAL_COUNTRIES) return;
    const fn = Math.trunc(m.heroPerson().fleet / 10);
    if (!(m.country(nation).getTreaties(fn) & TreatyFlag.BLOCKADE)) return;
    for (let i = 0, extra = 0; i < 4; i++) {
      if (i === 3) extra++;
      const [doorX, doorY] = this.p.entrance(i + extra);
      const gy = (this.p.doorEntryY ? this.p.doorEntryY(doorY) : doorY) + 1;
      setPortNpc(m, 4 + i, 0, doorX + 2);
      setPortNpc(m, 4 + i, 1, gy);
      setPortNpc(m, 4 + i, 2, i);
      if (i === 2) {
        setPortNpc(m, 4 + i, 0, 0xff);
        setPortNpc(m, 4 + i, 1, 0xff);
      }
    }
  }

  // 28809: 忠诚 (+2b) < 30 的船员 random(4 − (+2f & 3)) = 0 时要求加薪
  async crewDemands(this: Buildings): Promise<void> {
    const m = this.m;
    const { message, menu, sys } = this.c;
    const n = this.crewList();
    for (let di = 0; di < n; di++) {
      const who = this.c.persons![di];
      const p = m.person(who);
      if (p.loyalty >= 0x1e) continue;
      if (sys.rng.random(4 - (p.flags & 3))) continue;
      for (let si = 0; si < GameConst.PARTY_SLOTS; si++) {
        if (this.c.persons![di] !== m.partyCrew(si) || getPartySalaryUnit(m, si) >= 0x13) continue;
        this.talkPerson(this.c.persons![di]);
        message!(MessageId.CrewWantsToLeave);
        await this.wait();
        await this.closeTalk();
        if (this.crewSpeaks() === this.c.persons![di]) message!(MessageId.CrewAsksToStay);
        else message!(MessageId.ConfirmRetainCrew, p.givenName);
        if (await menu!.yesNo()) {
          await this.closeTalk();
          this.talkPerson(this.c.persons![di]);
          message!(MessageId.CrewRequestsRaise, ((getPartySalaryUnit(m, si) + 1) * 10) & 0xffff);
          if (await menu!.yesNo()) {
            await this.closeTalk();
            setPartySalaryUnit(m, si, getPartySalaryUnit(m, si) + 1);
            p.loyalty = 0x1e;
            continue;
          }
        }
        await this.closeTalk();
        this.dismissMate(this.c.persons![di]);
      }
    }
  }

  // 2858b 船员离开舰队, 留在本港
  dismissMate(this: Buildings, n: number): void {
    const m = this.m;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === n) {
        m.setPartyCrew(i, GameConst.EMPTY_SLOT);
        setPartySalaryUnit(m, i, 0);
        break;
      }
    }
    const p = m.person(n);
    p.role = 0;
    p.fleet = GameConst.EMPTY_SLOT;
    p.stayPort = this.port;
  }

  // 27fd5 本港船坞的船 → dockList[0..dockedCount), 再补空船坞位到 dockCapacity (最多 5)
  dockScan(this: Buildings): void {
    const m = this.m;
    this.fleetShipCount = this.fleetShips();
    this.captainLimit = domUmin16(this.captainPool(), 10);
    this.dockList = [0xff, 0xff, 0xff, 0xff, 0xff];
    this.freeSlots();
    this.dockedCount = 0;
    for (let i = 10; i < 0x28; i++) {
      if (m.crewSlot(i).captain === (this.port | 0x80) && this.slotState(i) === ShipSlotFlag.ACTIVE) {
        this.dockList[this.dockedCount++] = i;
      }
    }
    this.dockCapacity = this.dockedCount;
    for (let i = 10; i < 0x28 && this.dockCapacity < 5; i++) {
      const f = this.slotState(i);
      if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) this.dockList[this.dockCapacity++] = i;
    }
  }
}

export function installWharf(proto: Buildings): void {
  const { constructor: _ctor, ...desc } = Object.getOwnPropertyDescriptors(WharfMixin.prototype);
  Object.defineProperties(proto, desc);
}
