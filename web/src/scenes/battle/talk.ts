// scenes/battle/talk.ts — NavalBattle: 对话窗、交涉与逃走
// 这组方法由 battle.ts 的 mixinMethods 挂到 NavalBattle.prototype 上； 方法里的 this 即 NavalBattle（ThisType）。
import type { NavalBattle } from "../battle.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { StorySession } from "../../game/story/session.ts";
import type { PersonView } from "../../model/schema_views.ts";
import { heroShipSlot, personByRef } from "../../model/world_helpers.ts";
import { btS16 } from "./util.ts";
import { BattleEndReason } from "./types.ts";

export const talkMethods = {

  // bcfa 淡入战场调色盘 (DS:9c76)；原版随后开始水面的调色盘循环 16ee(DS:9c6e, 4, 0x10), 现代海战画面不使用索引色, 不再模拟
  async fadeIn(): Promise<void> {
    const palette = this.c.palette!;
    await palette.fadeTo(palette.table("battle"));
  },

  // ================= 开战前的对话 fcdb =================
  // f95d: 剧本窗口 n (2e09:3c76) + 头像 (2e09:3e62 = 31ef2: 目前窗口的头像位置画人物记录 R)
  async talkWin(n: number, R: number | PersonView): Promise<{ op_win_close(): Promise<void> }> {
    const P = typeof R === "number" ? personByRef(this.m, R) : R;
    if (this.sea.b.beginWideTalk(() => {
      const id = P.id;
      return this.sea.b.resolvePersonPortrait(id);
    })) {
      return { op_win_close: async () => { this.sea.b.endWideTalk(); } };
    }
    const sc = (this.c.events ??= new StorySession(this.c)) as StorySession & {
      op_win_open?: (arg: { win: number }) => Promise<void>;
      op_win_close?: () => Promise<void>;
      cur?: number;
      W?: (idx: number) => { faceX: number; faceY: number };
    };
    await sc.init();
    await sc.op_win_open?.({ win: n });
    return { op_win_close: async () => { await sc.op_win_close?.(); } };
  },

  async closeAllWin(): Promise<void> {
    await this.ui.primitives.closeTalkOrFallback();
  },
   // 2e09:3d2b

  async parley(arg: number): Promise<number> {
    return this.combat.fleet(1).admiralId === this.m.globals.hero ? this.parleyHero(arg) : this.parleyEnemy();
  },

  // f972 主角开战: 对方是海盗 (舰队 / 10 = 6 或 +31 & 0f = 6) → 0x32b (剧本开战时 0x32a) …; 其他 → 0x32c, 对方 0x32e / 0x330 / 0x32f (是 → [9bfb] = 2, 不打)
  async parleyHero(arg: number): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, H = wm.heroPerson();
    let di = 0;
    const si = wm.person(this.combat.fleet(2).admiralId);
    let f = si.fleet;
    if ((si.face & 0x0f) === 6) f = 0x3c;
    await this.talkWin(2, H);
    let m: number;
    if (Math.floor(f / 10) === 6) {
      message(arg ? 0x32a : 0x32b, si.givenName, si.familyName);
      await menu.waitPrompt();
      await this.talkWin(1, si);
      m = 0x32d;
    } else {
      message(MessageId.BattleDemandStop); await menu.waitPrompt();
      await this.talkWin(1, si);
      if (f % 10 !== 0 && f % 10 < 5) {
        if (((this.combat.enemyStrength * 3) & 0xffff) >>> 1 < this.combat.friendlyStrength) {
          message(MessageId.BattleEnemyOffersSurrender);
          di = await menu.yesNo();
          if (di) this.endReason = BattleEndReason.EnemyRetreated;
          await this.closeAllWin();
          return di;
        }
        m = 0x330;
      } else m = 0x32e;
    }
    message(m); await menu.waitPrompt();
    await this.closeAllWin();
    return di;
  },

  // fa5b 对方开战
  async parleyEnemy(): Promise<number> {
    const wm = this.m, message = this.c.message!, menu = this.c.menu!, b = this.sea.b, nations = this.nations, H = wm.heroPerson();
    let di = 0;
    const si = wm.person(this.combat.fleet(1).admiralId);
    let f = si.fleet;
    if ((si.face & 0x0f) === 6) f = 0x3c;
    await this.talkWin(1, si);
    if (Math.floor(f / 10) === 6) message(MessageId.BattlePirateDemand);
    else if (wm.fleet(f).mission === 3) message(MessageId.BattleTreasonArrest, H.familyName, nations[Math.floor(si.fleet / 10)]);
    else message(MessageId.BattleEnemyNationThreat, nations[H.face & 0x0f]);
    await menu.waitPrompt();
    b.crewSpeaks();                                                     // 909b
    message(((this.combat.friendlyStrength * 3) & 0xffff) >>> 1 >= this.combat.enemyStrength ? 0x335 : 0x334);
    menu.wideMenuTitle = "战前抉择";
    const r = await menu.popupMenu(this.c.menuItems!(MenuId.BATTLE_PARLEY), 0);         // 2e09:57aa(0x36) + 0fea:46ec (3 项)
    menu.wideMenuTitle = "";
    await b.closeTalk();                                                // 796d
    if (r === 1) {
      b.crewSpeaks();
      const x = this.rnd(0x96);
      if (H.navLevel + H.getStats(7) > x) { message(MessageId.BattleEscapeSuccess); this.endReason = BattleEndReason.PlayerRetreated; di = 1; }
      else message(MessageId.BattleEscapeFailed);
      await menu.waitPrompt(); await b.closeTalk();
    } else if (r === 2) {
      await this.talkWin(1, si);
      let keep: number;
      if (Math.floor(f / 10) !== 6) {
        message(MessageId.BattleConfiscateCargo);
        b.money = Math.trunc(b.money * 2 / 3);                          // 解限后两倍可超出有符号 32 位
        keep = 2;
      } else {
        message(MessageId.BattlePirateCapture); await menu.waitPrompt();
        await this.talkWin(1, si);
        const m = b.money;
        if (m < 1000) { message(MessageId.BattlePirateGivesGold); b.money = m + 1000; }
        else if (m < 10000) message(MessageId.BattlePirateLeavesGold);
        else { message(MessageId.BattlePirateLeavesFiveThousand); b.money = 5000; }
        keep = 0;
      }
      await menu.waitPrompt();
      for (let i = 0; i < 10; i++) {
        if ((heroShipSlot(wm, i).flags & 0x30) !== 0x10) continue;
        const M = wm.crewSlot(i);
        for (let k = 0; k < 5; k++) {
          const v = Math.trunc((btS16(M.getCargoAmts(k)) * keep) / 3);
          M.setCargoAmts(k, v);
          if (!(v & 0xffff)) M.setCargoGoods(k, 0xff);
        }
      }
      this.endReason = BattleEndReason.PlayerSurrendered; di = 1;
    }
    await this.closeAllWin();
    return di;
  },

  // f89e 双方战力差距大 ([9d40] + 20 ≤ [9d42]) 时, 主角方旗舰之后忠诚 (+2b) < 40 的船长带船离队
  async desert(): Promise<void> {
    if (((this.combat.friendlyStrength + 0x14) & 0xffff) > this.combat.enemyStrength) return;
    const m = this.m, message = this.c.message!, menu = this.c.menu!;
    let E = 1;
    for (let dx = 0; dx < 4; dx++, E++) if (this.combat.fleet(E).fleetRef === this.heroFleet) break;
    let prev = this.combat.fleet(E).flagshipId;
    for (let si = this.combat.ship(prev).nextShipId; si; si = this.combat.ship(prev).nextShipId) {
      const P = personByRef(m, this.combat.ship(si).captainRef);
      if (P.loyalty >= 0x28) { prev = si; continue; }
      const sc = await this.talkWin(2, P);
      message(MessageId.CrewRequestsEscapeTime + (P.flags >> 6), P.familyName);
      await menu.waitPrompt();
      await sc.op_win_close();                                          // 2e09:3cce
      this.leave(this.heroSlotIndex(si));                               // eb9e → eb3f
      this.combat.ship(prev).nextShipId = (this.combat.ship(si).nextShipId) & 65535;
      this.combat.terrain[this.combat.ship(si).cell] &= 0x1f;
    }
  },

  // eb3f 主角舰队第 i 艘的船长离队
  leave(i: number): void {
    const m = this.m, M = m.crewSlot(i), cap = M.captain, P = m.person(cap);
    for (let k = 0; k < 0x1e; k++) if (m.partyCrew(k) === cap) m.setPartyCrew(k, 0xff);
    this.sea.b.removeShip(i);                                           // seg0:5deb
    P.role = 0; P.fleet = 0xff; P.stayPort = this.rnd(0x36) + 3;
  },
} satisfies ThisType<NavalBattle>;

export type TalkMethods = typeof talkMethods;
