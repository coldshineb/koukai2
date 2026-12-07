// commands.ts — 港口画面右侧 4 个指令按钮 (MAIN.EXE 0FEA:1b8c8 → DS:a642 远程函数表) 与其在港内可用的子功能
import type { GameClockRuntime, GameContext } from "../core/context.ts";
import type { ScreenSnapshot } from "../core/screen.ts";
import { Title } from "../game/title.ts";
import type { GameState } from "../game/state.ts";
import { GameConst, ItemFlag, OptionFlag, SeaFlag2, ShipSlotFlag, SkillFlag } from "../model/flags.ts";
import type { ItemView, WorldModel } from "../model/schema_views.ts";
import {
  WorldConst,
  fleetByAddr,
  getFoodRationPct,
  getPartySalaryUnit,
  getWaterRationPct,
  getWorkState,
  heroFleet,
  heroOrDockSlot,
  heroShipSlot,
  personRawBytes,
  setFoodRationPct,
  setPartySalaryUnit,
  setSeaCooldown,
  setWaterRationPct,
} from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import { captureConsoleText, decodeCleanCstr, toSimp } from "../ui/text_util.ts";
import { Buildings } from "./buildings.ts";
import type { PortScene } from "./port.ts";
import { PortMove } from "./portmove.ts";
import type { SeaScene } from "./sea.js";

const cmHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};
const cmStrlen = (s: ArrayLike<number>): number => { let n = 0; while (n < s.length && s[n]) n++; return n; };
const cmUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);     // seg0:4d7c (无号)

export type CommandsSceneHost = PortScene & Partial<SeaScene> & { tile?: (t: number) => Uint8Array };

export interface CommandsTables {
  gunW: number[];
  goodsCat: number[];
  cannons: Uint8Array[];
  skills: Uint8Array[];
  [key: string]: unknown;
}

export class Commands {
  p: CommandsSceneHost;
  c: GameContext;
  S: Record<string, Uint8Array>;
  T: CommandsTables;
  pressSave?: ScreenSnapshot | null;
  posts: number[] = [0xff, 0xff, 0xff];

  constructor(scene: CommandsSceneHost) {
    this.p = scene;
    this.c = scene.c;
    const J = scene.P.commands as { str: Record<string, string>; tab: { gunW: number[]; goodsCat: number[]; [k: string]: unknown }; ptr: { skills: string[] } };
    this.S = Object.fromEntries(Object.entries(J.str).map(([k, v]) => [k, cmHex(v)]));
    const D = scene.P.data;
    const h = (a: string[]): Uint8Array[] => a.map(cmHex);
    this.T = { ...J.tab, cannons: h(D.build!.cannons), skills: h(J.ptr.skills) };
    this.c.persons ??= new Array(0x50).fill(0);
    this.c.barColors ??= [0, 0];                                       // DS:bafa / bafc (BSS 初值 0, seg0:9376 设置)
  }

  get st(): GameState { return this.c.state; }
  get m(): WorldModel { return this.c.state.model; }
  get b(): Buildings { return (this.p.buildings ??= new Buildings(this.p)); }
  get rt(): GameClockRuntime { return this.c.rt!; }
  get ui(): IGameUI { return getUI(this.c); }

  // ================= 1b8c8 后半: 指令按钮 n (0..3) =================
  async button(n: number): Promise<void> {
    const { sys, menu } = this.c;
    const mnu = menu! as unknown as { wideAnchorCmd: number };
    sys.mouseHide();
    this.press(n);                                                     // seg0:9396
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
      this.release(n);                                                 // seg0:937e
      sys.mouseShow();
    }
  }

  // seg0:9396 按钮凹下
  press(n: number): void {
    this.ui.stage.runClassicOnly(() => {
      const { scr, gfx, art } = this.c;
      const y = 0x48 + 0x50 * n;
      this.pressSave = scr.saveRegion(0x4d * 8, y, 24, 0x50);
      if (this.m.globals.options & OptionFlag.ANIMATION) {
        art?.drawSheetTile(scr, "hud_buttons", n, 0x4d * 8, y);
      } else {
        scr.glyphMode(0x4d, y, 3, 0x50, gfx!.subarray(0), 0x107);
      }
    });
  }

  // seg0:937e 还原 (2997)
  release(n: number): void {
    this.ui.stage.runClassicOnly(() => {
      if (!this.pressSave) return;
      this.c.scr.restoreRegion(this.pressSave, 0, 0x48 + 0x50 * n, 0x50);
    });
  }

  // 20b0c 右侧菜单 (y, 项目)
  async popMenu(y: number, items: Uint8Array[], title = ""): Promise<number> {
    const m = this.c.menu! as unknown as {
      count: number;
      wideMenuTitle: string;
      listMenu(col: number, y: number, items: Uint8Array[], dir?: number): Promise<number>;
    };
    m.count = items.length;                                            // [a158]
    let w = 0;
    for (const s of items) w = Math.max(w, cmStrlen(s));               // 13847
    const prevTitle = m.wideMenuTitle;
    m.wideMenuTitle = title;
    try {
      return await m.listMenu(0x4a - w, y, items, 1);
    } finally {
      m.wideMenuTitle = prevTitle;
    }
  }

  // 20b40 重画地图窗口 (不画主角) → 淡入 → 清键盘
  async redrawMap(): Promise<void> {
    const p = this.p;
    p.clearCache();
    p.drawMap();
    await this.c.palette!.fadeToTarget();
    this.c.sys.flush();
  }

  // 1721f 依目前位置重新进入港口 (8c53) 或海上 (851f)
  async reenter(): Promise<void> {
    if (this.m.globals.port !== GameConst.EMPTY_SLOT) await this.p.enter();
    else await this.p.enterSea?.();
  }

  // 1b39a 时间循环中止标志
  abort(): boolean {
    const r = this.rt;
    return r.month >= 0xf0 || r.day >= 0xf0 || r.time >= 0xf0;
  }

  // 294bf
  smallWin(): void {
    if (this.b.beginWideTalk(null)) return;
    this.c.win!.shadowedSaved(0x12, 0x30, 0x1c, 0x60, 0);
  }

  async waitClose(): Promise<void> {
    await this.c.menu!.waitPrompt();
    if (this.ui.primitives.hasActiveTalk()) {
      this.b.endWideTalk();
      return;
    }
    await this.c.win!.close();
  }

  dec(bts: Uint8Array): string {
    return decodeCleanCstr(this.c.codec, bts);
  }

  cap(fn: () => void): string {
    return captureConsoleText(this.c, fn);
  }

  // ================= 情报 1fd9:0e33 (20bc3) =================
  async info(initialTab = 0): Promise<void> {
    await this.ui.workbenches.runInfoHub(this, async () => {}, initialTab);
  }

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
  }

  // ---- 0 自舰队情报 1d65e → 1d0e8(主角舰队) ----
  shipInfo(slot: number, x: number) {
    const m = this.m;
    const { scr, graph, con, printf, message, win } = this.c;
    const b = this.b;
    const S0 = this.S;
    const T = this.T;
    const lab = this.c.menuItems!(0x29);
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
    win!.frame(x, 0x20, 0x29, 0x150, 0);
    graph!.draw(ship.type + 0x1c, (x + 2) << 3, 0x30);                   // seg0:8050
    con!.puts(S0.siColor);
    const fh = M.figurehead;
    if (fh) this.c.art?.drawEntry(scr, this.c.art.figureheadEntry(fh), (x + 0x13) * 8, 0x30);
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        this.c.art?.drawSheetTile(scr, "supply_icons", 2 * r + c, (c * 7 + x + 0x1a) * 8, r * 0x28 + 0x30);
        con!.setCursor((c + 4) * 7 + x, r * 0x28 + 0x40);
        printf!(S0.n4, sup[2 * r + c]);
      }
    }
    scr.fillCols(x + 0x14, 0x80, 1, 0xe0, 2);
    con!.left = x + 2;
    con!.setCursor(con!.left, 0x98);
    printf!(S0.siClass, tmpl.nameBytes);
    con!.setCursor(con!.left, 0xa8);
    message!(0x374, ship.nameBytes);
    message!(0x375, cap.givenNameBytes);
    message!(0x377, T.cannons[S.flags & 7]);
    con!.left++;
    con!.setCursor(con!.left, 0xea);
    if (S.flags & 7) message!(0x378, S.guns, ship.maxGuns, s16(T.gunW[S.flags & 7] * S.guns));
    con!.left--;
    con!.setCursor(con!.left, 0x100);
    message!(0x379);
    const s0 = S.crew;
    const a = Math.trunc(((M.lookRatio * s0) >>> 0) / 100) & 0xffff;
    const bb = Math.trunc(((M.navRatio * s0) >>> 0) / 100) & 0xffff;
    con!.setCursor(con!.left, 0x112);
    message!(0x37a, a, bb, (s0 - a - bb) & 0xffff);
    con!.setCursor(con!.left, 0x128);
    message!(0x37b, TR.minCrew);
    con!.left += 2;
    con!.setCursor(con!.left, 0x13a);
    message!(0x37c);
    const pct = Math.trunc((100 * cur[6]) / (s16(max[6]) || 1)) & 0xffff;
    if (pct > 0x4f) con!.puts(S0.siHi);
    else if (pct > 0x1e) con!.puts(S0.siMid);
    message!(0x37d, pct);
    con!.setCursor(con!.left, 0x14c);
    message!(0x37e, (b.shipSpeed(slot) + 1) >> 1);
    this.c.barColors = [2, 1];                                          // seg0:9376(2, 1)
    for (let i = 0; i < 7; i++) {
      con!.setCursor(x + 0x16, (i + 4) << 5);
      message!(0x37f, lab[i], cur[i], max[i]);
      this.barFrame(x + 0x18, (i << 5) + 0x94, 1);
      this.bar(x + 0x18, (i << 5) + 0x94, Math.trunc((100 * cur[i]) / (s16(max[i]) || 1)), 1);
    }
    if (this.c.codec && this.c.art && scr.hdCtx) {
      const dec = (bts: Uint8Array): string => this.dec(bts);
      const capFn = (fn: () => void): string => this.cap(fn);
      const cannonIdx = S.flags & 7;
      const gunWeight = cannonIdx ? s16(T.gunW[cannonIdx] * S.guns) : 0;
      const deckCrew = (s0 - a - bb) & 0xffff;
      const speedKt = (b.shipSpeed(slot) + 1) >> 1;
      const leftLines = [
        dec(tmpl.nameBytes),
        capFn(() => message!(0x374, ship.nameBytes)),
        capFn(() => message!(0x375, cap.givenNameBytes)),
        capFn(() => message!(0x377, T.cannons[cannonIdx])),
      ];
      if (cannonIdx) {
        leftLines.push(capFn(() => message!(0x378, S.guns, ship.maxGuns, gunWeight)));
      }
      leftLines.push(
        capFn(() => {
          message!(0x379);
          message!(0x37a, a, bb, deckCrew);
        }),
        capFn(() => message!(0x37b, TR.minCrew)),
        capFn(() => {
          message!(0x37c);
          message!(0x37d, pct);
        }),
        capFn(() => message!(0x37e, speedKt)),
      );
      const data = {
        typeId: ship.type,
        figureheadId: fh,
        supplies: sup,
        leftLines: leftLines.filter(Boolean),
        meta: {
          shipTitle: capFn(() => message!(0x374, ship.nameBytes)),
          shipClass: dec(tmpl.nameBytes),
          captainName: dec(cap.givenNameBytes),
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
  }

  // ---- 2 人物情报 1d6bf ----
  personInfo(n: number, x: number, mode: number) {
    const m = this.m;
    const g = m.globals;
    const { scr, con, printf, message, kao, win } = this.c;
    const b = this.b;
    const S0 = this.S;
    const T = this.T;
    const P = m.person(n);
    const H = m.heroInfo();
    const isHero = n === g.hero;
    const xs = [0x0e, 0x13, 0x1c, 0x21, 0x0e];
    const ys = [0x118, 0x118, 0x118, 0x118, 0x130];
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
    win!.frame(x, 0x20, 0x28, 0x160, 0);
    kao!.drawPerson(scr, personRawBytes(P), x + 2, 0x30);
    scr.fillCols(x + 0x0c, 0x90, 1, 0xe0, 2);
    con!.left = x + 0x0b;
    con!.setCursor(con!.left, 0x30);
    con!.puts(S0.piColor);
    if (mode) {
      if (si7 !== 0xff) message!(0x39d, shipR!.nameBytes);
      message!(0x380, b.T.crewRoles[P.role]);
    }
    message!(0x381, P.givenNameBytes, P.familyNameBytes);
    message!(0x382, P.age);
    this.c.barColors = [2, 1];
    for (let i = 0; i < 7; i++) {
      con!.setCursor(x + 2, (i << 5) + 0x90);
      printf!(S0.piStat, b.T.stats[i], P.getStats(i));
      this.barFrame(x + 2, (i << 5) + 0xa4);
      this.bar(x + 2, (i << 5) + 0xa4, P.getStats(i));
    }
    con!.left = x + 0x0e;
    con!.setCursor(con!.left, 0x90);
    if (mode) {
      if (isHero) {
        message!(0x383);
        const ti = H.rank;
        if (ti) printf!(S0.piTitle, g.hero === 5 ? b.T.ottomanTitles[ti] : b.T.titles[ti]);
        else message!(0x384);
      } else {
        for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
          if (m.partyCrew(i) === n) message!(0x385, 10 * getPartySalaryUnit(m, i));
        }
      }
    }
    message!(0x386, P.navLevel);
    con!.left += 6;
    con!.setCursor(con!.left, -1);
    message!(0x387, P.navExp);
    con!.left -= 6;
    con!.setCursor(con!.left, -1);
    message!(0x388, P.battleLevel);
    con!.left += 6;
    con!.setCursor(con!.left, -1);
    message!(0x389, P.battleExp);
    con!.left -= 6;
    con!.setCursor(con!.left, -1);
    message!(0x38a, this.p.nations[P.face & 0x0f]);
    message!(0x38b);
    for (let i = 0; i < 5; i++) {
      message!(0x38c);
      if (P.skills & (0x10 >> i)) message!(0x38d);
      con!.setCursor(xs[i] + x, ys[i] + 0x20);
      message!(0x380, T.skills[i]);
    }
    message!(0x38c);
    if (this.c.codec && this.c.art && scr.hdCtx) {
      const dec = (bts: Uint8Array): string => this.dec(bts);
      const cap = (fn: () => void): string => this.cap(fn);
      const fullName = cap(() => message!(0x381, P.givenNameBytes, P.familyNameBytes));
      const headerLines = [
        fullName,
        cap(() => message!(0x382, P.age)),
      ];
      const shipLabel = mode && si7 !== 0xff ? cap(() => message!(0x374, shipR!.nameBytes)) : "";
      const roleLabel = mode ? dec(b.T.crewRoles[P.role]) : "";
      if (mode) {
        const shipTxt = si7 !== 0xff ? cap(() => message!(0x39d, shipR!.nameBytes)) : "";
        const roleTxt = cap(() => message!(0x380, b.T.crewRoles[P.role]));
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
            titleLabel = cap(() => message!(0x383)).replace(/[/／:：\s]+$/g, "") || "爵位";
            titleValue = ti
              ? dec(g.hero === 5 ? b.T.ottomanTitles[ti] : b.T.titles[ti])
              : (cap(() => message!(0x384)).trim() || "无");
            detailLines.push(cap(() => {
              message!(0x383);
              if (ti) printf!(S0.piTitle, g.hero === 5 ? b.T.ottomanTitles[ti] : b.T.titles[ti]);
              else message!(0x384);
            }));
          }
        } else {
          for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
            if (m.partyCrew(i) === n) {
              salary = 10 * getPartySalaryUnit(m, i);
              detailLines.push(cap(() => message!(0x385, salary!)));
              break;
            }
          }
        }
      }
      detailLines.push(
        cap(() => message!(0x386, P.navLevel)) + "  " + cap(() => message!(0x387, P.navExp)),
        cap(() => message!(0x388, P.battleLevel)) + "  " + cap(() => message!(0x389, P.battleExp)),
        cap(() => message!(0x38a, this.p.nations[P.face & 0x0f])),
        cap(() => message!(0x38b)),
        T.skills.map((sk, i) => ((P.skills & (0x10 >> i)) ? "○ " : "· ") + dec(sk)).join("   "),
      );
      const faceId = (P.portrait & 0xc000) ? 0 : (P.portrait & 0xff);
      void this.c.art.loadImage(this.c.art.portraitUrl(faceId));
      return {
        faceId,
        personBytes: personRawBytes(P),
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
  }

  // ---- 3 主公情报 1cc11 ----
  bestPort(g: number): number {
    const m = this.m;
    const cats = this.T.goodsCat;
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
  }

  // ---- 6 发现物情报 1d084: 清单 0x92 → 发现物数据 ----
  async portMap(): Promise<void> {
    await this.ui.workbenches.runPortMap(
      this,
      () => this.dec(this.c.menuItems!(0x1a)[9]),
      async () => {
        const { sys, menu } = this.c;
        sys.flush();
        await menu!.waitRelease();
        await menu!.waitPress();
        await menu!.waitRelease();
      },
    );
  }

  // 1d710 模式 2: 地图第 (bc, br) 块 24×24 格以 8×8 缩小图块画于 (栏 col, y)
  miniQuad(col: number, y: number, bc: number, br: number): void {
    const p = this.p;
    const fb = this.c.scr.fb;
    const M = p.map;
    bc %= 0x5a;
    for (let r = 0; r < 24; r++) {
      for (let c = 0; c < 24; c++) {
        const px = p.tile!(M[(br * 24 + r) * 0x60 + bc * 24 + c]);
        const o = (y + r * 8) * 640 + (col + c) * 8;
        // 1d8ac: DS:a7b8 把每 4 个像素 (半个字节) 缩成第 0 与第 3 个像素; 只取偶数行
        for (let yy = 0; yy < 8; yy++) {
          for (let xx = 0; xx < 8; xx++) fb[o + yy * 640 + xx] = px[(yy * 2) * 16 + (xx >> 1) * 4 + (xx & 1) * 3];
        }
      }
    }
    this.c.scr.dirty = true;
  }

  // 1fd9:1f9d 矩形外框
  clipRect(x0: number, y0: number, x1: number, y1: number, color: number, [cx0, cy0, cx1, cy1]: [number, number, number, number]): void {
    const s = this.c.scr;
    const v = (x: number, ya: number, yb: number): void => {
      if (x < cx0 || x > cx1) return;
      const a = Math.max(Math.min(ya, yb), cy0);
      const b = Math.min(Math.max(ya, yb), cy1);
      if (a <= b) s.line(x, a, x, b, color);
    };
    const h = (y: number, xa: number, xb: number): void => {
      if (y < cy0 || y > cy1) return;
      const a = Math.max(Math.min(xa, xb), cx0);
      const b = Math.min(Math.max(xa, xb), cx1);
      if (a <= b) s.line(a, y, b, y, color);
    };
    v(x0, y0, y1);
    h(y1, x0, x1);
    v(x1, y0, y1);
    h(y0, x0, x1);
  }

  // ================= 经营 1fd9:0fdc (20d6c) =================
  async manage(initialTab = 0): Promise<void> {
    await this.ui.workbenches.runFleetHub(this, async () => {}, initialTab);
  }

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
  }

  winE2(): void { this.c.win!.shadowedSaved(0x10, 0xa0, 0x24, 0x48, 1); }       // 1e89e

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
      if (await this.ui.primitives.notice(() => this.cap(() => message!(0xe3, P.givenNameBytes, roles[3 + k])))) return;
      this.winE2();
      message!(0xe3, P.givenNameBytes, roles[3 + k]);
      await this.waitClose();
      return;
    }
    if (r >= 3 && r <= 5) this.posts[r - 3] = 0xff;
    if (cur < 0x78) m.person(cur).role = 6;
    P.role = k + 3;
    if (k < 3) this.posts[k] = p;
    if (await this.ui.primitives.notice(() => this.cap(() => message!(0xe4, P.givenNameBytes, roles[P.role])))) return;
    this.winE2();
    message!(0xe4, P.givenNameBytes, roles[P.role]);
    await this.waitClose();
  }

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
  }

  // 1f036
  async scrapShip(slot: number): Promise<void> {
    const m = this.m;
    const { message, menu } = this.c;
    const b = this.b;
    const M = m.crewSlot(slot);
    const S = heroShipSlot(m, slot);
    const ship = m.ship(S.ship);
    if (M.captain === m.globals.hero) {
      if (await this.ui.primitives.notice(() => this.cap(() => message!(0xe9)))) return;
      this.c.win!.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 1);
      message!(0xe9);
      await menu!.waitPrompt();
      await this.c.win!.close();
      return;
    }
    const yes = await this.ui.primitives.confirmDialog(
      () => this.cap(() => message!(0xea, ship.nameBytes)),
      async () => {
        this.c.win!.shadowedSaved(0x10, 0xa0, 0x24, 0x80, 1);
        message!(0xea, ship.nameBytes);
        const r = await menu!.yesNo();
        await this.c.win!.close();
        return Boolean(r);
      },
    );
    if (yes) {
      b.removeShip(slot);
      S.flags = ShipSlotFlag.ACTIVE;
    }
  }

  // ================= 命令 1fd9:10a8 (20e38) =================
  orderDisabledMask(): number {
    let disabled = this.m.globals.port !== GameConst.EMPTY_SLOT ? 7 : 0;
    if (!this.b.fleetShips()) disabled |= 0x18;
    if (!this.b.crewCount()) disabled |= 0x20;
    return disabled;
  }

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
  }

  async orderSeaAction(action: number): Promise<boolean> {
    if (action === 0) {
      await this.p.scout?.();
      return true;
    }            // 1feae
    if (action === 1) return !!(await this.p.negotiate?.());             // 20a6d
    await this.p.battle?.();                                            // 0fea:1181
    return false;
  }

  async order(): Promise<void> {
    const items = this.c.menuItems!(0x1c).slice(0, 6);
    await this.ui.workbenches.runOrderHub(this, items, async () => {});
    await this.ui.stage.runClassicAsync(() => this.redrawMap());
  }

  async formation(title = ""): Promise<void> {
    await this.ui.workbenches.runFormation(this, title, async () => {});
  }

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
  }

  setWaterRation(pct: number): void {
    const v = Math.max(0, Math.min(100, Math.trunc(pct) || 0));
    setWaterRationPct(this.m, v);
  }

  setFoodRation(pct: number): void {
    const v = Math.max(0, Math.min(100, Math.trunc(pct) || 0));
    setFoodRationPct(this.m, v);
  }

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
  }

  applyWage({ idx, person, current }: { idx: number; person: { loyalty: number }; current: number }, value: number): void {
    person.loyalty = cmUmin(Math.trunc(((value - current) & 0xffff) / 5) + person.loyalty, 100);
    setPartySalaryUnit(this.m, idx, Math.trunc(value / 10));
  }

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
    return this.cap(() => (who === p ? this.c.message!(0xdd) : this.c.message!(0xde, m.person(p).givenNameBytes)));
  }

  crewRoleLabel(p: number): string {
    const r = this.m.person(p).role;
    const roles = this.b?.T?.crewRoles;
    return (roles && this.dec(roles[r] ?? roles[0])) || "";
  }

  async nav(): Promise<void> {
    const g = this.m.globals;
    const { menu, palette } = this.c;
    const items = this.c.menuItems!(g.seaFlags2 & SeaFlag2.STOPPED ? 0x2e : 0x1d).slice(0, 6);
    const pm = this.ui.stage.appendClassicNavItems(items, () => (PortMove.enabled(this.c) ? PortMove.label(this.c) : null));
    let si = 0;
    while (!palette!.ending) {                                         // 20fd9: [03ea] == 0
      if (si) break;
      if (g.seaFlags2 & SeaFlag2.LANDED_MASK) menu!.disabled |= 7;
      if (g.port !== GameConst.EMPTY_SLOT) menu!.disabled |= 0x0f;
      if (!this.itemList()) menu!.disabled |= 0x10;
      if (pm && g.port === GameConst.EMPTY_SLOT) menu!.disabled |= 0x40;
      const r = await this.popMenu(pm ? 0xc8 : 0xe0, items, "航海术");
      switch (r) {
        case 0: await this.p.delegate?.(); si = 1; break;              // 2e09:3223 委任 (以下 4 项在港时禁用; scenes/sea.js)
        case 1: await this.p.stopToggle?.(); si = 1; break;            // 20ee3 停船 / 出航
        case 2: await this.p.dock?.(); si = 1; break;                  // 0fea:c0d9 = 1bf79 靠港
        case 3: await this.p.land?.(); si = 1; break;                  // 2e09:6e37 = 34ec7 登陆
        case 4: await this.belongings(); break;                        // 29a4c (不结束)
        case 5: si = await this.functions(); break;                    // 215bd
        case 6: si = await PortMove.choose(this); break;               // 扩充功能: 港内移动 (scenes/portmove.ts)
        default: si = 1;
      }
    }
    await this.ui.stage.runClassicAsync(() => this.redrawMap());
  }

  // 0fea:32a6 = 13146 随身物 (DS:2e57, 20 格, FF = 空) → [0538], 返回个数
  itemList(): number {
    const m = this.m;
    const P = this.c.persons!;
    let n = 0;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v !== GameConst.EMPTY_SLOT) P[n++] = v;
    }
    return n;
  }

  // 29a4c 随身物
  async belongings(): Promise<void> {
    await this.ui.workbenches.runBelongings(this, async () => {});
  }

  toggleEquipDirect(it: number) {
    const m = this.m;
    const S = this.S;
    const item = m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    if (t >= 7) return { changed: false, text: this.dec(S.noEquip) };
    if (item.kindFlags & ItemFlag.EQUIPPED) {
      item.kindFlags &= ~ItemFlag.EQUIPPED;
      return { changed: true, equipped: false, text: this.dec(S.unequip) };
    }
    const cat = (k: number): number => (k <= 3 ? 0 : k <= 5 ? 1 : k === 6 ? 2 : -1);
    const slot = [0xff, 0xff, 0xff];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const x = m.inventory(i);
      if (x === GameConst.EMPTY_SLOT) continue;
      const Q = m.item(x);
      if (!(Q.kindFlags & ItemFlag.EQUIPPED)) continue;
      Q.kindFlags &= ~ItemFlag.EQUIPPED;
      const k = cat(Q.kindFlags & ItemFlag.KIND_MASK);
      if (k >= 0) slot[k] = x;
    }
    {
      const k = cat(t);
      if (k >= 0) slot[k] = it;
    }
    for (const x of slot) if (x !== 0xff) m.item(x).kindFlags |= ItemFlag.EQUIPPED;
    return { changed: true, equipped: true, text: this.dec(S.equipped) };
  }

  findBestSurveyItem(): { itemId: number; name: string } | null {
    const m = this.m;
    let best: { itemId: number; power: number; name: string } | null = null;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === GameConst.EMPTY_SLOT) continue;
      const item = m.item(id);
      if ((item.kindFlags & ItemFlag.KIND_MASK) !== 7) continue;
      if (!best || item.power < best.power) {
        best = { itemId: id, power: item.power, name: toSimp(this.dec(item.nameBytes)) };
      }
    }
    return best ? { itemId: best.itemId, name: best.name } : null;
  }

  activeSeaDisasters() {
    const m = this.m;
    const g = m.globals;
    if (g.port !== GameConst.EMPTY_SLOT) return [];
    const hasItem = (id: number): boolean => {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) if (m.inventory(i) === id) return true;
      return false;
    };
    const itemName = (id: number): string => toSimp(this.dec(m.item(id).nameBytes));
    const list: Array<{ kind: "storm" | "rats" | "scurvy"; label: string; itemId: number; hasItem: boolean; itemName: string }> = [];
    if ((g.weather & 0x0f) === 1) list.push({ kind: "storm", label: "暴风雨", itemId: 0x2a, hasItem: hasItem(0x2a), itemName: itemName(0x2a) });
    if (g.weather & 0x10) list.push({ kind: "rats", label: "鼠患", itemId: 0x29, hasItem: hasItem(0x29), itemName: itemName(0x29) });
    if (g.weather & 0x20) list.push({ kind: "scurvy", label: "坏血病", itemId: 0x2b, hasItem: hasItem(0x2b), itemName: itemName(0x2b) });
    return list;
  }

  async runModernAction(action: string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number }): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const atSea = g.port === GameConst.EMPTY_SLOT;
    const landed = Boolean(g.seaFlags2 & SeaFlag2.LANDED_MASK);
    const kind = typeof action === "string" ? action : action?.type;
    switch (kind) {
      case "info": await this.info(); break;
      case "manage": await this.manage(typeof action === "object" ? (action.tab ?? 0) : 0); break;
      case "belongings": await this.belongings(); break;
      case "lord": await this.ui.workbenches.runModernLordModal(this, async () => {}); break;
      case "map":
        if (!getWorkState(m).exploreTotal) break;
        await this.ui.workbenches.runMapModal(this, {
          canDelegate: atSea && Boolean(this.p.canDelegate?.()),
          onDelegatePort: (pid: number) => {
            if (this.p.delegateToPort?.(pid)) {
              this.p.seaPanel?.();
              this.c.shell?.showToast?.(`已委任航行：${toSimp(this.dec(m.port(pid).nameBytes))}`);
            }
          },
        });
        break;
      case "settings": await this.settings(); break;
      case "quit": await this.quit(); break;
      case "loadSlot": {
        this.c._pendingLoadSlot = typeof action === "object" ? action.slotKey : undefined;
        this.c.rt!.time = this.c.rt!.day = this.c.rt!.month = 0xf0;
        this.c.palette!.ending = 0x89;
        break;
      }
      case "survey": {
        const best = atSea ? this.findBestSurveyItem() : null;
        if (best) await this.useNavi(m.item(best.itemId));
        break;
      }
      case "medicine": {
        const id = typeof action === "object" ? (action.itemId ?? 0) : 0;
        let found = false;
        for (let i = 0; i < GameConst.INV_SLOTS; i++) {
          if (m.inventory(i) === id) {
            found = true;
            break;
          }
        }
        if (atSea && found) {
          await this.useMedicine(id);
          this.p.seaPanel?.();
        }
        break;
      }
      case "stopToggle": if (atSea && !landed) await this.p.stopToggle?.(); break;
      case "cancelDelegate":
        if (atSea && (g.seaFlags2 & 0x80)) {
          this.p.cancelDelegate?.();
          this.c.shell?.showToast?.("已取消委任");
        }
        break;
      case "dock": if (atSea && !landed) await this.p.dock?.(); break;
      case "land": if (atSea) await this.p.land?.(); break;
      case "delegate": if (atSea && !landed) await this.p.delegate?.(); break;
      case "scout": if (atSea) await this.p.scout?.(); break;
      case "negotiate": if (atSea) await this.p.negotiate?.(); break;
      case "battle": if (atSea) await this.p.battle?.(); break;
      case "order": await this.order(); break;
      case "nav": await this.nav(); break;
    }
  }

  // 294d5 佩戴
  async use(it: number): Promise<void> {
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    switch (t) {
      case 7: return this.useNavi(item);
      case 8: return this.useTool(it);
      case 9: return this.useMedicine(it);
      case 0x0c: return this.p.mapItem?.(it);                                       // 0fea:ded6 = 1dd76 (scenes/sea.js)
      default: return this.cantUse(t);
    }
  }

  // 2962f 用不了
  async cantUse(t: number): Promise<void> {
    const { con } = this.c;
    const S = this.S;
    this.smallWin();
    if (t <= 3) con!.puts(S.kWeapon);
    else if (t === 4) con!.puts(S.kShield);
    else if (t === 5) {
      con!.puts(S.kDefense);
      con!.puts(S.kWeapon);
    } else if (t === 6) con!.puts(S.kArmor);
    else con!.puts(S.kThing);
    con!.puts(S.cantUse);
    await this.waitClose();
  }

  // 298a5 种类 7 (测量用具)
  async useNavi(item: ItemView): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { message, sys } = this.c;
    if (g.port !== GameConst.EMPTY_SLOT) {
      this.smallWin();
      message!(0x2f4);
      await this.waitClose();
      return;
    }
    let err = 0;
    const H = m.heroPerson();
    if (!(H.skills & SkillFlag.SURVEY)) {
      this.smallWin();
      message!(0x2f5);
      await this.waitClose();
      if (!(await this.pickSurveyor())) {
        this.b.talkPerson(g.hero);                                     // seg0:7f06
        if (H.face & 0x10) {
          message!(0x2f6);
          message!(0x2f8);
        } else {
          message!(0x2f7);
          message!(0x2f9);
        }
        await this.waitClose();
        err = (sys.rng.random(100) + 1) & 0xffff;
      }
    }
    const F = fleetByAddr(m, this.p.fleet!);
    const s16 = (v: number): number => (v << 16) >> 16;
    const prec = item.power;
    let si = s16(F.x + 0x7bd) % 0x870;
    let di = 0x80;
    const lat = s16(0x280 - F.y);
    if (si > 0x438) {
      di = 0x81;
      si = 0x870 - si;
    }
    const lon = Math.imul(Math.trunc(si / s16(prec * 6)), prec);
    const latv = Math.imul(Math.trunc(s16(Math.abs(lat) << 3) / s16(prec * 0x39)), prec);
    this.smallWin();
    message!(lat >= 0 ? 0x7e : 0x7f, s16(err + latv));
    message!(di, s16(err + lon));
    await this.waitClose();
  }

  // 29852 选测量者
  async pickSurveyor(): Promise<0 | 1> {
    const m = this.m;
    const P = this.c.persons!;
    for (;;) {
      const n = this.b.crewCount();
      const si = await this.b.listSel().select(0x89, n, "指派测量航海者");
      if (si === -1) return 0;
      if (m.person(P[si] & 0xff).skills & SkillFlag.SURVEY) return 1;
      this.smallWin();
      this.c.message!(0x2f3);
      await this.waitClose();
    }
  }

  // 29710 种类 8
  async useTool(it: number): Promise<void> {
    const { con, printf } = this.c;
    const S = this.S;
    const k = it - 0x17;
    if (k < 0 || k > 5) return this.cantUse(8);
    this.smallWin();
    if (k === 0) {
      const t = this.rt.time;
      printf!(S.hour, Math.trunc(t / 3));
      if (t % 3) printf!(S.minute, (t % 3) * 2);
    } else {
      con!.puts(k === 2 ? S.meow : S.farSight);
    }
    await this.waitClose();
  }

  // 29808 种类 9
  async useMedicine(it: number): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { con } = this.c;
    const S = this.S;
    if (it === 0x29) {
      this.smallWin();
      if ((g.weather & 0x10) === 0x10) {
        g.weather &= 0xef;
        con!.puts(S.ratGone);
      } else {
        con!.puts(S.noTrouble);
      }
      await this.waitClose();
    } else if (it === 0x2a) {
      this.smallWin();
      if ((g.weather & 0x0f) === 1) {
        g.weather &= 0xf0;
        this.c.palette!.selectTimePalette(this.rt.time, g.port === GameConst.EMPTY_SLOT, g.weather);     // 0fea:98ce = 1976e
        con!.puts(this.rt.time >= 0x0c && this.rt.time < 0x3c ? S.stormDay : S.stormNight);
        this.c.sfx?.off();                                             // 297b4: 9888
      } else {
        con!.puts(S.noTrouble2);
      }
      setSeaCooldown(m, this.c.sys.rng.random(6) + 0x0a);
      await this.waitClose();
    } else if (it === 0x2b) {
      this.smallWin();
      if ((g.weather & 0x20) === 0x20) {
        g.weather &= 0xdf;
        con!.puts(S.scurvyCured);
      } else {
        con!.puts(S.good);
      }
      await this.waitClose();
    } else {
      await this.cantUse(m.item(it).kindFlags & ItemFlag.KIND_MASK);
    }
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === it) {
        m.setInventory(i, GameConst.EMPTY_SLOT);
        break;
      }
    }
  }

  // 215bd 功能
  async functions(): Promise<0 | 1> {
    const g = this.m.globals;
    const { menu, palette } = this.c;
    const items = this.c.menuItems!(0x14).slice(0, 4);
    while (!palette!.ending) {
      menu!.disabled = 0;
      const r = await this.popMenu(0xf8, items, "功能");
      switch (r) {
        case 0: {
          const o = g.options;
          await this.settings();
          if ((g.options ^ o) & 0x80) {
            this.release(3);
            await this.reenter();
            this.press(3);
          }   // 环境设置不会改 bit7 (死码, 照搬)
          break;
        }
        case 1:
          if (g.port !== GameConst.EMPTY_SLOT) g.lastPort = 0x82;                // 读档后重新读入入口表但保留位置
          await this.saveLoad(0);
          break;
        case 2:
          if (await this.saveLoad(1)) {
            this.rt.time = this.rt.day = this.rt.month = 0xf0;
            return 1;
          }
          break;
        case 3: await this.quit(); break;
        default: return 0;
      }
    }
    return 0;
  }

  // 214cf 环境设置
  async settings(): Promise<void> {
    await this.ui.workbenches.runSettings(this.c, async () => {});
  }

  barFrame(x: number, y: number, wide = 0): void {
    const s = this.c.scr;
    const si = (x << 3) + 4;
    const e = wide ? 0x6a : 0x38;
    s.fillCols(x + 1, y, wide ? 0x0d : 7, 8, 5);
    s.fillRectPxPlanes(si, y, si + 5, y + 7, 5, 4);
    s.fillRectPxPlanes(si + e, y, si + e + 5, y + 7, 5, 4);
    s.rectOutline(si, y, si + e + 5, y + 7, 0);
    s.rectOutline(si + 5, y + 1, si + e, y + 6, 0);
    s.line(si, y, si + e + 5, y, 7);
    s.line(si, y, si, y + 7, 7);
    s.line(si + 5, y + 6, si + e, y + 6, 7);
    s.line(si + e, y + 1, si + e, y + 6, 7);
  }

  // seg0:92f7 百分比条
  bar(x: number, y: number, v: number, wide = 0): void {
    const s = this.c.scr;
    const [ca, cb] = this.c.barColors!;
    const c = v < 0 ? 0 : v > 100 ? 100 : v;
    const si = wide ? c : Math.trunc(c / 2);
    const x8 = x << 3;
    const full = wide ? 100 : 50;
    const end = wide ? 0x6d : 0x3b;
    if (si) s.fillRectPxPlanes(x8 + 0x0a, y + 2, x8 + si + 9, y + 5, ca, 4);
    if (si !== full) s.fillRectPxPlanes(x8 + si + 0x0a, y + 2, x8 + end, y + 5, cb, 4);
  }

  // 0fea:7042 = 16ee2(mode)
  async saveLoad(mode: number): Promise<0 | 1> {
    if (mode === 1) {
      const ok = await new Title(this.c).loadMenu();
      if (ok) {
        await this.reenter();
        return 1;
      }
      return 0;
    }
    await this.save(mode);
    return 0;
  }

  // 16cf0 存盘
  async save(mode: number): Promise<0 | 1> {
    if (!this.c.shell?.saveModal) return 0;
    const m = this.m;
    const g = m.globals;
    const f = this.c.saveFile!;
    let flag = mode;
    if (!(g.options & OptionFlag.SCENARIO)) flag = 2;
    else if (!(g.options & OptionFlag.ENDING_READY)) flag = 3;
    const sel = await this.c.shell.saveModal.open("save");
    if (sel === null || typeof sel !== "number") return 0;
    const h = new Uint8Array(15);
    const rt = this.rt;
    const d = rt.day;
    h[0] = d > 8 ? 0x30 + Math.trunc((d + 1) / 10) : 0x20;
    h[1] = 0x30 + (d + 1) % 10;
    h[2] = 0x2f;
    let k = 3;
    const cat = (s: Uint8Array): void => {
      for (let i = 0; s[i]; i++) h[k++] = s[i];
    };
    cat(this.p.months[rt.month]);
    cat(this.S.saveYear);
    h[9] = (0x30 + Math.trunc((rt.year + 1) / 10)) & 0xff;
    h[10] = 0x30 + (rt.year + 1) % 10;
    h[12] = g.port;
    h[13] = flag;
    g.year = rt.year;
    g.month = rt.month;
    g.day = rt.day;
    g.time = rt.time;
    f.writeSlot(sel, h, this.st.exportSaveBytes(), this.st.extraTradeLogs, {
      campaign: this.st.campaign,
      extBytes: this.st.exportExtBytes?.(),
    });
    this.c.shell?.showToast?.(`已保存到槽位 ${sel + 1}`);
    return 1;
  }

  async quit(): Promise<void> {
    const { win, con, menu, palette } = this.c;
    const yes = await this.ui.primitives.confirmDialog(
      () => this.dec(this.S.quitAsk),
      async () => {
        win!.shadowedSaved(0x11, 0xa0, 0x20, 0x50, 1);
        con!.puts(this.S.quitAsk);
        const r = await menu!.yesNo();
        await win!.close();
        return Boolean(r);
      },
    );
    if (!yes) return;
    await palette!.fadeBlack();
    palette!.ending = 0x88;
  }
}

export async function openDomSettings(ctx: GameContext): Promise<void> {
  await getUI(ctx).workbenches.runSettings(ctx, async () => {});
}
