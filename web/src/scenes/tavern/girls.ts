// scenes/tavern/girls.ts — 酒馆: 酒吧女郎：同行、赠礼与调查
// 这组方法由 buildings.ts 的 mixinMethods 挂到 Buildings.prototype 上；方法里的 this 即 Buildings（ThisType）。
import { MenuId, DiscoveryFlag, FleetFlag, GameConst, ItemFlag, ItemKind, WorkKind, PersonFace, BarmaidFlag, DailyFlag, BarmaidQuest } from "../../model/flags.ts";
import { MessageId } from "../../text/message_ids.ts";
import { colonyEntry } from "../../game/list_rows.ts";
import { barmaidByRef } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import type { TextSink } from "../../ports/context.ts";
import type { Buildings } from "../buildings.ts";
import type { GirlDialogue } from "./types.ts";

export const girlsMethods = {

  // 女郎招呼
  async girlHello(this: Buildings): Promise<void> {
    const m = this.m;
    if (!(m.heroPerson().face & PersonFace.FEMALE)) return;
    const g = barmaidByRef(m, this.girl);
    this.talkGirl(this.girlFace(), g.ref);
    this.talkMessage2(g.quest !== null && g.questDays === 0 ? 0x133 : 0x134);
    await this.wait();
    await this.closeTalk();
  },

  // 酒馆: 酒吧女郎
  girlFace(this: Buildings): number { return this.girl - 1 + 97; },

  girlOffersVoyageGift(this: Buildings): boolean { return !(this.m.heroPerson().face & PersonFace.FEMALE); },

  payGirlAdmission(this: Buildings): boolean {
    if (this.money < 10) return false;
    this.money -= 10;
    return true;
  },

  // 航海见闻
  girlVoyageChoices(this: Buildings): number[] {
    const L: number[] = [];
    for (let i = 0; i < 90; i++) {
      const f = this.m.discovery(i).flags;
      if (!(f & DiscoveryFlag.FOUND) && (f & DiscoveryFlag.KNOWN)) L.push(i);
    }
    return L;
  },

  async shareGirlVoyage(this: Buildings, n: number, dialogue: GirlDialogue, lvl?: number): Promise<void> {
    const m = this.m;
    const gv = m.globals;
    const g = barmaidByRef(m, this.girl);
    const d = m.discovery(n);
    lvl ??= (g.flags & BarmaidFlag.LEVEL_MASK) >> BarmaidFlag.LEVEL_SHIFT;
    const MSG = [0x13a, 0x13b, 0x13c, 0x13d, 0x13e, 0x13f, 0x140, 0x13b];
    let v = Math.trunc(d.importance / 10) + 1;
    dialogue.say(MessageId.RareGiftReaction);
    if (lvl >= 2) {
      v = v << 1;
      dialogue.append(MSG[d.flags & DiscoveryFlag.KIND_MASK]);
      gv.dailyFlags &= ~DailyFlag.BARMAID_HEARD;
    }
    await dialogue.wait();
    if (!(gv.dailyFlags & DailyFlag.BARMAID_HEARD)) {
      g.affection = Math.min(g.affection + v, 100);
      gv.dailyFlags |= DailyFlag.BARMAID_HEARD;
    }
  },

  discoveryDetails(this: Buildings, n: number): {
    title: string;
    category: string;
    importance: string;
    description: string;
    imageUrl: string | null;
  } {
    const { art } = this.c;
    const B = this.BG;
    const d = this.m.discovery(n);
    const rec = colonyEntry(this.c, n);
    const imp = this.c.menuItems!(MenuId.ITEM_GRADES);
    return {
      title: rec.name,
      category: this.c.printfString!(B.cat as string, B.discCats[d.flags & DiscoveryFlag.KIND_MASK]),
      importance: this.c.printfString!(B.imp as string, imp[Math.trunc(d.importance / 25)] ?? ""),
      description: rec.description,
      imageUrl: art?.discoveryUrl?.(rec.icon) ?? null,
    };
  },

  // 发现物数据窗口
  async discInfo(this: Buildings, n: number): Promise<void> {
    this.m.globals.discoveryId = n;                                                     // 发现物编号
    await this.ui.primitives.showInfoLines(() => {
      const { title, category, importance, description, imageUrl } = this.discoveryDetails(n);
      const descLines: string[] = [];
      for (let i = 0; i < description.length; i += 24) descLines.push(description.slice(i, i + 24));
      return { title, lines: [category, importance, "", ...descLines], imageUrl };
    });
  },

  // 送她礼物
  girlGiftChoices(this: Buildings): number[] {
    const m = this.m;
    const L: number[] = [];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const it = m.inventory(i);
      if (it === null) continue;
      const t = m.item(it).kindFlags & ItemFlag.KIND_MASK;
      if (t === ItemKind.GIFT_A || t === ItemKind.GIFT_B) L.push(it);
    }
    return L;
  },

  girlGiftEffect(this: Buildings, it: number, lvl?: number): { add: number; msg: number } {
    lvl ??= (barmaidByRef(this.m, this.girl).flags & BarmaidFlag.LEVEL_MASK) >> 4;
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    let add = Math.min(item.power, 10);
    let msg = 0;
    if (lvl === 0) {
      if (t === ItemKind.GIFT_A) msg = 0x142;
    } else if (lvl === 1) {
      if (t === ItemKind.GIFT_B) msg = 0x143;
    } else if (lvl === 3) {
      msg = 0x144;
    }
    if (msg) add = add << 1;
    return { add, msg };
  },

  async giveGirlGift(this: Buildings, it: number, dialogue: GirlDialogue, lvl?: number): Promise<void> {
    const m = this.m;
    const g = barmaidByRef(m, this.girl);
    dialogue.say(MessageId.HappyGiftReaction);
    const { add, msg } = this.girlGiftEffect(it, lvl);
    if (msg) {
      dialogue.append(msg);
      if (g.affection >= 80) {
        await dialogue.wait();
        dialogue.say(MessageId.BarmaidReturnGift);
      }
    }
    await dialogue.wait();
    g.affection = Math.min(g.affection + add, 100);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === it) {
        m.setInventory(i, null);
        break;
      }
    }
  },

  /** 取得道具详情行数组（DOM 与弹窗共用：保留外传原生 UTF-8 说明中的全角标点如「～」） */
  itemInfoLines(this: Buildings, it: number, flag = 0): string[] {
    const item = this.m.item(it);
    const lines = this.c.composeText!(t => this.itemInfo(it, flag, t)).split("\n").map(s => s.trim()).filter(Boolean);
    const rawDesc = String((this.c.portAssets?.itemMes as Record<number, string> | string[] | undefined)?.[it] ?? "").replace(/\{00\}/g, "").trim();
    if (this.m.isGaiden && rawDesc) {
      const t = item.kindFlags & ItemFlag.KIND_MASK;
      const keepCount = t <= 3 || t === 6 ? 2 : 1;
      lines.splice(keepCount, Math.max(0, lines.length - keepCount), ...rawDesc.split("\n").map(s => s.trim()).filter(Boolean));
    }
    return lines;
  },

  // 道具数据（原版在固定位置逐段输出；现代界面只要文字，所以只把各段依次写进 t）
  itemInfo(this: Buildings, it: number, flag: number, t: TextSink): void {
    const B = this.BG;
    const item = this.m.item(it);
    const kind = item.kindFlags & ItemFlag.KIND_MASK;
    const v = item.power;
    const rawMes = String((this.c.portAssets?.itemMes as Record<number, string> | string[] | undefined)?.[it] ?? "");
    const desc = this.m.isGaiden ? rawMes.replace(/[\u0000\u007f]/g, "") : rawMes + "\n";
    t.printf(B.itemHdr as string, item.name, B.itemTypes[kind]);
    if (flag && (item.kindFlags & ItemFlag.EQUIPPED)) t.puts(B.equip as string);
    const lv = this.c.menuItems!(MenuId.ITEM_GRADES);
    if (kind <= 3) t.printf(B.atk as string, lv[Math.max(0, Math.min(4, v >= 35 ? 4 : Math.trunc((v - 5) / 6)))]);
    if (kind === 6) t.printf(B.def as string, lv[Math.max(0, Math.min(4, v > 40 ? 4 : Math.trunc((v - 10) / 10)))]);
    t.puts(desc);
  },

  girlDialogue(this: Buildings): GirlDialogue {
    return {
      say: (n, ...args) => this.talkMessage2(n, ...args),
      append: (n, ...args) => this.c.message!(n, ...args),
      position: (x, y) => this.latLong(x, y),
      wait: () => this.wait(),
    };
  },

  girlSurveyMinimum(this: Buildings): number {
    const g = barmaidByRef(this.m, this.girl);
    return this.m.heroPerson().face & PersonFace.FEMALE ? 0 : Math.trunc(80 / ((g.flags & 1) + 1));
  },

  surveyFleetKinds(this: Buildings, n: number): string[] { return this.c.menuItems!(n === 6 ? MenuId.PIRATE_FLEET_TYPES : MenuId.NATIONAL_FLEET_TYPES); },

  // 委托调查
  async surveyAsk(this: Buildings, menuOptions?: { keepWideTalkOnCancel?: boolean }): Promise<number | undefined> {
    const m = this.m;
    const g = barmaidByRef(m, this.girl);
    this.talkMessage2(0x216);
    const n = await this.menu(this.BG.nations, menuOptions);
    if (n === 0xff) return n;
    g.quest = n;
    this.talkMessage2(0x217);
    const k = await this.menu(this.surveyFleetKinds(n), menuOptions);
    if (k === 0xff) {
      g.quest = null;
      return k;
    }
    this.startGirlSurvey(n, k);
    this.talkMessage2(0x218, g.questDays);
    await this.wait();
    return undefined;
  },

  startGirlSurvey(this: Buildings, n: number, k: number): void {
    const m = this.m;
    const g = barmaidByRef(m, this.girl);
    g.quest = n | (k << 4);
    const r = this.c.sys.rng.random(3);
    const div = ((m.heroPerson().face & PersonFace.FEMALE) + 1) * 5;
    g.questDays = r + Math.trunc((110 - g.affection) / div);
  },

  // 调查报告
  async surveyReport(this: Buildings, dialogue?: GirlDialogue): Promise<void> {
    const { say, append, position, wait } = dialogue ?? this.girlDialogue();
    const m = this.m;
    const g = barmaidByRef(m, this.girl);
    const v = g.quest ?? 0;
    const nat = v & BarmaidQuest.NATION_MASK;
    const k = v >> BarmaidQuest.KIND_SHIFT;
    const items = this.surveyFleetKinds(nat);
    say(MessageId.BarmaidInvestigationComplete);
    await wait();
    if (nat !== 6) {
      say(MessageId.InformationSubjectPrefix, this.BG.nations[nat]);
      append(MessageId.InformationSubjectSuffix, items[k]);
    } else {
      say(MessageId.InformationSubjectSuffix, items[k]);
    }
    await wait();
    const lo = this.BG.survey[k];
    const hi = this.BG.survey[k + 1];
    for (let i = lo; i < hi; i++) {
      const F = m.fleet(nat * 10 + i);
      if (!(F.flags & FleetFlag.AT_SEA)) {
        append(MessageId.FleetDestroyed, i - lo + 1);
        await wait();
        continue;
      }
      const t = F.mission;
      const q = F.target;
      const port = (): string => m.port(q).name;
      const who = (): string => m.person(q).familyName;
      say(MessageId.CaptainFleetDescription, m.person(F.admiral!).familyName);
      if (t <= 2) append(MessageId.FleetDestination, port());
      else if (t === 3) append(MessageId.FleetAmbushAtPort, port());
      else if (t === 4) append(MessageId.FleetAttacksMerchants);
      else if (t <= 7) append(MessageId.FleetIntendsAttack, who());
      else if (t === 8) append(MessageId.FleetEscortingCaptain, who());
      else if (t === 9) append(MessageId.FleetProtectingPort, port());
      await wait();
      if (F.cargoGood !== null) {
        say(MessageId.FleetCargoRumor, this.BG.goods[F.cargoGood]);
        await wait();
      }
      say(MessageId.FleetLocationRumor);
      position(F.x, F.y);
      append(MessageId.NearLocationSuffix);
      await wait();
    }
    g.quest = null;
    g.questDays = null;
  },

  // 探听情报
  girlWorkAvailable(this: Buildings): boolean { return !!(this.m.globals.commonChap && this.m.globals.commonSec); },

  // 她的喜好
  async girlLikes(this: Buildings, dialogue?: GirlDialogue): Promise<void> {
    const { say, wait } = dialogue ?? this.girlDialogue();
    const g = barmaidByRef(this.m, this.girl);
    const lvl = (g.flags & BarmaidFlag.LEVEL_MASK) >> BarmaidFlag.LEVEL_SHIFT;
    const inc = (lvl & 0xfe) + 2;
    if (this.c.sys.rng.random(50) < g.affection) {
      say(MessageId.BarmaidGiftPreference + lvl);
      g.affection = Math.min(g.affection + inc, 100);
    } else {
      say(MessageId.BarmaidAgeSecret);
    }
    await wait();
  },

  // 她的芳龄
  async girlAge(this: Buildings, dialogue?: GirlDialogue): Promise<void> {
    const { say, wait } = dialogue ?? this.girlDialogue();
    const g = barmaidByRef(this.m, this.girl);
    if (g.affection > 80) say(MessageId.BarmaidAgeReveal, g.age);
    else say(MessageId.BarmaidAgeSecret);
    await wait();
  },

  // 工作的情报 (剧本)
  async girlWork(
    this: Buildings,
    dialogue?: GirlDialogue,
    askSurvey?: () => Promise<number | undefined> | void,
  ): Promise<number | undefined> {
    const { say, append, position, wait } = dialogue ?? this.girlDialogue();
    askSurvey ??= () => this.surveyAsk({ keepWideTalkOnCancel: true });
    const m = this.m;
    const gv = m.globals;
    const w = getWorkState(m);
    const g = barmaidByRef(m, this.girl);
    const { sys } = this.c;
    const t = w.curKind;
    const a = w.targetPerson & 0xff;
    const c8 = w.targetItemWord;
    const end = async (msg: number): Promise<undefined> => {
      say(msg);
      await wait();
      return undefined;
    };
    if (t === WorkKind.SURVEY || t === WorkKind.COMBAT) {
      const res = await askSurvey();
      return typeof res === "number" ? res : undefined;
    }
    if (t === WorkKind.ALLY_PORT) return end(MessageId.InvestToAllyPort);
    if (t === WorkKind.RARE_DISCOVERY) return end(MessageId.RareDiscoveryHint);
    if (t === WorkKind.TREASURE_MAP) {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) {
        const it = m.inventory(i);
        if (it === c8 - 10) {
          say(MessageId.BarmaidDiscoveryMapHint, m.item(it).name);
          return undefined;
        }
        if (it === c8) {
          say(MessageId.BarmaidDiscoveryCongratulations, m.item(it).name);
          if (!(gv.dailyFlags & DailyFlag.BARMAID_HEARD)) {
            g.affection = Math.min(g.affection + 10, 100);
            gv.dailyFlags |= DailyFlag.BARMAID_HEARD;
          }
          return undefined;
        }
      }
      return end(w.targetPerson === 0xff ? 0x24c : 0x24d);
    }
    if (t === 5) return end(MessageId.AskAtTavern);
    const P = m.port(a);
    const E = m.portEconomy(a);
    const where = async (): Promise<undefined> => {
      position(P.x, P.y);
      append(MessageId.PortVicinitySuffix);
      await wait();
      return undefined;
    };
    if (t === 3) {
      say(MessageId.PortHintPrefix);
      return where();
    }
    if (t === 7 || t === 8) {
      if (a === gv.port) return end(MessageId.WorkAtCurrentPort);
      say(c8 >= 4 ? 0x250 : 0x24f, this.BG.nations[c8]);
      append(MessageId.PortNameSuffix, P.name);
      return where();
    }
    const lucky = (): boolean => {
      const r = sys.rng.random(150);
      return m.heroPerson().getStats(6) + g.affection > r || !!(m.heroPerson().face & PersonFace.FEMALE);
    };
    if (t === 1) {
      if (a === gv.port) return end(MessageId.WorkAtCurrentPort);
      if (!lucky()) return end(MessageId.InformationUnknown);
      say(MessageId.PortRumorPrefix, P.name);
      append(MessageId.IberiaRegion + E.priceRegion);
      append(MessageId.SmallPortDescription);
      await wait();
      return undefined;
    }
    if (t === 2 || t === 6) {
      if (!lucky()) return end(MessageId.InformationUnknown);
      let found: number | null = null;
      for (let i = 0; i < 40; i++) {
        const e = m.portEconomy(i);
        if (e.specialtyGood === c8 && e.specialtyLevel * 10 <= e.commerce) {
          found = i;
          break;
        }
      }
      if (found !== null) {
        say(MessageId.GoodsLocationRumor, this.BG.goods[c8], m.port(found).name);
        await wait();
        return undefined;
      }
      for (let k = 12; k >= 0; k--) {
        const R = m.regionPrice(k);
        for (let j = 0; j < 9; j++) {
          if (R.getBuyGoods(j) === c8) {
            found = k;
            break;
          }
        }
      }
      if (found === null) return end(MessageId.InformationUnknown);
      say(MessageId.BarmaidHeardOfGoods, this.BG.goods[c8]);
      append(MessageId.IberiaRegion + found);
      append(MessageId.BarmaidMerchantRumor);
      await wait();
      return undefined;
    }
    await wait();
    return undefined;
  },
} satisfies ThisType<Buildings>;

export type GirlsMethods = typeof girlsMethods;
