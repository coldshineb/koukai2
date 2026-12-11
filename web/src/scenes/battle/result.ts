// scenes/battle/result.ts — NavalBattle: 结算：剧本、战利品、俘虏、声望与回到海上
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { FleetFlag, GameConst, ShipSlotFlag, PersonFleet, PersonFace, TreatyFlag, Portrait, WorkFlag, Supply, EndingCode } from "../../model/flags.ts";
import { appendTradeLog, collectAvailableCaptains, inventoryItems, findFreeShipRecords, findShipRecord, fleetByRef, fleetShipSlot, getCountryExtra, getFleetOfficer, heroShipSlot, shipSlotByRef } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import type { PrintfArg } from "../../text/printf.ts";
import type { BattleCaptureShipOpts } from "./types.ts";
import { ShipOrder, Affiliation } from "../../model/battle_state.ts";

export const resultMethods = {

  // 结果消息
  async result(other: number): Promise<void> {
    const m = this.m;
    const message = this.c.message!;
    const menu = this.c.menu!;
    const bgm = this.c.bgm;
    const rt = this.c.rt!;
    const palette = this.c.palette!;
    const b = this.sea.b, H = m.heroPerson();
    const r = this.endReason;
    if (r === 8) return;
    let fameScale = 3, loot = 0;
    const P = m.person(other), f = P.fleet, F = m.fleet(f);
    const say = async (n: number, ...a: PrintfArg[]): Promise<void> => { message(n, ...a); await menu.waitPrompt(); await b.closeTalk(); };
    const sayCard = async (picId: number | null, title: string, n: number, ...a: PrintfArg[]): Promise<void> => {
      await this.ui.primitives.showStoryCard(() => ({
        picId,
        title,
        text: this.c.messageString!(n, ...a),
      }));
    };
    const Y = rt.year + 1501, Mo = rt.month + 1, D = rt.day + 1;
    switch (r) {
      case 0: case 2: case 4: case 6: {
        appendTradeLog(m, rt, 2, f, 0, 0, 0);                           // 交易记录 种类 2 (海战)
        loot = r !== 2 ? 1 : 0;
        if (loot) {
          bgm.playSong(0x15);                                           // 胜利短曲只播一次
          await sayCard(0x35, "海战胜利", 0x341, H.givenName, H.familyName, this.nations[Math.floor(f / 10)], Y, Mo, D);
          bgm.playSong(0x11);
          fameScale = 3;
        } else { await sayCard(0x36, "战斗结束", 0x235); fameScale = 1; }
        if ((H.face & PersonFace.NATION_MASK) === 6) fameScale *= 3;
        else { const c = this.classify(); if (c === 2) fameScale <<= 1; else if (c === 3) fameScale *= 3; else if (c === 4) fameScale <<= 2; }
        const A = m.heroInfo(), lv = P.battleLevel;
        const v = ((Math.min(lv, 30) * Math.min(lv, 15)) * fameScale) + 200;
        A.pirateFame = Math.min(50000, A.pirateFame + v);
        break;
      }
      case 1:
        appendTradeLog(m, rt, 2, f, 0, 0, 1); await sayCard(0x37, "日落休战", 0x233);
        break;
      case 3: case 9:
        if (r === 9 && !(F.flags & FleetFlag.SCENARIO) && F.mission !== 7) this.sea.ai.goPort(0, F.homePort, F.ref);   // 回母港
        appendTradeLog(m, rt, 2, f, 0, 0, 2); await sayCard(0x36, r === 3 ? "撤离战场" : "向敌投降", r === 3 ? 0x234 : 0x236);
        for (let i = 0; i < 10; i++) {
          if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
          const C = m.person(m.crewSlot(i).captain);
          if (C.ref === H.ref || C.loyalty >= 40) continue;
          b.crewSpeaks(); await say(MessageId.FleetShipNotVisible, C.familyName);
          this.leave(i);
        }
        break;
      case 5: case 7:
        bgm.playSong(0x14);
        await sayCard(0x38, "海战战败", 0x3f9, Y, Mo, D, H.givenName, H.familyName, H.givenName, H.familyName);
        await this.fadeOutField();
        palette.ending = EndingCode.BAD_DEFEAT;                                          // (clock.ts ending)
        break;
    }
    if (loot) await this.loot();
  },

  // 战斗的分类
  classify(): number {
    const m = this.m, hn = m.heroPerson().face & PersonFace.NATION_MASK, hero = m.globals.hero;
    let r = 0;
    for (let i = 0; i < 20; i++) if (m.inventory(i) === hn + 29) r = 1;
    const on = Math.floor(m.person(this.combat.fleet(1).admiralId === hero ? this.combat.fleet(2).admiralId : this.combat.fleet(1).admiralId).fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    if (r) {
      if (NH.getRelations(on) <= 40) r = 2;
      if (NO.getTreaties(hn) & TreatyFlag.BLOCKADE) r = 3;
      if (getCountryExtra(NH).rival === on) r = 4;
      if (NH.getRelations(on) >= 60) r = 5;
      if (NH.getTreaties(on) & TreatyFlag.ALLY) r = 6;
    }
    return r;
  },

  // 战利品
  async loot(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, b = this.sea.b;
    let E = 0;
    if (this.combat.fleet(1).fleetRef === this.heroFleet) E = 2;
    if (this.combat.fleet(2).fleetRef === this.heroFleet) E = 1;
    if (!E) return;
    let item: number | null = null;
    const F = fleetByRef(m, this.combat.fleet(E).fleetRef);
    if (!(this.combat.ship(this.combat.fleet(E).flagshipId).affiliation & Affiliation.PLAYER_SIDE)) {
      if (inventoryItems(m).length < GameConst.INV_SLOTS) item = getFleetOfficer(F, 0);
    }
    const money = (F.funds + 1) * 100;
    b.beginWideTalk(null);
    message(MessageId.LootGold, money);
    if (item !== null) {
      message(MessageId.LootItem, m.item(item).name);
      for (let i = 0; i < 20; i++) if (m.inventory(i) === null) { m.setInventory(i, item); break; }
    }
    message(MessageId.LootReceivedSuffix);
    b.money += money;
    await menu.waitPrompt(); await b.closeTalk();
    await this.capture(E);
  },

  // 剩余货物与掳获
  async capture(E: number): Promise<void> {
    const m = this.m, b = this.sea.b;
    const list = new Array<number>(10).fill(0); let n = 0, t = 0;
    for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) {
      if (!shipSlotByRef(m, this.combat.ship(B).slotRef).durability) continue;     // 耐久 0 (击沉)
      t++;                                                            // 撤出或不在视野的船保留自己的货物份额
      if (this.combat.ship(B).orders & ShipOrder.OUT) continue;
      const [x, y] = this.pos(B);
      if (this.inView(x, y)) list[n++] = B;
    }
    if (!n) return;
    let cap = 0; for (let i = 0; i < n; i++) cap = cap + m.ship(shipSlotByRef(m, this.combat.ship(list[i]).slotRef).ship).maxCargo;
    const f = m.person(this.combat.fleet(E).admiralId).fleet, F = fleetByRef(m, this.combat.fleet(E).fleetRef);
    const g16 = (): number => F.cargoAmt;
    if (F.cargoGood !== null) F.cargoAmt = Math.trunc(g16() * n / t);
    else if (this.rnd(2) && f % 10 && f % 10 < 5) {
      F.cargoAmt = cap;
      if (this.rnd(10)) F.cargoGood = this.rnd(6) + 10;
      else { F.cargoGood = this.rnd(7) + 26; F.cargoAmt = Math.trunc(g16() / 4); }
      F.cargoAmt = Math.trunc(g16() / 5);
    } else F.cargoAmt = 0;
    const g = Math.trunc(g16() / n);
    const types: (number | null)[] = [Supply.WATER, Supply.FOOD, Supply.MATERIAL, Supply.AMMO, F.cargoGood, null, null, null, null], amt = new Array<number>(9).fill(0);
    for (let i = 0; i < n; i++) {
      const B = list[i], sh = this.combat.ship(B).ammo;
      const d = m.ship(shipSlotByRef(m, this.combat.ship(B).slotRef).ship).maxCargo - sh - g;
      const pct = (k: number): number => Math.floor((k * d) / 100);
      amt[0] = amt[0] + pct(this.rnd(5) + 30);
      amt[1] = amt[1] + pct(this.rnd(5) + 30);
      amt[2] = amt[2] + pct(this.rnd(2) + 2);
      amt[3] = amt[3] + sh;
      amt[4] = amt[4] + g;
    }
    let has = 0; for (let k = 0; k < 9; k++) { if (!amt[k]) types[k] = null; else has = 1; }
    const captains = this.captureCaptains();
    const left = Math.min(this.emptyFleetBerths().length, findFreeShipRecords(m).length, captains.length, n);
    if (left) {
      const slots = list.slice(0, n).map(B => this.combat.ship(B).slotRef);
      const picks = await this.ui.workbenches.runBattleCaptureSelect(
        this,
        { count: n, left, slots, captains },
      );
      const claimed = new Set<number>();
      for (const pick of picks ?? []) {
        if (claimed.size >= left) break;
        const i = pick.index;
        if (!Number.isInteger(i) || i < 0 || i >= n || claimed.has(i) || (this.combat.ship(list[i]).orders & ShipOrder.OUT)) continue;
        const capt = this.captureCaptains()[0];
        if (capt === undefined) break;
        if (await this.captureShip(slots[i], capt, { skipPrompt: true, customName: pick.name })) claimed.add(i);
      }
    }
    await this.closeAllWin();
    if (has) await b.distribute(types, amt);
  },

  emptyFleetBerths(): number[] {
    const places: number[] = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if ((heroShipSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === 0) places.push(i);
    }
    return places;
  },

  captureCaptains(): number[] {
    return [...new Set(collectAvailableCaptains(this.m))];
  },

  // 掳获 S；弹窗期间可用资源可能变化，提交时在任何存档写入之前重新核对。
  async captureShip(sRef: number, capt: number, opts: BattleCaptureShipOpts = {}): Promise<boolean> {
    const m = this.m, b = this.sea.b, S = shipSlotByRef(m, sRef), R = m.ship(S.ship);
    const i = this.emptyFleetBerths()[0], n = findShipRecord(m);
    if (i === undefined || n < 0 || !this.captureCaptains().includes(capt) || !S.durability ||
        (S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE || R.type === null) return false;
    const D = heroShipSlot(m, i), M = m.crewSlot(i);
    const N = m.ship(n);
    D.maxDurability = S.maxDurability; D.durability = S.durability; D.turn = S.turn; D.propulsion = S.propulsion; D.guns = S.guns;
    D.crew = Math.min(Math.trunc(S.crew / 10), R.maxCrew);
    D.ship = n; D.flags = S.flags;
    N.maxGuns = R.maxGuns; N.type = R.type; N.flags = R.flags;
    N.maxCrew = R.maxCrew; N.maxCargo = R.maxCargo;
    N.name = opts?.customName || R.name;
    M.water = 0; M.food = 0; M.material = 0; M.ammo = 0;
    M.navRatio = 25; M.lookRatio = 50; M.captain = capt; M.morale = 60;
    M.loadTotal = 0;
    for (let k = 0; k < 5; k++) { M.setCargoGoods(k, null); M.setCargoAmts(k, 0); }
    m.person(capt).role = 2;
    if (opts.skipPrompt) return true;
    b.beginWideTalk(null);
    this.c.message!(MessageId.NameCapturedShip);
    const oldName = N.name;
    const ni = b.nameInput();
    ni.prompt(2, 7);
    if ((await ni.run(N, 7)) !== 1) N.name = oldName;
    await b.closeTalk();
    return true;
  },

  // 声望
  async repute(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, b = this.sea.b;
    if (this.endReason & 1) return;
    const hero = m.globals.hero, H = m.heroPerson();
    const O = m.person(this.combat.fleet(1).admiralId === hero ? this.combat.fleet(2).admiralId : this.combat.fleet(1).admiralId);
    const hn = H.face & PersonFace.NATION_MASK, on = Math.floor(O.fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    const x = Math.min(this.rnd(5) + 3, NH.getRelations(on));
    NH.setRelations(on, NH.getRelations(on) - x);
    NO.setRelations(hn, NH.getRelations(on));
    const D = m.heroInfo();
    let s: number, w: number;
    switch (this.classify()) {
      case 2: s = 2; w = 10; break;
      case 3: s = 3; w = 6; break;
      case 4: s = 4; w = 3; break;
      case 5: s = -1; w = 90; break;
      case 6: s = -1; w = 60; break;
      default: s = 1; w = 30;
    }
    if (on !== 6) {
      const v = Math.floor(((this.rnd(5) + 10) * w) / 30);
      D.setCountryStanding(on, D.getCountryStanding(on) - Math.min(v, D.getCountryStanding(on)));
    }
    if (hn === 6) return;
    if (on !== hn) {
      if (s >= 0) D.setCountryStanding(hn, Math.min(200, ((this.rnd(5) + 5) * s) + D.getCountryStanding(hn)));
      else { const v = (this.rnd(5) + 5) * -s; D.setCountryStanding(hn, D.getCountryStanding(hn) - Math.min(v, D.getCountryStanding(hn))); }
      return;
    }
    D.setCountryStanding(hn, D.getCountryStanding(hn) - Math.min(this.rnd(5) + 10, D.getCountryStanding(hn)));
    if (D.getCountryStanding(hn) <= 40) {
      b.beginWideTalk(null);
      message(MessageId.CitizenshipRevoked); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0; H.face = (H.face & ~PersonFace.NATION_MASK) | 6;
    } else if (D.rank && D.getCountryStanding(hn) <= 70) {
      b.beginWideTalk(null);
      message(MessageId.RankRevoked); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0;
    } else return;
    m.globals.commonSec = 0; m.globals.commonChap = 0; getWorkState(m).flags &= ~(WorkFlag.CARGO_DELIVERED | WorkFlag.DONE_MASK);
  },

  // 解散指挥者 p 的舰队
  dissolve(p: number): void {
    const m = this.m, P = m.person(p), F = m.fleet(P.fleet);
    F.strength = 0; F.flags &= ~FleetFlag.AT_SEA; F.admiral = null;
    P.role = 0; P.fleet = PersonFleet.NONE; P.stayPort = this.rnd(42);
    if (P.portrait & Portrait.COMPOSED) P.face &= ~PersonFace.ACTIVE;
    for (let i = 0; i < 10; i++) fleetShipSlot(F, i).flags = 0;
  },

  async fadeOutField(): Promise<void> {
    const palette = this.c.palette!;
    await palette.fadeBlack();
  },

  // 回到海上画面
  async backToSea(): Promise<void> {
    this.sea.b.endWideTalk();
    this.ui.stage.deactivateBattleStage();
    (this.c.scr as { _battleMsg?: string | null })._battleMsg = null;
    this.c.art?.retainPortStyle?.(null);
    await this.fadeOutField();
    if (this.c.palette!.ending) return;
    await this.sea.enterSea();
  },
} satisfies ThisType<NavalBattle>;

export type ResultMethods = typeof resultMethods;
