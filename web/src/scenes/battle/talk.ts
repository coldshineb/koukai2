// scenes/battle/talk.ts — NavalBattle: 对话窗、交涉与逃走
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { GameConst, MenuId, PersonFleet, ShipSlotFlag, PersonFace } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { heroShipSlot, personByRef, setPartySalaryUnit } from "../../model/world_helpers.ts";
import { BattleEndReason } from "./types.ts";
import { BattleCell } from "../../model/battle_state.ts";

export const talkMethods = {

  // 淡入战场调色盘；原版随后开始水面的调色盘循环, 现代海战画面不使用索引色, 不再模拟
  async fadeIn(): Promise<void> {
    const palette = this.c.palette!;
    await palette.fadeTo(palette.table("battle"));
  },

  // 开战前的对话
  // 剧本窗口 n + 头像 (目前窗口的头像位置画人物记录 R)
  async talkWin(_n: number, R: number | PersonView): Promise<{ op_win_close(): Promise<void> }> {
    const P = typeof R === "number" ? personByRef(this.m, R) : R;
    this.sea.b.beginWideTalk(() => this.sea.b.resolvePersonPortrait(P.id));
    return { op_win_close: async () => { this.sea.b.endWideTalk(); } };
  },

  async closeAllWin(): Promise<void> {
    this.ui.primitives.endTalk();
  },

  async parley(arg: number): Promise<number> {
    return this.combat.fleet(1).admiralId === this.m.globals.hero ? this.parleyHero(arg) : this.parleyEnemy();
  },

  // 主角开战: 对方是海盗 (舰队 / 10 = 6 或 +31 & 0f = 6) → 0x32b (剧本开战时 0x32a) …; 其他 → 0x32c, 对方 0x32e / 0x330 / 0x32f (是, 不打)
  async parleyHero(arg: number): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, H = wm.heroPerson();
    let result = 0;
    const enemy = wm.person(this.combat.fleet(2).admiralId);
    let f = enemy.fleet;
    if ((enemy.face & PersonFace.NATION_MASK) === 6) f = 60;
    await this.talkWin(2, H);
    let m: number;
    if (Math.floor(f / 10) === 6) {
      message(arg ? 0x32a : 0x32b, enemy.givenName, enemy.familyName);
      await menu.waitPrompt();
      await this.talkWin(1, enemy);
      m = 0x32d;
    } else {
      message(MessageId.BattleDemandStop); await menu.waitPrompt();
      await this.talkWin(1, enemy);
      if (f % 10 !== 0 && f % 10 < 5) {
        if ((this.combat.enemyStrength * 3) >>> 1 < this.combat.friendlyStrength) {
          message(MessageId.BattleEnemyOffersSurrender);
          result = await menu.yesNo();
          if (result) this.endReason = BattleEndReason.EnemyRetreated;
          await this.closeAllWin();
          return result;
        }
        m = 0x330;
      } else m = 0x32e;
    }
    message(m); await menu.waitPrompt();
    await this.closeAllWin();
    return result;
  },

  // 对方开战
  async parleyEnemy(): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, b = this.sea.b, nations = this.nations, H = wm.heroPerson();
    let fled = 0;
    const enemy = wm.person(this.combat.fleet(1).admiralId);
    let f = enemy.fleet;
    if ((enemy.face & PersonFace.NATION_MASK) === 6) f = 60;
    await this.talkWin(1, enemy);
    if (Math.floor(f / 10) === 6) message(MessageId.BattlePirateDemand);
    else if (wm.fleet(f).mission === 3) message(MessageId.BattleTreasonArrest, H.familyName, nations[Math.floor(enemy.fleet / 10)]);
    else message(MessageId.BattleEnemyNationThreat, nations[H.face & PersonFace.NATION_MASK]);
    await menu.waitPrompt();
    b.crewSpeaks();
    message((this.combat.friendlyStrength * 3) >>> 1 >= this.combat.enemyStrength ? 0x335 : 0x334);
    menu.wideMenuTitle = "战前抉择";
    const r = await menu.popupMenu(this.c.menuItems!(MenuId.BATTLE_PARLEY), 0);         // (3 项)
    menu.wideMenuTitle = "";
    await b.closeTalk();
    if (r === 1) {
      b.crewSpeaks();
      const x = this.rnd(150);
      if (H.navLevel + H.getStats(7) > x) { message(MessageId.BattleEscapeSuccess); this.endReason = BattleEndReason.PlayerRetreated; fled = 1; }
      else message(MessageId.BattleEscapeFailed);
      await menu.waitPrompt(); await b.closeTalk();
    } else if (r === 2) {
      await this.talkWin(1, enemy);
      let keep: number;
      if (Math.floor(f / 10) !== 6) {
        message(MessageId.BattleConfiscateCargo);
        b.money = Math.trunc(b.money * 2 / 3);                          // 解限后两倍可超出有符号 32 位
        keep = 2;
      } else {
        message(MessageId.BattlePirateCapture); await menu.waitPrompt();
        await this.talkWin(1, enemy);
        const m = b.money;
        if (m < 1000) { message(MessageId.BattlePirateGivesGold); b.money = m + 1000; }
        else if (m < 10000) message(MessageId.BattlePirateLeavesGold);
        else { message(MessageId.BattlePirateLeavesFiveThousand); b.money = 5000; }
        keep = 0;
      }
      await menu.waitPrompt();
      for (let i = 0; i < 10; i++) {
        if ((heroShipSlot(wm, i).flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
        const M = wm.crewSlot(i);
        for (let k = 0; k < 5; k++) {
          const v = Math.trunc((M.getCargoAmts(k) * keep) / 3);
          M.setCargoAmts(k, v);
          if (!v) M.setCargoGoods(k, null);
        }
      }
      this.endReason = BattleEndReason.PlayerSurrendered; fled = 1;
    }
    await this.closeAllWin();
    return fled;
  },

  // 双方战力差距大时, 主角方旗舰之后忠诚 (+2b) < 40 的船长带船离队
  async desert(): Promise<void> {
    if ((this.combat.friendlyStrength + 20) > this.combat.enemyStrength) return;
    const m = this.m, message = this.c.message!, menu = this.c.menu!;
    let E = 1;
    for (let i = 0; i < 4; i++, E++) if (this.combat.fleet(E).fleetRef === this.heroFleet) break;
    let prev = this.combat.fleet(E).flagshipId;
    for (let ship = this.combat.ship(prev).nextShipId; ship; ship = this.combat.ship(prev).nextShipId) {
      const P = personByRef(m, this.combat.ship(ship).captainRef);
      if (P.loyalty >= 40) { prev = ship; continue; }
      const sc = await this.talkWin(2, P);
      message(MessageId.CrewRequestsEscapeTime + (P.flags >> 6), P.familyName);
      await menu.waitPrompt();
      await sc.op_win_close();
      this.leave(this.heroSlotIndex(ship));
      this.combat.ship(prev).nextShipId = this.combat.ship(ship).nextShipId;
      this.combat.terrain[this.combat.ship(ship).cell] &= BattleCell.TILE_MASK;
    }
  },

  // 主角舰队第 i 艘的船长离队
  leave(i: number): void {
    const m = this.m, M = m.crewSlot(i), cap = M.captain, P = m.person(cap);
    for (let k = 0; k < GameConst.PARTY_SLOTS; k++) if (m.partyCrew(k) === cap) {
      m.setPartyCrew(k, null);
      setPartySalaryUnit(m, k, 0);
    }
    this.sea.b.removeShip(i);
    P.role = 0; P.fleet = PersonFleet.NONE; P.stayPort = this.rnd(54) + 3;
  },
} satisfies ThisType<NavalBattle>;

export type TalkMethods = typeof talkMethods;
