// scenes/commands/fleet.ts — Commands: 舰队管理、舰船与船员设定
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { GameConst, SeaFlag2, ShipSlotFlag } from "../../model/flags.ts";
import { WorldConst, getFoodRationPct, getPartySalaryUnit, getWaterRationPct, heroFleet, heroOrDockSlot, heroShipSlot, setFoodRationPct, setPartySalaryUnit, setWaterRationPct } from "../../model/world_helpers.ts";
import { GOODS_CATEGORY_ENDS } from "../../data/fleet_tables.ts";
import { cmUmin } from "./util.ts";

export const fleetMethods = {

  // ---- 3 主公情报 1cc11 ----
  bestPort(g: number): number {
    const m = this.m;
    const cats = GOODS_CATEGORY_ENDS;
    let best = 0;
    let port = 0;
    let cat = 0;
    while (cat < 10 && !(cats[cat] > g)) cat++;
    if (cat >= 10) cat = 0;                                            // 1fd9:468e = 2441e
    for (let p = 0; p < WorldConst.NORMAL_PORTS; p++) {
      const R = m.port(p);
      const E = m.portEconomy(p);
      const pr = E.getPrices(cat) + 0x32;
      const s16 = (v: number): number => (v << 16) >> 16;
      const v = E.specialtyGood === g
        ? s16(Math.trunc(pr * s16(E.specialtyBase) / 200))                        // seg0:3722
        : s16(Math.trunc(pr * s16(m.regionPrice(E.priceRegion).getSellBase(g)) / 100));                        // seg0:5cba 地区价
      if (v > best && (R.region & 0x40)) {
        best = v;
        port = p;
      }
    }
    return port;
  },

  // ================= 经营 1fd9:0fdc (20d6c) =================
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

  winE2(): void { this.c.win!.open(); },
       // 1e89e

  // 1ed2d 人事变更
  async setPost(k: number): Promise<void> {
    const m = this.m;
    const { message } = this.c;
    const b = this.b;
    const roles = b.T.crewRoles;
    const roleName = k < 3 ? this.dec(roles[3 + k]) : "";
    const s = await b.listSel().select(0x89, b.crewCount(), roleName ? `任命${roleName}` : "人事变更");
    if (s === -1) return;
    const cur = k < 3 ? this.posts[k] : 0;
    const p = this.c.persons![s];
    const P = m.person(p);
    const r = P.role;
    if (r === 2) {
      if (await this.ui.primitives.notice(() => this.c.messageString!(MessageId.CaptainCannotChangeRole, P.givenName, roles[3 + k]))) return;
      this.winE2();
      message!(MessageId.CaptainCannotChangeRole, P.givenName, roles[3 + k]);
      await this.waitClose();
      return;
    }
    if (r >= 3 && r <= 5) this.posts[r - 3] = 0xff;
    if (cur < 0x78) m.person(cur).role = 6;
    P.role = k + 3;
    if (k < 3) this.posts[k] = p;
    if (await this.ui.primitives.notice(() => this.c.messageString!(MessageId.AssignCrewRole, P.givenName, roles[P.role]))) return;
    this.winE2();
    message!(MessageId.AssignCrewRole, P.givenName, roles[P.role]);
    await this.waitClose();
  },

  // 1ef45 水手编组
  ratioStep(r: number, t: number[]): void {
    if (r & 1) {
      if (t[0] < 100) {
        t[0]++;
        if (t[1]) t[1]--;
        else t[2] = (t[2] - 1) & 0xff;
      }
    } else if (t[0]) {
      t[0]--;
      t[1] = (t[1] + 1) & 0xff;
    }
  },

  // 1f036
  async scrapShip(slot: number): Promise<void> {
    const m = this.m;
    const { message, menu } = this.c;
    const b = this.b;
    const M = m.crewSlot(slot);
    const S = heroShipSlot(m, slot);
    const ship = m.ship(S.ship);
    if (M.captain === m.globals.hero) {
      if (await this.ui.primitives.notice(() => this.c.messageString!(MessageId.CannotDiscardFlagship))) return;
      this.c.win!.open();
      message!(MessageId.CannotDiscardFlagship);
      await menu!.waitPrompt();
      await this.c.win!.close();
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

  // ================= 命令 1fd9:10a8 (20e38) =================
  orderDisabledMask(): number {
    let disabled = this.m.globals.port !== GameConst.EMPTY_SLOT ? 7 : 0;
    if (!this.b.fleetShips()) disabled |= 0x18;
    if (!this.b.crewCount()) disabled |= 0x20;
    return disabled;
  },

  orderSummary() {
    const m = this.m;
    const g = m.globals;
    const atSea = g.port === GameConst.EMPTY_SLOT;
    const isNight = atSea && (this.c.rt!.time < 0x0f || this.c.rt!.time >= 0x3c);
    let nearFleets = 0;
    if (atSea) {
      const HF = heroFleet(m);
      const hx = (HF.x << 16) >> 16;
      const hy = (HF.y << 16) >> 16;
      const hero = g.hero;
      for (let k = 0; k < 0x46; k++) {
        const F = m.fleet(k);
        if (!(F.flags & 1) || (F.flags & 0x10) || F.admiral === hero) continue;
        const fx = (F.x << 16) >> 16;
        const fy = (F.y << 16) >> 16;
        if (Math.abs(fx - hx) <= 2 && Math.abs(fy - hy) <= 2) nearFleets++;
      }
    }
    const waterPct = getWaterRationPct(m);
    const foodPct = getFoodRationPct(m);
    const div = (g.seaFlags2 & 0x18) ? 200 : 100;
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
      dailyWater += Math.floor(((waterPct * S.crew) & 0xffff) / div) + 1;
      dailyFood += Math.floor(((foodPct * S.crew) & 0xffff) / div) + 1;
    }
    let crewCount = 0;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) !== GameConst.EMPTY_SLOT) crewCount++;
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
    }            // 1feae
    if (action === 1) return !!(await this.p.negotiate?.());             // 20a6d
    await this.p.battle?.();                                            // 0fea:1181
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
    setWaterRationPct(this.m, v);
  },

  setFoodRation(pct: number): void {
    const v = Math.max(0, Math.min(100, Math.trunc(pct) || 0));
    setFoodRationPct(this.m, v);
  },

  // 208af 粮食分配: 水 [2e19] / 粮食 [2e1a] 0..100%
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
    return { idx, person, current: 10 * getPartySalaryUnit(m, idx), max: 2000, locked: person.loyalty >= 0x50 };
  },

  applyWage({ idx, person, current }: { idx: number; person: { loyalty: number }; current: number }, value: number): void {
    person.loyalty = cmUmin(Math.trunc(((value - current) & 0xffff) / 5) + person.loyalty, 100);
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
        if (n === GameConst.EMPTY_SLOT) continue;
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
    let si = 0;
    while (!palette!.ending) {                                         // 20fd9: [03ea] == 0
      if (si) break;
      if (g.seaFlags2 & SeaFlag2.LANDED_MASK) menu!.disabled |= 7;
      if (g.port !== GameConst.EMPTY_SLOT) menu!.disabled |= 0x0f;
      if (!this.itemList()) menu!.disabled |= 0x10;
      const r = await this.popMenu(0xe0, items, "航海术");
      switch (r) {
        case 0: await this.p.delegate?.(); si = 1; break;              // 2e09:3223 委任 (以下 4 项在港时禁用; scenes/sea.js)
        case 1: await this.p.stopToggle?.(); si = 1; break;            // 20ee3 停船 / 出航
        case 2: await this.p.dock?.(); si = 1; break;                  // 0fea:c0d9 = 1bf79 靠港
        case 3: await this.p.land?.(); si = 1; break;                  // 2e09:6e37 = 34ec7 登陆
        case 4: await this.belongings(); break;                        // 29a4c (不结束)
        case 5: si = await this.functions(); break;                    // 215bd
        default: si = 1;
      }
    }
  },
} satisfies ThisType<Commands>;

export type FleetMethods = typeof fleetMethods;
