// scenes/commands/windows.ts — Commands: 按钮、弹出菜单与情报窗
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MenuId } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { GameConst, ShipSlotFlag } from "../../model/flags.ts";
import { WorldConst, getPartySalaryUnit, heroShipSlot, personPortrait } from "../../model/world_helpers.ts";
import { cleanText } from "../../text/text_util.ts";
import { sailingWindFactor } from "../../data/fleet_tables.ts";

export const windowsMethods = {

  windFactor(relativeHeading: number, buildLevel: number): number {
    return sailingWindFactor(relativeHeading, buildLevel);
  },

  // ================= 1b8c8 后半: 指令按钮 n (0..3) =================
  async button(n: number): Promise<void> {
    const { menu } = this.c;
    const mnu = menu! as unknown as { wideAnchorCmd: number };
    mnu.wideAnchorCmd = n;
    try {
      switch (n) {
        case 0: await this.info(); break;
        case 1: await this.manage(); break;
        case 2: await this.order(); break;
        case 3: await this.nav(); break;
      }
    } finally {
      mnu.wideAnchorCmd = -1;
    }
  },

  // seg0:9396 按钮凹下

  // seg0:937e 还原 (2997)

  // 20b0c 右侧菜单 (y, 项目)
  async popMenu(y: number, items: string[], title = ""): Promise<number> {
    const m = this.c.menu! as unknown as {
      count: number;
      wideMenuTitle: string;
      listMenu(col: number, y: number, items: string[], dir?: number): Promise<number>;
    };
    m.count = items.length;                                            // [a158]
    const prevTitle = m.wideMenuTitle;
    m.wideMenuTitle = title;
    try {
      return await m.listMenu(0, y, items, 1);
    } finally {
      m.wideMenuTitle = prevTitle;
    }
  },

  // 1721f 依目前位置重新进入港口 (8c53) 或海上 (851f)
  async reenter(): Promise<void> {
    if (this.m.globals.port !== GameConst.EMPTY_SLOT) await this.p.enter();
    else await this.p.enterSea?.();
  },

  // 1b39a 时间循环中止标志
  abort(): boolean {
    const r = this.rt;
    return r.month >= 0xf0 || r.day >= 0xf0 || r.time >= 0xf0;
  },

  // 294bf
  smallWin(): void {
    if (this.b.beginWideTalk(null)) return;
    this.c.win!.open();
  },

  async waitClose(): Promise<void> {
    await this.c.menu!.waitPrompt();
    if (this.ui.primitives.hasActiveTalk()) {
      this.b.endWideTalk();
      return;
    }
    await this.c.win!.close();
  },

  dec(bts: string): string {
    return cleanText(bts);
  },

  // ================= 情报 1fd9:0e33 (20bc3) =================
  async info(initialTab = 0): Promise<void> {
    await this.ui.workbenches.runInfoHub?.(this, initialTab);
  },

  discList(first?: boolean): number {
    const m = this.m;
    const P = this.c.persons!;
    let n = 0;
    for (let i = 0; i < WorldConst.TOTAL_DISCOVERIES; i++) {
      const f = m.discovery(i).flags;
      if (!(f & 0x80) && (f & 0x40) && (f & 0x20)) {
        if (first) return 1;
        P[n++] = i;
      }
    }
    return n;
  },

  // ---- 0 自舰队情报 1d65e → 1d0e8(主角舰队) ----
  shipInfo(slot: number) {
    const m = this.m;
    const { scr } = this.c;
    const b = this.b;
    const T = this.T;
    const lab = this.c.menuItems!(MenuId.SHIP_STAT_LABELS);
    const S = heroShipSlot(m, slot);
    const M = m.crewSlot(slot);
    const cap = m.person(M.captain);
    const ship = m.ship(S.ship);
    const TR = m.shipType(ship.type);
    const tmpl = m.ship(ship.type + 0x28);
    const s16 = (v: number): number => (v << 16) >> 16;
    const sup = [Math.trunc(s16(M.water) / 10), Math.trunc(s16(M.food) / 10), s16(M.material), s16(M.ammo)];
    const cur = [S.durability, S.turn, S.propulsion, S.crew, M.morale, this.c.cargoUsed!(slot), (this.c.cargoUsed!(slot) + S.guns + S.crew) & 0xffff];   // 5d36 / 5d8b
    const max = [S.maxDurability, TR.turn, TR.propulsion, ship.maxCrew, 100, ship.maxCargo, TR.capacity];
    const fh = M.figurehead;
    const s0 = S.crew;
    const a = Math.trunc(((M.lookRatio * s0) >>> 0) / 100) & 0xffff;
    const bb = Math.trunc(((M.navRatio * s0) >>> 0) / 100) & 0xffff;
    const pct = Math.trunc((100 * cur[6]) / (s16(max[6]) || 1)) & 0xffff;
    if (this.c.art && scr.canvas) {
      const dec = (bts: string): string => this.dec(bts);
      const cannonIdx = S.flags & 7;
      const gunWeight = cannonIdx ? s16(T.cannonWeight[cannonIdx] * S.guns) : 0;
      const deckCrew = (s0 - a - bb) & 0xffff;
      const speedKt = (b.shipSpeed(slot) + 1) >> 1;
      const leftLines = [
        dec(tmpl.name),
        this.c.messageString!(MessageId.ShipInfoName, ship.name),
        this.c.messageString!(MessageId.ShipInfoCaptain, cap.givenName),
        this.c.messageString!(MessageId.ShipInfoArmament, T.cannons[cannonIdx]),
      ];
      if (cannonIdx) {
        leftLines.push(this.c.messageString!(MessageId.ShipInfoGunCount, S.guns, ship.maxGuns, gunWeight));
      }
      leftLines.push(
        this.c.composeText!(t => {
          t.message(MessageId.ShipInfoCrewAssignments);
          t.message(MessageId.ShipInfoCrewCounts, a, bb, deckCrew);
        }),
        this.c.messageString!(MessageId.ShipInfoRequiredCrew, TR.minCrew),
        this.c.composeText!(t => {
          t.message(MessageId.ShipInfoLoadRatio);
          t.message(MessageId.ShipInfoLoadPercent, pct);
        }),
        this.c.messageString!(MessageId.ShipInfoSpeed, speedKt),
      );
      const data = {
        typeId: ship.type,
        figureheadId: fh,
        supplies: sup,
        leftLines: leftLines.filter(Boolean),
        meta: {
          shipTitle: this.c.messageString!(MessageId.ShipInfoName, ship.name),
          shipClass: dec(tmpl.name),
          captainName: dec(cap.givenName),
          cannonName: dec(T.cannons[cannonIdx]),
          hasCannon: cannonIdx !== 0,
          guns: S.guns,
          maxGuns: ship.maxGuns,
          gunWeight,
          driveCrew: a,
          watchCrew: bb,
          deckCrew,
          curCrew: s0,
          minCrew: TR.minCrew,
          loadPct: pct,
          speedKt,
        },
        bars: lab.slice(0, 7).map((l, i) => ({ label: dec(l), cur: cur[i], max: s16(max[i]) })),
      };
      void this.c.art.preloadUrls([this.c.art.shipUrl(data.typeId), fh ? this.c.art.figureheadUrl(fh) : null]);
      return data;
    }
    return undefined;
  },

  // ---- 2 人物情报 1d6bf ----
  personInfo(n: number, mode: number) {
    const m = this.m;
    const g = m.globals;
    const { scr } = this.c;
    const b = this.b;
    const S0 = this.S;
    const T = this.T;
    const P = m.person(n);
    const H = m.heroInfo();
    const isHero = n === g.hero;
    let si7 = 0;
    let shipR = null;
    if (mode) {
      si7 = 0xff;
      let found = 0;
      for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
        if ((heroShipSlot(m, i).flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
        const c = m.crewSlot(i).captain;
        if (c === n) {
          found = 1;
          si7 = i;
        }
        if (!found && c === g.hero) si7 = i;
      }
      if (si7 !== 0xff) shipR = m.ship(heroShipSlot(m, si7).ship);
    }
    if (this.c.art && scr.canvas) {
      const dec = (bts: string): string => this.dec(bts);

      const fullName = this.c.messageString!(MessageId.PersonInfoFullName, P.givenName, P.familyName);
      const headerLines = [
        fullName,
        this.c.messageString!(MessageId.PersonInfoAge, P.age),
      ];
      const shipLabel = mode && si7 !== 0xff ? this.c.messageString!(MessageId.ShipInfoName, shipR!.name) : "";
      const roleLabel = mode ? dec(b.T.crewRoles[P.role]) : "";
      if (mode) {
        const shipTxt = si7 !== 0xff ? this.c.messageString!(MessageId.ShipNameWithSuffix, shipR!.name) : "";
        const roleTxt = this.c.messageString!(MessageId.PersonInfoName, b.T.crewRoles[P.role]);
        headerLines.push([shipTxt, roleTxt].filter(Boolean).join("  "));
      }
      const detailLines: string[] = [];
      let titleLabel = "";
      let titleValue = "";
      let salary: number | null = null;
      if (mode) {
        if (isHero) {
          const ti = H.rank;
          if (m.isGaiden && g.hero === 1) {
            const prNames = ["见习海盗", "战士", "猛士", "英雄"];
            titleLabel = "海盗等级";
            titleValue = prNames[Math.max(0, Math.min(3, ti))];
            detailLines.push(`${titleLabel}  ${titleValue}`);
          } else {
            titleLabel = this.c.messageString!(MessageId.PersonInfoRank).replace(/[/／:：\s]+$/g, "") || "爵位";
            titleValue = ti
              ? dec(g.hero === 5 ? b.T.ottomanTitles[ti] : b.T.titles[ti])
              : (this.c.messageString!(MessageId.PersonInfoNoRank).trim() || "无");
            detailLines.push(this.c.composeText!(t => {
              t.message(MessageId.PersonInfoRank);
              if (ti) t.printf(S0.piTitle, g.hero === 5 ? b.T.ottomanTitles[ti] : b.T.titles[ti]);
              else t.message(MessageId.PersonInfoNoRank);
            }));
          }
        } else {
          for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
            if (m.partyCrew(i) === n) {
              salary = 10 * getPartySalaryUnit(m, i);
              detailLines.push(this.c.messageString!(MessageId.PersonInfoSalary, salary!));
              break;
            }
          }
        }
      }
      detailLines.push(
        this.c.messageString!(MessageId.PersonInfoNavigationLevel, P.navLevel) + "  " + this.c.messageString!(MessageId.PersonInfoNavigationExperience, P.navExp),
        this.c.messageString!(MessageId.PersonInfoBattleLevel, P.battleLevel) + "  " + this.c.messageString!(MessageId.PersonInfoBattleExperience, P.battleExp),
        this.c.messageString!(MessageId.PersonInfoNationality, this.p.nations[P.face & 0x0f]),
        this.c.messageString!(MessageId.PersonInfoSkills),
        T.skills.map((sk, i) => ((P.skills & (0x10 >> i)) ? "○ " : "· ") + dec(sk)).join("   "),
      );
      const faceId = (P.portrait & 0xc000) ? 0 : (P.portrait & 0xff);
      void this.c.art.loadImage(this.c.art.portraitUrl(faceId));
      return {
        faceId,
        personPortraitData: personPortrait(P),
        headerLines: headerLines.filter(Boolean),
        stats: b.T.stats.slice(0, 7).map((lb, i) => ({ label: dec(lb), val: P.getStats(i) })),
        detailLines: detailLines.filter(Boolean),
        meta: {
          isHero,
          mode: Boolean(mode),
          fullName,
          age: P.age,
          shipName: shipLabel,
          roleLabel,
          titleLabel,
          titleValue,
          salary,
          loyalty: P.loyalty,
          navLevel: P.navLevel,
          navExp: P.navExp,
          battleLevel: P.battleLevel,
          battleExp: P.battleExp,
          nation: dec(this.p.nations[P.face & 0x0f]),
          skills: T.skills.map((sk, i) => ({ label: dec(sk), owned: Boolean(P.skills & (0x10 >> i)) })),
        },
      };
    }
    return undefined;
  },
} satisfies ThisType<Commands>;

export type WindowsMethods = typeof windowsMethods;
