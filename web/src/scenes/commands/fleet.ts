// scenes/commands/fleet.ts — Commands: 舰队管理、舰船与船员设定
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MenuId, PortRegion, FleetFlag, SeaFlag2, GameConst, ShipSlotFlag } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { WorldConst, getPartySalaryUnit, heroFleet, heroOrDockSlot, heroShipSlot, setPartySalaryUnit, partyMembers, inventoryItems } from "../../model/world_helpers.ts";
import { GOODS_CATEGORY_ENDS } from "../../data/fleet_tables.ts";

export const fleetMethods = {

  // 3 主公情报 ----
  bestPort(g: number): number {
    const m = this.m;
    const cats = GOODS_CATEGORY_ENDS;
    let best = 0;
    let port = 0;
    let cat = 0;
    while (cat < 10 && !(cats[cat] > g)) cat++;
    if (cat >= 10) cat = 0;
    for (let p = 0; p < WorldConst.NORMAL_PORTS; p++) {
      const R = m.port(p);
      const E = m.portEconomy(p);
      const pr = E.getPrices(cat) + 50;
      const v = E.specialtyGood === g
        ? Math.trunc(pr * E.specialtyBase / 200)
        : Math.trunc(pr * m.regionPrice(E.priceRegion).getSellBase(g) / 100);                        // 地区价
      if (v > best && (R.region & PortRegion.VISITED)) {
        best = v;
        port = p;
      }
    }
    return port;
  },

  // 经营
  async manage(initialTab = 0): Promise<void> {
    await this.ui.workbenches.runFleetHub?.(this, initialTab);
  },

  setCaptain(slot: number, p: number): void {
    const m = this.m;
    const M = m.crewSlot(slot);
    const oldP = m.person(M.captain);
    const P = m.person(p);
    let other = null;
    if (P.role === 1 || P.role === 2) {
      for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
        if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE && m.crewSlot(i).captain === p) {
          other = m.crewSlot(i);
          break;
        }
      }
    }
    if (other) other.captain = M.captain;
    else {
      if (oldP.role !== 1) oldP.role = 6;
      if (P.role !== 1) P.role = 2;
    }
    M.captain = p;
  },

  // 人事变更
  async setPost(k: number): Promise<void> {
    const m = this.m;
    const b = this.b;
    const roles = b.T.crewRoles;
    const roleName = k < 3 ? this.dec(roles[3 + k]) : "";
    const crew = partyMembers(this.m);
    const s = await b.listSel().select(0x89, crew, roleName ? `任命${roleName}` : "人事变更");
    if (s === -1) return;
    const cur = k < 3 ? this.posts[k] : null;
    const p = crew[s];
    const P = m.person(p);
    const r = P.role;
    if (r === 2) {
      await this.ui.primitives.notice(() => this.c.messageString!(MessageId.CaptainCannotChangeRole, P.givenName, roles[3 + k]));
      return;
    }
    if (r >= 3 && r <= 5) this.posts[r - 3] = null;
    if (cur !== null && cur < WorldConst.TOTAL_PERSONS) m.person(cur).role = 6;
    P.role = k + 3;
    if (k < 3) this.posts[k] = p;
    await this.ui.primitives.notice(() => this.c.messageString!(MessageId.AssignCrewRole, P.givenName, roles[P.role]));
  },

  // 水手编组
  ratioStep(r: number, t: number[]): void {
    if (r & 1) {
      if (t[0] < 100) {
        t[0]++;
        if (t[1]) t[1]--;
        else t[2] = t[2] - 1;
      }
    } else if (t[0]) {
      t[0]--;
      t[1] = t[1] + 1;
    }
  },

  async scrapShip(slot: number): Promise<void> {
    const m = this.m;
    const b = this.b;
    const M = m.crewSlot(slot);
    const S = heroShipSlot(m, slot);
    const ship = m.ship(S.ship);
    if (M.captain === m.globals.hero) {
      await this.ui.primitives.notice(() => this.c.messageString!(MessageId.CannotDiscardFlagship));
      return;
    }
    const yes = await this.ui.primitives.confirmDialog(
      () => this.c.messageString!(MessageId.ConfirmDiscardShip, ship.name),
    );
    if (yes) {
      b.removeShip(slot);
      S.flags = ShipSlotFlag.ACTIVE;
    }
  },

  // 命令
  orderDisabledMask(): number {
    let disabled = this.m.globals.port !== null ? 7 : 0;
    if (!this.b.fleetSlots().length) disabled |= 0x18;
    if (!partyMembers(this.m).length) disabled |= 0x20;
    return disabled;
  },

  orderSummary() {
    const m = this.m;
    const g = m.globals;
    const atSea = g.port === null;
    const isNight = atSea && (this.c.rt!.time < 15 || this.c.rt!.time >= 60);
    let nearFleets = 0;
    if (atSea) {
      const HF = heroFleet(m);
      const hx = HF.x;
      const hy = HF.y;
      const hero = g.hero;
      for (let k = 0; k < WorldConst.TOTAL_FLEETS; k++) {
        const F = m.fleet(k);
        if (!(F.flags & FleetFlag.AT_SEA) || (F.flags & FleetFlag.IN_PORT) || F.admiral === hero) continue;
        const fx = F.x;
        const fy = F.y;
        if (Math.abs(fx - hx) <= 2 && Math.abs(fy - hy) <= 2) nearFleets++;
      }
    }
    const waterPct = m.party.waterRation;
    const foodPct = m.party.foodRation;
    const div = (g.seaFlags2 & SeaFlag2.LANDED_MASK) ? 200 : 100;
    let shipCount = 0;
    let totalCrew = 0;
    let waterRaw = 0;
    let foodRaw = 0;
    let dailyWater = 0;
    let dailyFood = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const S = heroOrDockSlot(m, i);
      if ((S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      shipCount++;
      totalCrew += S.crew;
      const cs = m.crewSlot(i);
      waterRaw += cs.water;
      foodRaw += cs.food;
      dailyWater += Math.floor((waterPct * S.crew) / div) + 1;
      dailyFood += Math.floor((foodPct * S.crew) / div) + 1;
    }
    let crewCount = 0;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) !== null) crewCount++;
    }
    return {
      atSea,
      isNight,
      nearFleets,
      shipCount,
      crewCount,
      waterPct,
      foodPct,
      waterRaw,
      foodRaw,
      totalCrew,
      waterDays: dailyWater > 0 ? Math.floor(waterRaw / dailyWater) : 0,
      foodDays: dailyFood > 0 ? Math.floor(foodRaw / dailyFood) : 0,
    };
  },

  async orderSeaAction(action: number): Promise<boolean> {
    if (action === 0) {
      await this.p.scout?.();
      return true;
    }
    if (action === 1) return !!(await this.p.negotiate?.());
    await this.p.battle?.();
    return false;
  },

  async order(): Promise<void> {
    const items = this.c.menuItems!(MenuId.FLEET_ORDERS).slice(0, 6);
    await this.ui.workbenches.runOrderHub?.(this, items);
  },

  fmApply(old: number[], nw: number[]): void {
    const b = this.b;
    for (let i = 0; i < 10; i++) {
      if (nw[i] === 0xff || nw[i] === old[i]) continue;
      b.swapSlots(old[i], nw[i]);
      for (let j = 0; j < 10; j++) {
        if (nw[j] === old[i]) {
          nw[j] = nw[i];
          nw[i] = old[i];
          break;
        }
      }
    }
    b.compactSlots();
  },

  setWaterRation(pct: number): void {
    const v = Math.max(0, Math.min(100, Math.trunc(pct) || 0));
    this.m.party.waterRation = v;
  },

  setFoodRation(pct: number): void {
    const v = Math.max(0, Math.min(100, Math.trunc(pct) || 0));
    this.m.party.foodRation = v;
  },

  // 粮食分配: 水 / 粮食 0..100%
  wageTerms(p: number) {
    const m = this.m;
    let idx = 0;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === p) {
        idx = i;
        break;
      }
    }
    const person = m.person(p);
    return { idx, person, current: 10 * getPartySalaryUnit(m, idx), max: 2000, locked: person.loyalty >= 80 };
  },

  applyWage({ idx, person, current }: { idx: number; person: { loyalty: number }; current: number }, value: number): void {
    person.loyalty = Math.min(Math.trunc((value - current) / 5) + person.loyalty, 100);
    setPartySalaryUnit(this.m, idx, Math.trunc(value / 10));
  },

  wagePromptText(p: number): string {
    const m = this.m;
    const order = [4, 3, 5, 2, 6];
    let who: number = GameConst.EMPTY_SLOT;
    for (let k = 0; k < order.length; k++) {
      let found = false;
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n === null) continue;
        who = n;
        if (m.person(n).role === order[k]) {
          found = true;
          break;
        }
      }
      if (found) break;
    }
    return who === p ? this.c.messageString!(MessageId.AskSalary) : this.c.messageString!(MessageId.AskNamedSalary, m.person(p).givenName);
  },

  crewRoleLabel(p: number): string {
    const r = this.m.person(p).role;
    const roles = this.b?.T?.crewRoles;
    return (roles && this.dec(roles[r] ?? roles[0])) || "";
  },

  async nav(): Promise<void> {
    const g = this.m.globals;
    const { menu, palette } = this.c;
    const items = this.c.menuItems!(g.seaFlags2 & SeaFlag2.STOPPED ? MenuId.SEA_NAV_STOPPED : MenuId.SEA_NAV).slice(0, 6);
    let done = 0;
    while (!palette!.ending) {
      if (done) break;
      if (g.seaFlags2 & SeaFlag2.LANDED_MASK) menu!.disabled |= 7;
      if (g.port !== null) menu!.disabled |= 0x0f;
      if (!inventoryItems(this.m).length) menu!.disabled |= 0x10;
      const r = await this.popMenu(0xe0, items, "航海术");
      switch (r) {
        case 0: await this.p.delegate?.(); done = 1; break;              // 委任 (以下 4 项在港时禁用)
        case 1: await this.p.stopToggle?.(); done = 1; break;            // 停船 / 出航
        case 2: await this.p.dock?.(); done = 1; break;                  // 靠港
        case 3: await this.p.land?.(); done = 1; break;                  // 登陆
        case 4: await this.belongings(); break;                        // (不结束)
        case 5: done = await this.functions(); break;
        default: done = 1;
      }
    }
  },
} satisfies ThisType<Commands>;

export type FleetMethods = typeof fleetMethods;
