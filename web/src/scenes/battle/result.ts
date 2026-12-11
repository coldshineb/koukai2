// scenes/battle/result.ts — NavalBattle: 结算：剧本、战利品、俘虏、声望与回到海上
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MessageId } from "../../text/message_ids.ts";
import { StorySession } from "../../game/story/session.ts";
import { FleetFlag, GameConst, ShipSlotFlag } from "../../model/flags.ts";
import { appendTradeLog, collectAvailableCaptains, findFreeShipRecords, findShipRecord, fleetByRef, fleetShipSlot, getCountryExtra, getFleetOfficer, getWorkState, heroShipSlot, shipSlotByRef } from "../../model/world_helpers.ts";
import type { PrintfArg } from "../../text/printf.ts";
import { btS16, btUmin, btSdiv32 } from "./util.ts";
import type { BattleCaptureShipOpts } from "./types.ts";

export const resultMethods = {

  async scWin(n: number): Promise<StorySession> {
    const sc = (this.c.events ??= new StorySession(this.c)) as StorySession & {
      op_win_open?: (arg: { win: number }) => Promise<void>;
    };
    await sc.init();
    await sc.op_win_open?.({ win: n });
    return sc;
  },
   // 2e09:3c76

  // 10679 结果消息
  async result(other: number): Promise<void> {
    const m = this.m;
    const message = this.c.message!;
    const menu = this.c.menu!;
    const bgm = this.c.bgm;
    const win = this.c.win!;
    const rt = this.c.rt!;
    const palette = this.c.palette!;
    const b = this.sea.b, H = m.heroPerson();
    const r = this.endReason;
    if (r === 8) return;
    let si = 3, loot = 0;
    const P = m.person(other), f = P.fleet, F = m.fleet(f);
    const say = async (n: number, ...a: PrintfArg[]): Promise<void> => { message(n, ...a); await menu.waitPrompt(); await b.closeTalk(); };
    const sayCard = async (picId: number | null, title: string, n: number, ...a: PrintfArg[]): Promise<void> => {
      if (await this.ui.primitives.showStoryCard(() => ({
        picId,
        title,
        text: this.c.messageString!(n, ...a),
      }))) return;
      win.open();
      await say(n, ...a);
    };
    const Y = (rt.year & 0xff) + 0x5dd, Mo = (rt.month & 0xff) + 1, D = (rt.day & 0xff) + 1;
    switch (r) {
      case 0: case 2: case 4: case 6: {
        appendTradeLog(m, rt, 2, f, 0, 0, 0);                           // 1e285 交易记录 种类 2 (海战)
        loot = r !== 2 ? 1 : 0;
        if (loot) {
          bgm.playSong(0x15);                                           // 9670(0x15) + 96eb(0): 胜利短曲只播一次
          await sayCard(0x35, "海战胜利", 0x341, H.givenName, H.familyName, this.nations[Math.floor(f / 10)], Y, Mo, D);
          bgm.playSong(0x11);
          si = 3;
        } else { await sayCard(0x36, "战斗结束", 0x235); si = 1; }
        if ((H.face & 0x0f) === 6) si *= 3;
        else { const c = this.classify(); if (c === 2) si <<= 1; else if (c === 3) si *= 3; else if (c === 4) si <<= 2; }
        const A = m.heroInfo(), lv = P.battleLevel;
        const v = ((((btUmin(lv, 0x1e) * btUmin(lv, 0x0f)) & 0xffff) * si) + 0xc8) & 0xffff;
        A.pirateFame = btUmin(0xc350, (A.pirateFame + v) & 0xffff);
        break;
      }
      case 1:
        appendTradeLog(m, rt, 2, f, 0, 0, 1); await sayCard(0x37, "日落休战", 0x233);
        break;
      case 3: case 9:
        if (r === 9 && !(F.flags & FleetFlag.SCENARIO) && F.mission !== 7) this.sea.ai.goPort(0, F.homePort, F.ref);   // 2e09:5891 回母港
        appendTradeLog(m, rt, 2, f, 0, 0, 2); await sayCard(0x36, r === 3 ? "撤离战场" : "向敌投降", r === 3 ? 0x234 : 0x236);
        for (let i = 0; i < 10; i++) {
          if ((heroShipSlot(m, i).flags & 0x30) !== 0x10) continue;
          const C = m.person(m.crewSlot(i).captain);
          if (C.ref === H.ref || C.loyalty >= 0x28) continue;
          b.crewSpeaks(); await say(MessageId.FleetShipNotVisible, C.familyName);          // 909b
          this.leave(i);                                                // eb3f
        }
        break;
      case 5: case 7:
        bgm.playSong(0x14);
        await sayCard(0x38, "海战战败", 0x3f9, Y, Mo, D, H.givenName, H.familyName, H.givenName, H.familyName);
        await this.fadeOutField();                                      // bd26
        palette.ending = 0x1a;                                          // [03ea] = 0x1a → 1764f (clock.ts ending)
        break;
    }
    if (loot) await this.loot();                                        // 10513
  },

  // fea0 战斗的分类
  classify(): number {
    const m = this.m, hn = m.heroPerson().face & 0x0f, hero = m.globals.hero;
    let r = 0;
    for (let i = 0; i < 0x14; i++) if (((hn - m.inventory(i)) & 0xff) === 0xe3) r = 1;
    const on = Math.floor(m.person(this.combat.fleet(1).admiralId === hero ? this.combat.fleet(2).admiralId : this.combat.fleet(1).admiralId).fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    if (r) {
      if (NH.getRelations(on) <= 0x28) r = 2;
      if (NO.getTreaties(hn) & 0x10) r = 3;
      if (getCountryExtra(NH).rival === on) r = 4;
      if (NH.getRelations(on) >= 0x3c) r = 5;
      if (NH.getTreaties(on) & 0x20) r = 6;
    }
    return r;
  },

  // 10513 战利品
  async loot(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, b = this.sea.b;
    let E = 0;
    if (this.combat.fleet(1).fleetRef === this.heroFleet) E = 2;
    if (this.combat.fleet(2).fleetRef === this.heroFleet) E = 1;
    if (!E) return;
    let item = 0xff;
    const F = fleetByRef(m, this.combat.fleet(E).fleetRef);
    if (!(this.combat.ship(this.combat.fleet(E).flagshipId).affiliation & 0x80)) {
      const L: number[] = []; for (let i = 0; i < 0x14; i++) if (m.inventory(i) !== 0xff) L.push(m.inventory(i));
      b.setPersons(L);                                                  // 13146 → [0538]
      if (L.length < 0x14) item = getFleetOfficer(F, 0);
    }
    const money = (((F.funds + 1) & 0xffff) * 100) >>> 0;
    if (!b.beginWideTalk(null)) win.open();
    message(MessageId.LootGold, money);
    if (item !== 0xff) {
      message(MessageId.LootItem, m.item(item).name);                           // 5cde
      for (let i = 0; i < 0x14; i++) if (m.inventory(i) === 0xff) { m.setInventory(i, item); break; }
    }
    message(MessageId.LootReceivedSuffix);
    b.money += money;
    await menu.waitPrompt(); await b.closeTalk();
    await this.capture(E);                                              // 10138
  },

  // 10138 剩余货物与掳获
  async capture(E: number): Promise<void> {
    const m = this.m, b = this.sea.b;
    const list = new Array<number>(10).fill(0); let n = 0, t = 0;
    for (let B = this.combat.fleet(E).flagshipId; B; B = this.combat.ship(B).nextShipId) {
      if (!shipSlotByRef(m, this.combat.ship(B).slotRef).durability) continue;     // 耐久 0 (击沉)
      t++;                                                            // 撤出或不在视野的船保留自己的货物份额
      if (this.combat.ship(B).orders & 0x40) continue;
      const [x, y] = this.pos(B);
      if (this.inView(x, y)) list[n++] = B;                             // be86
    }
    if (!n) return;
    let cap = 0; for (let i = 0; i < n; i++) cap = (cap + m.ship(shipSlotByRef(m, this.combat.ship(list[i]).slotRef).ship).maxCargo) & 0xffff;
    const f = m.person(this.combat.fleet(E).admiralId).fleet, F = fleetByRef(m, this.combat.fleet(E).fleetRef);
    const g16 = (): number => btS16(F.cargoAmt);
    if (F.cargoGood !== 0xff) F.cargoAmt = btSdiv32(Math.imul(g16(), n), t) & 0xffff;   // 3722
    else if (this.rnd(2) && f % 10 && f % 10 < 5) {
      F.cargoAmt = cap;
      if (this.rnd(10)) F.cargoGood = this.rnd(6) + 10;
      else { F.cargoGood = this.rnd(7) + 0x1a; F.cargoAmt = Math.trunc(g16() / 4) & 0xffff; }
      F.cargoAmt = Math.trunc(g16() / 5) & 0xffff;
    } else F.cargoAmt = 0;
    const g = Math.trunc(g16() / n) & 0xffff;
    const types = [0x80, 0x81, 0x82, 0x83, F.cargoGood, 0xff, 0xff, 0xff, 0xff], amt = new Array<number>(9).fill(0);
    for (let i = 0; i < n; i++) {
      const B = list[i], sh = this.combat.ship(B).ammo;
      const d = (m.ship(shipSlotByRef(m, this.combat.ship(B).slotRef).ship).maxCargo - sh - g) & 0xffff;
      const pct = (k: number): number => Math.floor(((k * d) & 0xffff) / 100);
      amt[0] = (amt[0] + pct(this.rnd(5) + 0x1e)) & 0xffff;
      amt[1] = (amt[1] + pct(this.rnd(5) + 0x1e)) & 0xffff;
      amt[2] = (amt[2] + pct(this.rnd(2) + 2)) & 0xffff;
      amt[3] = (amt[3] + sh) & 0xffff;
      amt[4] = (amt[4] + g) & 0xffff;
    }
    let has = 0; for (let k = 0; k < 9; k++) { if (!amt[k]) types[k] = 0xff; else has = 1; }
    const captains = this.captureCaptains();
    const left = Math.min(this.emptyFleetBerths().length, findFreeShipRecords(m).length, captains.length, n);
    if (left) {
      const slots = list.slice(0, n).map(B => this.combat.ship(B).slotRef);
      for (let i = 0; i < n; i++) this.c.persons![i] = shipSlotByRef(m, slots[i]).ship;
      const picks = await this.ui.workbenches.runBattleCaptureSelect(
        this,
        { count: n, left, slots, captains },
      );
      const claimed = new Set<number>();
      for (const pick of picks ?? []) {
        if (claimed.size >= left) break;
        const i = pick.index;
        if (!Number.isInteger(i) || i < 0 || i >= n || claimed.has(i) || (this.combat.ship(list[i]).orders & 0x40)) continue;
        const capt = this.captureCaptains()[0];
        if (capt === undefined) break;
        if (await this.captureShip(slots[i], capt, { skipPrompt: true, customName: pick.name })) claimed.add(i);
      }
    }
    await this.closeAllWin();                                           // 2e09:3d2b
    if (has) await b.distribute(Uint8Array.from(types), Uint16Array.from(amt));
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

  // ffc1 掳获 S；弹窗期间可用资源可能变化，提交时在任何存档写入之前重新核对。
  async captureShip(sRef: number, capt: number, opts: BattleCaptureShipOpts = {}): Promise<boolean> {
    const m = this.m, b = this.sea.b, S = shipSlotByRef(m, sRef), R = m.ship(S.ship);
    const i = this.emptyFleetBerths()[0], n = findShipRecord(m);
    if (i === undefined || n < 0 || !this.captureCaptains().includes(capt) || !S.durability ||
        (S.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE || R.type === GameConst.EMPTY_SLOT) return false;
    const D = heroShipSlot(m, i), M = m.crewSlot(i);
    const N = m.ship(n);
    D.maxDurability = S.maxDurability; D.durability = S.durability; D.turn = S.turn; D.propulsion = S.propulsion; D.guns = S.guns;
    D.crew = btUmin(Math.trunc(btS16(S.crew) / 10) & 0xffff, R.maxCrew);
    D.ship = n; D.flags = S.flags;
    N.maxGuns = R.maxGuns; N.type = R.type; N.flags = R.flags;
    N.maxCrew = R.maxCrew; N.maxCargo = R.maxCargo;
    N.name = opts?.customName || R.name;
    M.water = 0; M.food = 0; M.material = 0; M.ammo = 0;
    M.navRatio = 0x19; M.lookRatio = 0x32; M.captain = capt; M.morale = 0x3c;
    M.loadTotal = 0;
    for (let k = 0; k < 5; k++) { M.setCargoGoods(k, 0xff); M.setCargoAmts(k, 0); }
    m.person(capt).role = 2;
    if (opts.skipPrompt) return true;
    if (!b.beginWideTalk(null)) await this.scWin(0);
    this.c.message!(MessageId.NameCapturedShip);
    const oldName = N.name;
    const ni = b.nameInput();
    ni.prompt(2, 7);
    if ((await ni.run(N, 7)) !== 1) N.name = oldName;
    await b.closeTalk();
    return true;
  },

  // 10984 声望
  async repute(): Promise<void> {
    const m = this.m, message = this.c.message!, menu = this.c.menu!, win = this.c.win!, b = this.sea.b;
    if (this.endReason & 1) return;
    const hero = m.globals.hero, H = m.heroPerson();
    const O = m.person(this.combat.fleet(1).admiralId === hero ? this.combat.fleet(2).admiralId : this.combat.fleet(1).admiralId);
    const hn = H.face & 0x0f, on = Math.floor(O.fleet / 10);
    const NH = m.country(hn), NO = m.country(on);
    const x = btUmin(this.rnd(5) + 3, NH.getRelations(on));
    NH.setRelations(on, NH.getRelations(on) - x);
    NO.setRelations(hn, NH.getRelations(on));
    const D = m.heroInfo();
    let s: number, w: number;
    switch (this.classify()) {
      case 2: s = 2; w = 0x0a; break;
      case 3: s = 3; w = 6; break;
      case 4: s = 4; w = 3; break;
      case 5: s = -1; w = 0x5a; break;
      case 6: s = -1; w = 0x3c; break;
      default: s = 1; w = 0x1e;
    }
    if (on !== 6) {
      const v = Math.floor((((this.rnd(5) + 0x0a) * w) & 0xffff) / 0x1e);
      D.setCountryStanding(on, D.getCountryStanding(on) - btUmin(v, D.getCountryStanding(on)));
    }
    if (hn === 6) return;
    if (on !== hn) {
      if (s >= 0) D.setCountryStanding(hn, btUmin(0xc8, ((((this.rnd(5) + 5) * s) & 0xffff) + D.getCountryStanding(hn)) & 0xffff));
      else { const v = ((this.rnd(5) + 5) * -s) & 0xffff; D.setCountryStanding(hn, D.getCountryStanding(hn) - btUmin(v, D.getCountryStanding(hn))); }
      return;
    }
    D.setCountryStanding(hn, D.getCountryStanding(hn) - btUmin(this.rnd(5) + 0x0a, D.getCountryStanding(hn)));
    if (D.getCountryStanding(hn) <= 0x28) {
      if (!b.beginWideTalk(null)) win.open();
      message(MessageId.CitizenshipRevoked); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0; H.face = (H.face & 0xf0) | 6;
    } else if (D.rank && D.getCountryStanding(hn) <= 0x46) {
      if (!b.beginWideTalk(null)) win.open();
      message(MessageId.RankRevoked); await menu.waitPrompt(); await b.closeTalk();
      D.rank = 0;
    } else return;
    m.globals.commonSec = 0; m.globals.commonChap = 0; getWorkState(m).flags &= 0xf8;
  },

  // ff62 解散指挥者 p 的舰队
  dissolve(p: number): void {
    const m = this.m, P = m.person(p), F = m.fleet(P.fleet);
    F.strength = 0; F.flags &= 0xfe; F.admiral = 0xff;
    P.role = 0; P.fleet = 0xff; P.stayPort = this.rnd(0x2a);
    if (P.portrait & 0xc000) P.face &= 0xdf;
    for (let i = 0; i < 10; i++) fleetShipSlot(F, i).flags = 0;
  },

  // bd26
  async fadeOutField(): Promise<void> {
    const palette = this.c.palette!;
    await palette.fadeBlack();
  },

  // ff5c / 19ba1 / 851f 回到海上画面
  async backToSea(): Promise<void> {
    this.sea.b.endWideTalk();
    this.ui.stage.deactivateBattleStage();
    (this.c.scr as { _battleMsg?: string | null })._battleMsg = null;
    this.c.art?.retainPortStyle?.(null);
    await this.fadeOutField();                                          // bd26
    if (this.c.palette!.ending) return;
    await this.sea.enterSea();
  },
} satisfies ThisType<NavalBattle>;

export type ResultMethods = typeof resultMethods;
