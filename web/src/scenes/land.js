// scenes/land.js — 上陆探索 (MAIN.EXE 2e09 段: 34d54 上陆、34ccc 发现物、3453b 修理、34734 搜索) — docs/RE_NOTES.md 第 36 节
// 由 SeaScene.landExplore() 创建 (34ec7 选好位置之后, 或 seaFlags2 & LANDED_MASK 时直接调用)。
// 原版运行期变量 (不在存盘内): [b8de] = sea.landFlag (34ec7 设置, 地图格 0x59 时 0)、[b8e0] 补水可行、[bc18] 雇用的向导 → ctx.landRT
import { DiscoveryFlag, GameConst, MenuId, SeaFlag2, ShipSlotFlag } from "../model/flags.ts";
import { heroShipSlot } from "../model/world_helpers.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { ListSelect } from "../ui/dos/listsel.js";
import { decodeCleanCstr, toSimp } from "../ui/text_util.ts";

const ldS16 = v => (v << 16) >> 16;
const ldUmin = (a, b) => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);   // seg0:4d7c (无号)

export class Land {
  constructor(sea) {
    this.sea = sea; this.c = sea.c; this.st = sea.st; this.b = sea.b; this.S = sea.SS;
    this.rt = (this.c.landRT ??= { b8e0: 0, bc18: 0 });
    /** @type {any} */
    this.workbench = null;
  }
  get m() { return this.c.state.model; }
  get ui() { return getUI(this.c); }
  get flag() { return this.sea.landFlag ?? 0; }                         // [b8de] (BSS 初值 0)
  disc() { return this.m.discovery(this.m.globals.discoveryId); }       // seg0:5cce
  present(i) { return (heroShipSlot(this.m, i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE; }
  // 909b + 消息 + 490b + 796d
  async talk(n, ...a) { this.b.crewSpeaks(); this.c.message(n, ...a); await this.finishTalk(); }
  async finishTalk() {
    const { menu, win } = this.c;
    try {
      const text = this.ui.primitives.getDialogText();
      if (this.workbench && text) this.workbench.report(text);
      else if (this.workbench) await this.workbench.play(() => menu.waitPrompt());
      else await menu.waitPrompt();
    } finally {
      await win.close();
    }
  }
  // 909b + 消息 + 0fea:47fc + 796d
  async ask(n, ...a) {
    const { menu, win } = this.c;
    this.b.crewSpeaks(); this.c.message(n, ...a);
    const text = this.ui.primitives.getDialogText();
    if (this.workbench && text) {
      await win.close();
      return !this.mustLeave() && await this.workbench.confirm(text) && !this.mustLeave();
    }
    try {
      const r = this.workbench ? await this.workbench.play(() => menu.yesNo()) : await menu.yesNo();
      return !!r && (!this.workbench || !this.mustLeave());
    } finally {
      await win.close();
    }
  }

  // ================= 34d54 上陆 =================
  async run() {
    const m = this.m, g = m.globals, { menu, message, win, sys, palette } = this.c;
    const wideDom = this.ui.stage.isWideActive();
    const has = () => g.discoveryId !== GameConst.EMPTY_SLOT && !(this.disc().flags & DiscoveryFlag.FOUND);
    const landed = g.seaFlags2 & SeaFlag2.LANDED_MASK;
    if (!landed) {
      this.b.crewSpeaks();
      if (has()) message(0x1b7);
      message(0x1b8);
      const ok = await menu.yesNo();
      await win.close();
      if (!ok) { g.discoveryId = GameConst.EMPTY_SLOT; return; }
    } else if (wideDom && this.sea.landFlag == null && landed !== SeaFlag2.LANDED_MASK) {
      this.sea.landFlag = landed === 0x08 ? 1 : 0;
    }
    const r = sys.rng.random(100);                                      // 4dc4
    this.rt.b8e0 = ((m.heroPerson().getStats(7) * this.flag) & 0xffff) > r ? 1 : 0;
    if (wideDom) {
      const discovery = has();
      if (discovery) this.initDiscovery();
      else this.rt.bc18 = 0;
      g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
      await this.ui.workbenches.runLandHub(this, discovery);
      if (!this.explorationInterrupted()) await palette.fadeToTarget();
      return;
    }
    if (has()) { await this.discovery(); return; }                      // 34ccc
    const items = this.c.menuItems(MenuId.LAND_ACT).slice(0, 4);        // 3383a: MENU #0x24
    let si = 1;
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    while (si) {
      const sel = await menu.listMenu(0x40, 0x110, items, 0);           // 0fea:44c4 (不可取消)
      if (sel === 0) si = await this.leave();                           // 340c0
      else if (sel === 1) await this.repair();                          // 3453b
      else if (sel === 2) await this.search();                          // 34734
      else if (sel === 3) {                                             // [1004] |= [b8de] = 0 ? 0x3000 : 0x2800
        this.stay(false);
        si = 0;
      }
    }
    await palette.fadeToTarget();                                       // 99e8
  }
  // 340c0 离开: 0x1a1 是 → 0 (离开), 否 → 1
  async leave() { return (await this.ask(0x1a1)) ? 0 : 1; }
  stay(discovery) {
    const g = this.m.globals;
    g.seaFlags2 = (g.seaFlags2 & 0x7f) | (discovery ? 0x38 : this.flag ? 0x28 : 0x30);
  }

  landTitle() {
    const raw = this.c.menuItems?.(29)?.[3];
    return (raw && this.c.codec ? decodeCleanCstr(this.c.codec, raw).replace(/\s+/g, "") : "") || "登陆";
  }
  menuLabels(discovery) {
    const fb = discovery
      ? ["探索", "宴请住民", "粮食掠夺", "出航", "休息"]
      : ["出航", "紧急修理", "探索", "休息"];
    const raw = this.c.menuItems?.(discovery ? MenuId.DISCOVERY_ACT : MenuId.LAND_ACT);
    return fb.map((def, i) => {
      const s = raw?.[i] && this.c.codec ? decodeCleanCstr(this.c.codec, raw[i]).replace(/\s+/g, "") : "";
      return s || def;
    });
  }
  msg(id) {
    return this.c.messageText ? this.c.messageText(id) : "";
  }
  overview() {
    const m = this.m, id = m.globals.discoveryId, d = id === GameConst.EMPTY_SLOT ? null : this.disc();
    const discovered = !!(d && (d.flags & (DiscoveryFlag.KNOWN | DiscoveryFlag.FOUND)));
    const name = discovered && this.c.codec ? decodeCleanCstr(this.c.codec, ListSelect.colonyRec(this.c, id)) : "";
    const site = this.sea.landSite ?? d ?? { x: this.sea.wx(this.sea.fleet), y: this.sea.wy(this.sea.fleet) };
    const terrain = (d && !(d.flags & DiscoveryFlag.FOUND)) ? "村落" : this.flag ? "海岸" : "沙漠岸边";
    const displayName = name || terrain;
    const coords = `${site.x}, ${site.y}`;
    const state = {
      name: displayName,
      coords,
      location: `${displayName}（海图 ${coords}）`,
      discovered,
      discovery: d ? (discovered ? "已发现" : "尚未发现") : "",
      discoveryDetails: discovered && id !== GameConst.EMPTY_SLOT && this.b?.discoveryDetails ? this.b.discoveryDetails(id) : null,
      guides: ldS16(this.rt.bc18), food: 0, water: 0, material: 0, crew: 0, ships: 0,
    };
    for (const i of this.shipSlots()) {
      const cs = m.crewSlot(i);
      state.ships++;
      state.food += cs.food;
      state.water += cs.water;
      state.material += cs.material;
      state.crew += heroShipSlot(m, i).crew;
    }
    return state;
  }
  speakerInfo() {
    const m = this.m, order = [3, 4, 5, 2, 6];
    let who = GameConst.EMPTY_SLOT;
    for (let k = 0; k < order.length; k++) {
      let found = false;
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        const n = m.partyCrew(i);
        if (n === GameConst.EMPTY_SLOT) continue;
        who = n;
        if (m.person(n).role === order[k]) { found = true; break; }
      }
      if (found) break;
    }
    if (who === GameConst.EMPTY_SLOT) who = m.globals.hero;
    const p = m.person(who);
    const roles = this.b?.T?.crewRoles;
    const roleLabel = (roles && p.role < roles.length && this.c.codec ? decodeCleanCstr(this.c.codec, roles[p.role]) : "") || "船员";
    return {
      personId: who,
      name: (this.c.codec ? decodeCleanCstr(this.c.codec, p.givenNameBytes) : "") || "副官",
      roleLabel,
    };
  }
  explorationInterrupted() {
    return this.c.palette.ending || this.sea.timeAbort() || this.m.globals.port !== GameConst.EMPTY_SLOT;
  }
  mustLeave() {
    if (this.explorationInterrupted()) return true;
    const slots = this.shipSlots();
    return !slots.some(i => this.m.crewSlot(i).food) || !slots.some(i => heroShipSlot(this.m, i).crew);
  }
  shipSlots() {
    const slots = [];
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i)) slots.push(i);
    return slots;
  }

  // ================= 34ccc 发现物 =================
  initDiscovery() {
    this.sea.locationBits();                                            // 1fd9:333a
    this.rt.bc18 = 0;
  }
  async discovery() {
    const g = this.m.globals, { menu } = this.c;
    let si = 1;
    this.initDiscovery();
    const items = this.c.menuItems(MenuId.DISCOVERY_ACT).slice(0, 5);
    g.seaFlags2 &= ~SeaFlag2.LANDED_MASK;
    while (si) {
      const sel = await menu.listMenu(0x40, 0xf0, items, 0);
      if (sel === 0) await this.investigate();                          // 34966
      else if (sel === 1) await this.guides();                          // 34aa5
      else if (sel === 2) await this.hunt();                            // 34b74
      else if (sel === 3) si = await this.leave();                      // 340c0
      else if (sel === 4) { this.stay(true); si = 0; }
    }
    await this.c.palette.fadeToTarget();                                // 99e8
  }
  // 348b4: 有一艘「在」的船船员配置 food ≠ 0
  anyFood() { const m = this.m; for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i) && m.crewSlot(i).food) return 1; return 0; }
  // 34a5e / 34bd1: (100 − min(主角 +21 / 2 × +25 / 25 + +21 / 2, 100)) >> 1
  attackPct() {
    const hero = this.m.heroPerson(), a = hero.getStats(5) >> 1;
    const v = ldUmin((Math.trunc(ldS16((a * hero.battleLevel) & 0xffff) / 25) + a) & 0xffff, 100);
    return ((100 - v) & 0xffff) >> 1;
  }
  // 348ff: 各「在」的船 水手 += (水手 × p 的低 16 比特) / −100; show 时在目前的窗口印 0x1ab (损失合计)
  crewLoss(p, show) {
    const m = this.m; let sum = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const S = heroShipSlot(m, i), q = ldS16(Math.imul(p, ldS16(S.crew)) & 0xffff);
      sum = (sum + Math.trunc(q / 100)) & 0xffff;
      S.crew = (S.crew + Math.trunc(q / -100)) & 0xffff;
    }
    if (show) this.c.message(0x1ab, ldS16(sum));
  }
  // 34966 调查
  async investigate() {
    const hero = this.m.heroPerson(), d = this.disc();
    if (!this.anyFood()) return this.talk(0x1ac);
    if (d.flags & DiscoveryFlag.KNOWN) return this.talk(0x1b0);
    const v = (Math.trunc((7 * hero.getStats(3)) / 20) + Math.trunc((3 * hero.getStats(7)) / 20) + this.rt.bc18) & 0xff;
    if (v <= d.importance) return this.talk(0x1ad);
    if (this.workbench) return this.workbench.play(() => this.revealDiscovery(d));
    await this.revealDiscovery(d);
  }
  async revealDiscovery(d) {
    const { message, menu, win, graph } = this.c;
    const type = d.flags & DiscoveryFlag.KIND_MASK;
    const eventArtUrl = !type ? this.ui.primitives.resolveEventArtUrl("GRAPH.DAT", 0x40) : null;
    if (!type) {                                                        // 2103 + 5b5d(GRAPH #0x40, 0xa0, 0x10) + 9768(0c18) / 9804(3c), 不放键
      this.sea.clearCache();
      if (!eventArtUrl) graph.draw(0x40, 0xa0, 0x10);
      this.c.sfx?.voice(0x0c18); this.c.sfx?.note(0x3c);
    }
    this.b.crewSpeaks();
    const cat = this.b.BG.discCats[type];                               // DS:0952[种类]
    if (type === 1 || type === 5) { message(0x1ae, cat); this.crewLoss(this.attackPct(), 1); }   // 土人 / 怪物
    else message(0x1af, cat);
    if (eventArtUrl) this.ui.primitives.setDialogEventArtUrl(eventArtUrl);
    d.flags |= DiscoveryFlag.KNOWN;
    try {
      if (this.workbench && this.mustLeave()) return;
      this.workbench?.report(this.ui.primitives.getDialogText());
      await menu.waitPrompt();
    } finally {
      await win.close();
    }
    if (!this.workbench || !this.mustLeave()) await this.b.discInfo(this.m.globals.discoveryId); // 347a0
  }
  // 34aa5 雇用向导
  async guides() {
    const m = this.m, sea = this.sea;
    if (!(await this.ask(0x1b1))) return;
    let found = -1;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i) && ldS16(m.crewSlot(i).food) >= 20) { found = i; break; }
    if (found >= 0) {
      const cs = m.crewSlot(found);
      cs.food -= 20;
      sea.seaPanel();                                                   // 8067
      this.rt.bc18 = (this.rt.bc18 + 5) & 0xffff;
      await this.talk(0x1b2, ldS16(this.rt.bc18));
    } else await this.talk(0x1b3);
  }
  // 34b74 狩猎
  async hunt() {
    const hero = this.m.heroPerson(), { message, win, sys } = this.c;
    if (!(await this.ask(0x1b4))) return;
    const si = ((sys.rng.random(5) + 2) * 10) & 0xffff;
    this.b.crewSpeaks(); message(0x1b5, si);
    if (sys.rng.random(4) === 0) { message(0x1b6); this.crewLoss(this.attackPct(), 1); }
    if (this.workbench && this.mustLeave()) await win.close();
    else await this.finishTalk();
    const s6 = hero.getStats(6), s7 = hero.getStats(7);
    hero.setStats(6, s6 - ldUmin(2, (s6 - 50) & 0xffff));               // +22 < 50 时也减 2 (原版)
    hero.setStats(7, s7 - ldUmin(2, s7));
    this.rt.bc18 = 0;
    if (!this.workbench || !this.mustLeave()) await this.giveFood(si);  // 34b42
    this.sea.seaPanel();                                                // 8067
  }
  // 34b42: 未装载货物 [粮食 0x81] × n → 0fea:e788 舰队表 + 0fea:fe57 分配
  async giveFood(n) {
    const goods = new Array(9).fill(0xff), amt = new Array(9).fill(0);
    goods[0] = 0x81; amt[0] = n & 0xffff;
    this.b.fleetTable();
    if (this.workbench && !this.c.codec) await this.workbench.play(() => this.b.distribute(goods, amt));
    else await this.b.distribute(goods, amt);
  }

  // ================= 3453b 修理 =================
  async repair() {
    const { menu, win } = this.c, m = this.m, sea = this.sea;
    for (;;) {
      const r = await this.b.listSel().select(0x8a, this.b.fleetShips());   // 340e5: 0fea:2dea + 清单 0x8a
      if (r < 0) break;
      const slot = this.c.persons[r] & 0xff, S = heroShipSlot(m, slot);
      if (this.ui.stage.isWideActive()) {
        await this.repairWide(slot, S);
        continue;
      }
      if (!(await this.repairWin(S))) continue;                         // 340f5
      for (;;) {
        this.repairBars(S);                                             // 341cd
        const sel = await menu.customMenu(3, 1, 1);                     // 0fea:4684 ([a158] = 3)
        if (sel === 0xff) { await win.close(); break; }
        await this.repairDo(slot, sel);                                 // 343a6
      }
    }
    sea.fleetDurability(sea.fleet);                                     // 0fea:83f9
  }
  shipTypeOf(S) { const m = this.m; return m.shipType(m.ship(S.ship).type); }
  repairRows(S) {
    const T = this.shipTypeOf(S);
    return [
      { label: "耐久", cur: S.durability, max: S.maxDurability },
      { label: "转向", cur: S.turn, max: T.turn },
      { label: "推进", cur: S.propulsion, max: T.propulsion },
    ];
  }
  repairShips() {
    return this.shipSlots().map(slot => {
      const S = heroShipSlot(this.m, slot);
      return { slot, name: decodeCleanCstr(this.c.codec, this.m.ship(S.ship).nameBytes), rows: this.repairRows(S) };
    });
  }
  // 340f5 现代羊皮纸上陆修理弹窗
  async repairWide(slot, S) {
    const m = this.m;
    for (;;) {
      const rows = this.repairRows(S);
      if (rows.every(({ cur, max }) => cur >= max)) {
        await this.talk(0x1a2);
        return;
      }
      const shipName = toSimp(decodeCleanCstr(this.c.codec, m.ship(S.ship).nameBytes));
      const sel = await this.ui.workbenches.runLandRepair(shipName, rows);
      if (sel == null || sel < 0) break;
      await this.repairDo(slot, sel);
    }
  }
  // 340f5: 三项都满 → 0x1a2 返回 0; 否则窗口与三个长条外框
  async repairWin(S) {
    const { win, con } = this.c, T = this.shipTypeOf(S), cm = this.sea.commandsObj();
    if (S.durability === S.maxDurability && S.turn === T.turn && T.propulsion === S.propulsion) { await this.talk(0x1a2); return 0; }
    win.shadowedSaved(0x14, 0x60, 0x18, 0x80, 0);                       // 7849(0x14, 0x60, 0x18, 0x80, 0)
    con.right = 0x2b; con.left = 0x18;
    con.setCursor(0x18, 0x70); con.puts(this.S.landDur); cm.barFrame(con.left + 2, 0x84, 1);
    con.setCursor(con.left, 0x90); con.puts(this.S.landTurn); cm.barFrame(con.left + 2, 0xa4, 1);
    con.setCursor(con.left, 0xb0); con.puts(this.S.landProp); cm.barFrame(con.left + 2, 0xc4, 1);
    return 1;
  }
  // 341cd: 三项「%3d/%3d」与长条 (91a1), 点击区 [a158] = 3 + 窗口
  repairBars(S) {
    const { con, printf, menu } = this.c, T = this.shipTypeOf(S), cm = this.sea.commandsObj(), R = menu.rects;
    con.left = 0x18; con.right = 0x2b;
    con.puts(this.S.landHdr);                                           // DS:b8f1
    menu.count = 3;
    const L = con.left;
    const row = (k, y, fmt, cur, max) => {
      R[k] = { x0: L << 3, x1: (L + 4) << 3, y0: y, y1: y + 0x10 };
      con.setCursor(L + 0x0b, y); printf(fmt, cur, max);
      cm.bar(L + 2, y + 0x14, Math.trunc((100 * cur) / max), 1);        // 最大 = 0 时原版除以零
    };
    row(0, 0x70, this.S.landV1, S.durability, S.maxDurability);
    row(1, 0x90, this.S.landV2, S.turn, T.turn);
    row(2, 0xb0, this.S.landV3, S.propulsion, T.propulsion);
    R[3] = { x0: 0xa0, x1: 0x160, y0: 0x60, y1: 0xe0 };
  }
  // 343a6: 以资材修理 (每 1 单位 +5)
  async repairDo(slot, sel) {
    const m = this.m, sea = this.sea, k = sel & 0xff;
    let total = 0;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.present(i)) total = (total + m.crewSlot(i).material) & 0xffff;
    if (!total) return this.talk(0x1a3);
    const S = heroShipSlot(m, slot), T = this.shipTypeOf(S);
    const d = [S.maxDurability - S.durability, T.turn - S.turn, T.propulsion - S.propulsion];
    if (!d[k]) return this.talk(0x1a4);
    const max = ldUmin(total, Math.trunc(ldS16(d[k] + 4) / 5));
    const { win } = this.c;
    this.b.crewSpeaks(); this.c.message(0x1a5, ldS16(max));
    let amount;
    if (this.workbench) {
      const text = this.ui.primitives.getDialogText();
      await win.close();
      if (this.mustLeave()) return;
      amount = await this.workbench.repairAmount(text, max);
      if (!amount || this.mustLeave()) return;
    } else {
      amount = await this.b.numpad.input(0, ldS16(max));                // 592a
      await win.close();
    }
    const n = amount & 0xffff;
    this.takeMaterials(n);                                              // 3434d
    if (!this.workbench) sea.seaPanel();                                // 8067
    const add = Math.imul(5, n) & 0xffff;
    if (k === 0) S.durability = ldUmin(S.maxDurability, S.durability + add);
    else if (k === 1) S.turn = ldUmin(T.turn, S.turn + add);
    else if (k === 2) S.propulsion = ldUmin(T.propulsion, S.propulsion + add);
    if (this.workbench) {
      sea.fleetDurability(sea.fleet);
      sea.seaPanel();
    }
  }
  // 3434d: 依船位顺序从「在」的船扣资材
  takeMaterials(n) {
    const m = this.m; let rem = n & 0xffff;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      if (!this.present(i)) continue;
      const cs = m.crewSlot(i), old = cs.material;
      cs.material = old - ldUmin(old, rem);
      rem = (rem + cs.material - old) & 0xffff;
      if (!rem) break;
    }
  }

  // ================= 34734 搜索 =================
  async search() {
    const g = this.m.globals;
    if (g.discoveryId !== GameConst.EMPTY_SLOT) {
      const d = this.disc();
      if ((d.flags & 0xf0) === 0xa0) { await this.treasure(d); d.flags |= 0x10; return; }   // 346d8
    }
    await this.water();                                                 // 3466c
  }
  // 346d8: 0x1af (道具名); 随身物第一格「值 − 道具 = 0xF6」时放进该道具 (原版的条件)
  async treasure(d) {
    const m = this.m, it = d.item;
    await this.talk(0x1af, m.item(it).nameBytes);
    for (let i = 0; i < GameConst.INV_SLOTS; i++) if (((m.inventory(i) - it) & 0xff) === 0xf6) { m.setInventory(i, it); break; }
  }
  // 3466c 补水
  async water() {
    if (!this.flag && !(await this.ask(0x1a8))) return;
    if (!this.rt.b8e0) return this.talk(0x1a9);
    if (this.workbench) { this.workbench.showWater(); return; }
    if (this.ui.stage.isWideActive() && this.c.codec) {
      const adds = await this.ui.workbenches.runLandWater(this.waterOptions());
      if (adds) this.applyWater(adds);
      return;
    }
    await this.talk(0x1aa);
    await this.fillWater();                                             // 345b2
  }
  // 现代羊皮纸多船一体化上陆补水工作台（单窗批量调配各船水量、按粮补水/全补满）
  waterOptions() {
    const m = this.m, codec = this.c.codec, art = this.c.art;
    const nShips = this.b.fleetShips();
    const ships = [];
    for (let i = 0; i < nShips; i++) {
      const slot = this.c.persons[i] & 0xff;
      const slotView = heroShipSlot(m, slot);
      const cs = m.crewSlot(slot);
      const ship = m.ship(slotView.ship);
      const usedCargo = this.b.cargoUsed(slot);
      const maxCargo = ldS16(ship.maxCargo);
      const free = Math.max(0, maxCargo - usedCargo);
      ships.push({
        slot,
        name: toSimp(decodeCleanCstr(codec, ship.nameBytes)),
        captain: toSimp(decodeCleanCstr(codec, m.person(cs.captain).givenNameBytes)),
        shipImgUrl: art?.shipUrl?.(ship.type) ?? null,
        crew: Math.max(0, ldS16(slotView.crew)),
        waterRaw: Math.max(0, ldS16(cs.water)),
        foodRaw: Math.max(0, ldS16(cs.food)),
        usedCargo,
        maxCargo,
        free,
      });
    }
    const greetMsg = toSimp(this.b.captureMessage(0x1aa).trim()) || undefined;
    const fullMsg = toSimp(this.b.captureMessage(0x1a6).trim()) || undefined;
    return { ships, greetMsg, fullMsg };
  }
  applyWater(adds) {
    const m = this.m;
    for (const [slot, add] of adds) {
      if (add <= 0) continue;
      const cs = m.crewSlot(slot);
      cs.water = Math.imul(Math.trunc(ldS16(cs.water) / 10) + add, 10) & 0xffff;
    }
    this.sea.seaPanel();                                                // 8067
  }
  // 345b2: 清单 0x8b 选船 → 尚可装载量 → 计算机 → 水 = (水 / 10 + n) × 10
  async fillWater() {
    const m = this.m, sea = this.sea, { message, win } = this.c;
    for (;;) {
      const r = await this.b.listSel().select(0x8b, this.b.fleetShips());   // 345a2
      if (r < 0) return;
      const slot = this.c.persons[r] & 0xff, cs = m.crewSlot(slot), ship = m.ship(heroShipSlot(m, slot).ship);
      const free = (ship.maxCargo - this.b.cargoUsed(slot)) & 0xffff;   // 5d36
      if (!free) { await this.talk(0x1a6); continue; }
      this.b.crewSpeaks(); message(0x1a7, ship.nameBytes, ldS16(free));
      const n = await this.b.numpad.input(0, ldS16(free));              // 592a
      cs.water = Math.imul(Math.trunc(ldS16(cs.water) / 10) + n, 10) & 0xffff;
      await win.close();
      sea.seaPanel();                                                   // 8067
    }
  }
}
