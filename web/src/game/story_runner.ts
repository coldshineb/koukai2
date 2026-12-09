// game/story_runner.ts — 语义化剧情 JSON (uw2-story-v1) 的直接执行引擎
// 支持高层融合指令 (say / get_field / set_field / alu_field / set / calc / when) 与结构化流程树。
import { DS } from "../model/schema_views.ts";
import { GameConst, ShipSlotFlag } from "../model/flags.ts";
import { getCashCap } from "../core/prefs.ts";
import {
  appendTradeLog,
  fleetShipSlot,
  heroFleet,
  setHeroMoney,
  setPortBuildDays,
  writeShipName,
} from "../model/world_helpers.ts";
import { calcCargoUsed } from "../domain/fleet.ts";
import { discardInventorySlot } from "../domain/inventory.ts";
import { requestStoryCrew } from "../model/story_crew.ts";
import type { IScenarioHost, ScenarioWindowDef } from "../ui/dos/protocol.ts";
import { ENV_COMMON, ENV_HERO, ScenarioMemoryAdapter, SC_STRLEN, type ScenarioEnv } from "./scenario_adapter.ts";
import { runGaidenCallback } from "./gaiden_callbacks.ts";
import { encodeTextForFont, encodeTextLossy } from "../ui/t2s.ts";
import { encodeUtf8FieldBytes } from "../core/utf8_cstr.ts";
import { decodeCleanCstr } from "../ui/text_util.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { getBuildingLabel } from "../ui/speaker_names.ts";
import {
  parseFieldTarget,
  parseOperandToken,
  parseWhenExpr,
  type StoryAluFn,
  type StoryCond,
  type StoryDoc,
  type StoryHandler,
  type StoryOperand,
  type StorySection,
  type StoryStep,
} from "./story_schema.ts";

const srS16 = (v: number): number => (v << 16) >> 16;
const srUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

type ExecSignal =
  | { readonly type: "none" }
  | { readonly type: "stop" }
  | { readonly type: "break" }
  | { readonly type: "continue" }
  | { readonly type: "exit"; readonly target: string };

const SIG_NONE: ExecSignal = { type: "none" };
const SIG_STOP: ExecSignal = { type: "stop" };
const SIG_BREAK: ExecSignal = { type: "break" };
const SIG_CONTINUE: ExecSignal = { type: "continue" };

export class StoryRunner {
  readonly c: any;
  readonly mem: ScenarioMemoryAdapter;
  readonly host: IScenarioHost;
  readonly onWarn: (msg: string) => void;

  vm: { windows: ScenarioWindowDef[]; textColor: string; seed0: number } | null = null;
  textColor = new Uint8Array(0);
  seed = 0;

  cur = -1;
  readonly stack: [number, number] = [0xff, 0xff];
  count = 0;

  env!: ScenarioEnv;
  doc: StoryDoc | null = null;
  chap = 0;
  sec = 0;
  section: StorySection | null = null;
  handler: StoryHandler | null = null;
  triggerPort = 0xff;
  b876 = 0;
  nextSec = 0;
  nextChap = 0;
  ret = 1;
  duelHpFn: (() => number) | null = null;
  scenarioRef: any = null;
  lastUtf8Text = "";
  blackout = false;

  constructor(
    ctx: any,
    mem: ScenarioMemoryAdapter,
    host: IScenarioHost,
    onWarn: (msg: string) => void,
    duelHpFn: (() => number) | null = null,
    scenarioRef: any = null,
  ) {
    this.c = ctx;
    this.mem = mem;
    this.host = host;
    this.onWarn = onWarn;
    this.duelHpFn = duelHpFn;
    this.scenarioRef = scenarioRef;
  }

  get m() { return this.c.state.model; }
  get str() { return this.mem.str; }
  get isGaiden(): boolean { return this.doc?.campaign === "gaiden" || this.c.state?.campaign === "gaiden"; }
  get isUtf8Doc(): boolean { return this.doc?.encoding === "utf8"; }
  get money(): number { return this.m.globals.money; }
  set money(v: number) { setHeroMoney(this.m, v, getCashCap(this.c)); }

  setVmConfig(vm: { windows: ScenarioWindowDef[]; textColor: string; seed0: number }): void {
    this.vm = vm;
    this.seed = vm.seed0 >>> 0;
    this.textColor = Uint8Array.from((vm.textColor.match(/../g) || []).map(x => parseInt(x, 16)));
  }

  // ---------------- 变量 / 标志 / 内存读写 ----------------
  rd8(a: number): number { return this.mem.rd8(a); }
  wr8(a: number, v: number): void { this.mem.wr8(a, v); }
  rd16(a: number): number { return this.mem.rd16(a); }
  wr16(a: number, v: number): void { this.mem.wr16(a, v); }
  varAddr(i: number): number {
    if (this.isGaiden) {
      return (this.env === ENV_HERO ? DS.EXT_HERO_VARS : DS.EXT_COMMON_VARS) + 4 * i;
    }
    return this.env.vars + 2 * i;
  }
  getVar(i: number): number {
    return this.isGaiden ? this.mem.rd32(this.varAddr(i)) : this.rd16(this.varAddr(i));
  }
  setVar(i: number, v: number): void {
    if (this.isGaiden) this.mem.wr32(this.varAddr(i), v | 0);
    else this.wr16(this.varAddr(i), v);
  }
  nextRand(range: number): number {
    if (!range) return 0;
    this.seed = (Math.imul(this.seed, 0x5d588b65) + 1) >>> 0;
    return ((this.seed >>> 8) & 0x7fff) % range;
  }
  getFlag(i: number): number { return (this.rd8(this.env.flags + (i >> 3)) >> (i & 7)) & 1; }
  setFlag(i: number, on: boolean | number): void {
    const a = this.env.flags + (i >> 3), m = 1 << (i & 7);
    this.wr8(a, on ? this.rd8(a) | m : this.rd8(a) & ~m);
  }

  evalSrc(o: StoryOperand): { w: number; b: number } {
    if ("var" in o) {
      if (this.isGaiden) {
        const v = this.getVar(o.var);
        return { w: v, b: v & 0xff };
      }
      const a = this.varAddr(o.var);
      return { w: this.rd16(a), b: this.rd8(a) };
    }
    if ("ptr" in o) { const a = this.getVar(o.ptr) & 0xffff; return { w: this.rd16(a), b: this.rd8(a) }; }
    if ("flag" in o) { const v = this.getFlag(o.flag) ? 0xffff : 0; return { w: v, b: v & 0xff }; }
    if ("imm" in o) return { w: this.isGaiden ? (o.imm | 0) : (o.imm & 0xffff), b: o.imm & 0xff };
    return { w: 0, b: 0 };
  }

  dstAddr(o: StoryOperand): number {
    return "var" in o ? this.varAddr(o.var) : (this.getVar((o as { ptr: number }).ptr) & 0xffff);
  }

  evalCond(c: StoryCond): boolean {
    if ("op" in c) {
      if (c.op === "not") return !this.evalCond(c.expr);
      if (c.op === "and") return c.args.every(a => this.evalCond(a));
      return c.args.some(a => this.evalCond(a));
    }
    let res: boolean;
    if ("flag" in c.dst) {
      const a = this.getFlag(c.dst.flag);
      const b = "flag" in c.src ? this.getFlag(c.src.flag) : (c.src as { imm: number }).imm;
      res = c.cmp === "ne" ? a !== b : a === b;
    } else {
      const s = this.evalSrc(c.src).w;
      const d = "var" in c.dst ? this.getVar(c.dst.var) : this.rd16(this.dstAddr(c.dst));
      switch (c.cmp) {
        case "eq": res = s === d; break;
        case "ne": res = s !== d; break;
        case "ge": res = s <= d; break;
        default: res = s >= d; break;
      }
    }
    return c.not ? !res : res;
  }

  private applyAlu(fn: StoryAluFn, di: number, si: number, step: StoryStep): number {
    switch (fn) {
      case "add": return di + si;
      case "sub": return di - si;
      case "mul": return Math.imul(di, si);
      case "div":
        if (si) return this.isGaiden ? Math.trunc(di / si) : Math.trunc((di & 0xffff) / si);
        console.error("劇本除以 0", step);
        return 0xffff;
      case "or": return di | si;
      case "and": return di & si;
      case "shr": return this.isGaiden ? (di >> (si & 7)) : ((di & 0xffff) >>> (si & 7));
      case "shl": return di << (si & 7);
    }
  }

  private resolveTargetAddr(target: string): number {
    const parsed = parseFieldTarget(target);
    const idx = "var" in parsed.index ? this.getVar(parsed.index.var) & 0xff : parsed.index.imm;
    return this.mem.recordAddr(parsed.kind, idx, parsed.field);
  }

  private execMov(size: "word" | "byte" | "sys", dst: StoryOperand, src: StoryOperand): void {
    if (size === "sys") {
      const n = (src as { sys: number }).sys, r = this.c.rt;
      if (n === 0) {
        const a = this.dstAddr(dst);
        for (let i = 0; ; i++) { const b = this.str[i]; this.wr8(a + i, b); if (!b) break; }
        return;
      }
      let v = 0;
      switch (n) {
        case 1: { const fl = heroFleet(this.m); v = Math.trunc(srS16(fl.x) / 24) + Math.trunc(srS16(fl.y) / 24) * 90; break; }
        case 2: v = r.year; break;
        case 3: v = r.month; break;
        case 4: v = r.day; break;
        case 5: v = this.m.globals.port; break;
        case 6: v = this.duelHpFn ? this.duelHpFn() : 0; break;
        case 7: v = r.time; break;
      }
      this.setVar("var" in dst ? dst.var : (dst as { ptr: number }).ptr, v);
      return;
    }
    const s = this.evalSrc(src);
    if ("flag" in dst) { this.setFlag(dst.flag, s.w !== 0); return; }
    if ("var" in dst && this.isGaiden) {
      this.setVar(dst.var, size === "byte" ? s.b : s.w);
      return;
    }
    const a = this.dstAddr(dst);
    if (size === "word") this.wr16(a, s.w);
    else if ("var" in dst) this.wr16(a, s.b);
    else this.wr8(a, s.b);
  }

  // ---------------- 文本编码与 $dNN/$n/$s/$rNN 展开 ----------------
  encodeText(text: string): Uint8Array {
    return this.c.font.encode(text ?? "{00}");
  }

  decodeCstrUtf8(addr: number): string {
    const a = addr & 0xffff;
    const hit = this.mem.utf8Ptrs.get(a);
    if (hit !== undefined) return hit;
    const bytes: number[] = [];
    for (let i = 0; i < 128; i++) {
      const b = this.rd8(a + i);
      if (!b) break;
      bytes.push(b);
    }
    if (!bytes.length) return "";
    const u8 = Uint8Array.from(bytes);
    if (this.c.codec?.decode) {
      return decodeCleanCstr(this.c.codec, u8);
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(u8).trim();
  }

  expandTextUtf8(text: string): string {
    const H = this.m.heroPerson().addr;
    const expanded = (text ?? "").replace(/\$([nsdrxy])(\d{2})?/g, (full, code: string, num?: string) => {
      if (code === "n") return this.decodeCstrUtf8(H);
      if (code === "s") return this.decodeCstrUtf8(H + 0x0d);
      if (code === "d" && num) return String(this.getVar(parseInt(num, 10)));
      if (code === "r" && num) return this.decodeCstrUtf8(this.getVar(parseInt(num, 10)) & 0xffff);
      if (code === "x" && num) return String(this.getVar(parseInt(num, 10)));
      if (code === "y" && num) return String(this.getVar(parseInt(num, 10)));
      return full;
    });
    this.lastUtf8Text = expanded;
    this.str.fill(0);
    if (this.c.font?.encode) {
      const enc = encodeTextForFont(this.c.font, expanded);
      if (enc) {
        this.str.set(enc.slice(0, SC_STRLEN - 1));
      } else {
        // 逐字尽量回写旧字库编码（避免个别生僻字或标点导致整串清空）
        const out: number[] = [];
        for (const ch of expanded) {
          const b = encodeTextForFont(this.c.font, ch);
          if (b && out.length + b.length < SC_STRLEN) {
            for (let i = 0; i < b.length; i++) out.push(b[i]);
          }
        }
        if (out.length) this.str.set(out);
      }
    }
    return expanded;
  }

  showUtf8Text(text: string): void {
    if (this.host.showTextUtf8) {
      this.host.showTextUtf8(text);
      return;
    }
    if (this.c.font?.encode) {
      this.str.fill(0);
      this.str.set(encodeTextLossy(this.c.font, text).slice(0, SC_STRLEN - 1));
    }
    this.host.showText(this.str);
  }

  expandText(text: string): void {
    const b = this.encodeText(text), H = this.m.heroPerson().addr, out: number[] = [];
    const cstr = (a: number) => {
      for (let i = a; ; i++) {
        const v = this.rd8(i);
        if (!v) break;
        out.push(v);
      }
    };
    for (let i = 0; i < b.length && b[i]; ) {
      if (b[i] >= 0x80) { out.push(b[i], b[i + 1]); i += 2; continue; }
      if (b[i] !== 0x24) { out.push(b[i++]); continue; }
      const e = b[i + 1];
      i += 2;
      if (e === 0x64) {
        const k = (b[i] - 0x30) * 10 + b[i + 1] - 0x30;
        i += 2;
        for (const ch of String(this.getVar(k))) out.push(ch.charCodeAt(0));
      } else if (e === 0x6e) cstr(H);
      else if (e === 0x73) cstr(H + 0x0d);
      else if (e === 0x72) {
        const k = (b[i] - 0x30) * 10 + b[i + 1] - 0x30;
        i += 2;
        cstr(this.getVar(k));
      } else out.push(e);
    }
    this.str.fill(0);
    this.str.set(out.slice(0, SC_STRLEN - 1));
  }

  // ---------------- 发言窗口 ----------------
  W(i: number): ScenarioWindowDef { return this.vm!.windows[i]; }
  clearText(): void { this.host.clearWindowText(this.W(this.cur)); }
  selectWin(): void { this.host.selectWindow(this.W(this.cur), this.textColor); }
  openTop(): void {
    const id = this.stack[this.count - 1];
    this.host.openWindow(id, this.W(this.cur));
    if (id !== 3) this.selectWin();
  }
  winOpen(b: number): void {
    if (b >= 4) return;
    if (this.cur >= 0 && this.cur !== 3) this.clearText();
    this.cur = b;
    if (this.stack[0] === b || this.stack[1] === b) { this.selectWin(); return; }
    if (this.count >= 2) return;
    this.stack[this.count++] = b;
    this.openTop();
  }
  async closeTop(): Promise<void> {
    const id = this.stack[this.count - 1];
    if (id === 0) this.cur = id;
    await this.host.closeWindow(id, this.W(id));
    this.count--;
    this.stack[this.count] = 0xff;
  }
  async closeAll(): Promise<void> {
    while (this.count) await this.closeTop();
    if (this.isGaiden) this.host.closeAllPictures?.();
    this.cur = -1;
  }

  // ---------------- 舰队辅助 ----------------
  slotView(i: number) { return fleetShipSlot(heroFleet(this.m), i); }
  active(i: number): boolean { return (this.slotView(i).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE; }
  used(i: number): number {
    const cs = this.m.crewSlot(i);
    const goods = Array.from({ length: GameConst.CARGO_SLOTS }, (_, k) => cs.getCargoGoods(k));
    const amts = Array.from({ length: GameConst.CARGO_SLOTS }, (_, k) => cs.getCargoAmts(k));
    return calcCargoUsed(cs.water, cs.food, cs.material, cs.ammo, goods, amts);
  }
  free(i: number): number {
    // An overloaded legacy ship has no room, not 65535 units of unsigned room.
    return Math.max(0, this.m.ship(this.slotView(i).ship).maxCargo - this.used(i));
  }

  private isFreightOffer(): boolean {
    return this.env === ENV_COMMON && this.chap === 1 && this.sec === 0;
  }

  /** Plan without changing a single hold. A matching row takes precedence over an empty one. */
  private cargoTargets(goods: number): { ship: number; row: number; held: number; space: number }[] {
    const targets: { ship: number; row: number; held: number; space: number }[] = [];
    if (goods === GameConst.EMPTY_SLOT) return targets;
    for (let ship = 0; ship < GameConst.FLEET_SHIPS; ship++) {
      if (!this.active(ship)) continue;
      const cs = this.m.crewSlot(ship);
      let row: number = -1;
      for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
        const kind = cs.getCargoGoods(k);
        if (kind === goods) { row = k; break; }
        if (kind === GameConst.EMPTY_SLOT && row < 0) row = k;
      }
      if (row < 0) continue;
      const held = cs.getCargoGoods(row) === goods ? cs.getCargoAmts(row) : 0;
      const space = Math.min(this.free(ship), 0xffff - held);
      if (space > 0) targets.push({ ship, row, held, space });
    }
    return targets;
  }
  captainCandidate(): number {
    const m = this.m, L: number[] = [];
    let k = 0;
    for (; k < GameConst.FLEET_SHIPS; k++) if (m.crewSlot(k).captain === m.globals.hero) break;
    if (k === GameConst.FLEET_SHIPS) L.push(m.globals.hero);
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      const n = m.partyCrew(i);
      if (n !== GameConst.EMPTY_SLOT && m.person(n).role > 2) L.push(n);
    }
    this.c.persons ??= [];
    for (let i = 0; i < L.length; i++) this.c.persons[i] = L[i];
    return this.c.persons[0] & 0xff;
  }
  panels(): void { this.host.refreshPanels(); }

  // ---------------- 章节与触发匹配 ----------------
  matchTrigger(doc: StoryDoc, env: ScenarioEnv, port: number, building: number): boolean {
    this.doc = doc;
    this.triggerPort = port;
    this.b876 = building;
    if (this.chap === 0xff) { this.section = null; return false; }
    const ch = doc.chapters[this.chap];
    if (!ch) { this.chap = 0xff; this.section = null; return false; }
    const sec = ch.sections[this.sec];
    if (!sec) {
      this.onWarn(`劇本 ${doc.id} 章 ${this.chap} 節 ${this.sec} 不存在`);
      this.section = null;
      return false;
    }
    this.section = sec;
    for (const tr of sec.triggers) {
      if (!(tr.port === port || (port < env.portMax && tr.port === 0xa3))) continue;
      if (!(tr.building === building || tr.building === 0xff)) continue;
      const h = sec.handlers[tr.handler];
      if (!h) continue;
      this.handler = h;
      return true;
    }
    return false;
  }

  advanceSectionOrChapter(doc: StoryDoc): void {
    if (this.nextSec) {
      this.sec = (this.sec + 1) & 0xff;
      if (this.chap !== 0xff) {
        const ch = doc.chapters[this.chap];
        if (!ch) this.chap = 0xff;
        else {
          const sec = ch.sections[this.sec];
          if (!sec) this.onWarn(`劇本 ${doc.id} 章 ${this.chap} 節 ${this.sec} 不存在`);
          else this.section = sec;
        }
      }
    }
    if (this.nextChap) {
      this.chap = (this.chap + 1) & 0xff;
      this.sec = 0;
      for (let i = 0; i < 4; i++) this.wr8(this.env.flags + i, 0);
      if (this.chap !== 0xff) {
        const ch = doc.chapters[this.chap];
        if (!ch) this.chap = 0xff;
        else {
          const sec = ch.sections[0];
          if (!sec) this.onWarn(`劇本 ${doc.id} 章 ${this.chap} 節 0 不存在`);
          else this.section = sec;
        }
      }
    }
  }

  // ---------------- 执行剧情动作树 ----------------
  async runHandler(doc: StoryDoc, env: ScenarioEnv): Promise<number> {
    this.doc = doc;
    const hero = this.m.heroPerson(), r = this.c.rt, old = this.mem.getChapter(env).chap;
    let v = Math.imul(Math.imul(srS16(hero.navExp) + hero.navLevel, r.month), r.year) + r.day;
    if (env.addTime) v += r.time;
    this.seed = (v << 8) >>> 0;

    this.nextSec = 0;
    this.nextChap = 0;
    this.ret = 1;
    this.blackout = false;
    const prevFallbackArt = this.c.scenarioFallbackArtUrl ?? null;
    const prevFallbackSpeaker = this.c.scenarioFallbackSpeaker ?? null;
    const sceneRef = this.scenarioRef?.scene;
    const isPortBuilding = this.triggerPort < 0xa0 && this.b876 >= 0 && this.b876 <= 11;
    this.c.scenarioFallbackArtUrl = isPortBuilding
      ? getUI(this.c).primitives.getBuildingArtUrl(this.b876, sceneRef)
      : null;
    this.c.scenarioFallbackSpeaker = isPortBuilding
      ? getBuildingLabel(this.b876, sceneRef)
      : null;
    try {
      if (this.handler) {
        await this.execSteps(this.handler.steps);
      }
      this.blackout = false;
      await this.closeAll();
      if (this.isGaiden && this.host.screenOp) await this.host.screenOp(1);
    } finally {
      if (this.isGaiden) this.host.endGaidenStage?.();
      this.c.scenarioFallbackArtUrl = prevFallbackArt;
      this.c.scenarioFallbackSpeaker = prevFallbackSpeaker;
    }
    this.advanceSectionOrChapter(doc);

    if (env.addTime === false && this.chap !== old) this.mem.setChapter(env, 0, 0);
    else this.mem.setChapter(env, this.chap, this.sec);
    return this.ret;
  }

  private async execSteps(steps: readonly StoryStep[]): Promise<ExecSignal> {
    for (const step of steps) {
      const sig = await this.execOne(step);
      if (sig.type !== "none") return sig;
    }
    return SIG_NONE;
  }

  private async execOne(step: StoryStep): Promise<ExecSignal> {
    switch (step.op) {
      case "if": {
        const cond = step.when ? parseWhenExpr(step.when) : step.cond!;
        if (this.evalCond(cond)) return this.execSteps(step.then);
        return step.else ? this.execSteps(step.else) : SIG_NONE;
      }
      case "loop": {
        for (;;) {
          const sig = await this.execSteps(step.body);
          if (sig.type === "continue") continue;
          if (sig.type === "break") return SIG_NONE;
          if (sig.type !== "none") return sig;
        }
      }
      case "break": return SIG_BREAK;
      case "continue": return SIG_CONTINUE;
      case "block": {
        const sig = await this.execSteps(step.body);
        if (sig.type === "exit" && sig.target === step.label) return SIG_NONE;
        return sig;
      }
      case "exit": return { type: "exit", target: step.target };
      case "stop": return SIG_STOP;
      case "nop": return SIG_NONE;
      case "next_section": this.nextSec = 1; return SIG_NONE;
      case "next_chapter": this.nextChap = 1; return SIG_NONE;
      case "return0": this.ret = 0; return SIG_NONE;

      // 融合高层对话步骤
      case "say": {
        if (step.win !== undefined) this.winOpen(step.win);
        const faceMask = this.isGaiden ? 0xffff : 0xff;
        if (this.cur >= 0) {
          if (step.face !== undefined) this.host.drawFace(step.face & faceMask, this.W(this.cur));
          else if (step.faceVar !== undefined) this.host.drawFace(this.getVar(step.faceVar) & faceMask, this.W(this.cur));
        }
        if (this.isUtf8Doc) {
          const expanded = this.expandTextUtf8(step.text);
          if (this.isGaiden && this.blackout && this.count === 0 && step.win === undefined && this.host.showBlackoutText) {
            await this.host.showBlackoutText(expanded);
          } else {
            this.showUtf8Text(expanded);
          }
        } else {
          this.expandText(step.text);
          this.host.showText(this.str);
        }
        if (step.wait) await this.host.waitKey();
        return SIG_NONE;
      }

      // 融合高层字段读取/写入/原地算术
      case "get_field": {
        const addr = this.resolveTargetAddr(step.from);
        const dstOp = parseOperandToken(step.to) as { var: number };
        if (step.size === "u8_lo") {
          this.setVar(dstOp.var, (this.getVar(dstOp.var) & 0xff00) | this.rd8(addr));
        } else {
          const val = step.size === "u8" ? this.rd8(addr) : this.rd16(addr);
          this.setVar(dstOp.var, val);
        }
        return SIG_NONE;
      }
      case "set_field": {
        const addr = this.resolveTargetAddr(step.target);
        const srcOp = parseOperandToken(step.value);
        const sv = this.evalSrc(srcOp);
        if (step.size === "u8") this.wr8(addr, sv.b);
        else this.wr16(addr, sv.w);
        return SIG_NONE;
      }
      case "alu_field": {
        const addr = this.resolveTargetAddr(step.target);
        const srcOp = parseOperandToken(step.value);
        const sv = this.evalSrc(srcOp);
        const di = step.size === "u8" ? this.rd8(addr) : this.rd16(addr);
        const si = "var" in srcOp ? sv.w : sv.b;
        const next = this.applyAlu(step.fn, di, si, step);
        if (step.size === "u8") this.wr8(addr, next);
        else this.wr16(addr, next);
        return SIG_NONE;
      }

      // 简化变量/指针操作
      case "set": {
        const dstOp = parseOperandToken(step.dst);
        if (step.ptrLoad === "u8") {
          const ptrOp = parseOperandToken(step.value) as { ptr: number };
          const val = this.rd8(this.getVar(ptrOp.ptr) & 0xffff);
          this.setVar((dstOp as { var: number }).var, val);
          return SIG_NONE;
        }
        const srcOp = parseOperandToken(step.value);
        const sz: "word" | "byte" | "sys" = "sys" in srcOp ? "sys" : step.size === "u8" ? "byte" : "word";
        this.execMov(sz, dstOp, srcOp);
        return SIG_NONE;
      }
      case "calc": {
        const dstOp = parseOperandToken(step.dst);
        const srcOp = parseOperandToken(step.value);
        const sv = this.evalSrc(srcOp);
        if ("var" in dstOp && this.isGaiden) {
          const di = this.getVar(dstOp.var);
          const si = "var" in srcOp ? sv.w : ("imm" in srcOp ? (srcOp.imm | 0) : sv.b);
          this.setVar(dstOp.var, this.applyAlu(step.fn, di, si, step));
          return SIG_NONE;
        }
        const byteDst = "ptr" in dstOp, a = this.dstAddr(dstOp);
        const di = byteDst ? this.rd8(a) : this.rd16(a);
        const si = "var" in srcOp ? sv.w : sv.b;
        const next = this.applyAlu(step.fn, di, si, step);
        if (byteDst) this.wr8(a, next);
        else this.wr16(a, next);
        return SIG_NONE;
      }

      case "win_open": this.winOpen(step.win); return SIG_NONE;
      case "win_close":
        if (this.count) await this.closeTop();
        this.cur = this.count ? this.stack[this.count - 1] : -1;
        return SIG_NONE;
      case "win_close_all": await this.closeAll(); return SIG_NONE;
      case "win_select":
        if (step.win < 4 && (this.stack[0] === step.win || this.stack[1] === step.win)) {
          this.cur = step.win;
          this.selectWin();
        }
        return SIG_NONE;
      case "face":
        if (this.cur >= 0) this.host.drawFace(step.face & (this.isGaiden ? 0xffff : 0xff), this.W(this.cur));
        return SIG_NONE;
      case "face_var":
        if (this.cur >= 0) this.host.drawFace(this.getVar(step.var) & (this.isGaiden ? 0xffff : 0xff), this.W(this.cur));
        return SIG_NONE;
      case "msg":
        if (this.isUtf8Doc) {
          const expanded = this.expandTextUtf8(step.text);
          if (this.isGaiden && this.blackout && this.count === 0 && this.host.showBlackoutText) {
            await this.host.showBlackoutText(expanded);
          } else {
            this.showUtf8Text(expanded);
          }
        } else {
          this.expandText(step.text);
          this.host.showText(this.str);
        }
        return SIG_NONE;
      case "msg_expand":
        if (this.isUtf8Doc) this.expandTextUtf8(step.text);
        else this.expandText(step.text);
        return SIG_NONE;
      case "wait_key":
        await this.host.waitKey();
        return SIG_NONE;
      case "menu": {
        if (this.isUtf8Doc && this.host.selectMenuUtf8) {
          const expanded = this.expandTextUtf8(step.text);
          const labels = expanded.split("\n").map(s => s.trim()).filter(Boolean);
          const r = await this.host.selectMenuUtf8(labels);
          this.setVar(step.var, r & 0xff);
          return SIG_NONE;
        }
        const b = this.encodeText(step.text), items: Uint8Array[] = [];
        let cur: number[] = [];
        for (let i = 0; i < SC_STRLEN && i < b.length; i++) {
          if (!b[i]) break;
          if (b[i] === 0x0a) { items.push(Uint8Array.from([...cur, 0])); cur = []; continue; }
          cur.push(b[i]);
        }
        items.push(Uint8Array.from([...cur, 0]));
        const r = await this.host.selectMenu(items);
        this.setVar(step.var, r & 0xff);
        return SIG_NONE;
      }
      case "music":
        if (this.isGaiden && this.host.playGaidenMusic) this.host.playGaidenMusic(step.song);
        else this.host.playMusic(step.song);
        return SIG_NONE;
      case "picture": await this.host.showPicture(step.x, step.y, step.pic); return SIG_NONE;
      case "yes_no": this.setFlag(step.flag, await this.host.confirmYesNo()); return SIG_NONE;

      case "addr":
        this.setVar(step.var, this.mem.recordAddr(step.kind, step.index, step.field));
        return SIG_NONE;
      case "addr_var":
        this.setVar(step.var, this.mem.recordAddr(step.kind, this.getVar(step.indexVar) & 0xff, step.field));
        return SIG_NONE;
      case "mov":
        this.execMov(step.size, step.dst, step.src);
        return SIG_NONE;
      case "alu": {
        const sv = this.evalSrc(step.src);
        if ("var" in step.dst && this.isGaiden) {
          const di = this.getVar(step.dst.var);
          const si = "var" in step.src ? sv.w : ("imm" in step.src ? (step.src.imm | 0) : sv.b);
          this.setVar(step.dst.var, this.applyAlu(step.fn, di, si, step));
          return SIG_NONE;
        }
        const byteDst = "ptr" in step.dst, a = this.dstAddr(step.dst);
        const di = byteDst ? this.rd8(a) : this.rd16(a);
        const si = "var" in step.src ? sv.w : sv.b;
        const next = this.applyAlu(step.fn, di, si, step);
        if (byteDst) this.wr8(a, next);
        else this.wr16(a, next);
        return SIG_NONE;
      }
      case "random":
        this.setVar(step.var, this.nextRand(step.range));
        return SIG_NONE;
      case "seed_set": this.seed = (srS16(this.getVar(step.var)) << 8) >>> 0; return SIG_NONE;
      case "seed_get": this.setVar(step.var, (this.seed >>> 8) & 0xffff); return SIG_NONE;

      case "money_set":
        this.money = this.isGaiden ? this.getVar(step.var) : srS16(this.getVar(step.var));
        this.panels();
        return SIG_NONE;
      case "money_add":
        this.money = (this.money + (this.isGaiden ? this.getVar(step.var) : srS16(this.getVar(step.var)))) | 0;
        this.panels();
        return SIG_NONE;
      case "money_sub": {
        const x = this.isGaiden ? Math.max(0, this.getVar(step.var)) : (srS16(this.getVar(step.var)) >>> 0);
        const cur = this.money >>> 0;
        this.money = x >= cur ? 0 : (cur - x) | 0;
        this.panels();
        return SIG_NONE;
      }
      case "money_div10000": this.setVar(step.var, Math.trunc(this.money / 10000)); return SIG_NONE;
      case "cargo_free": {
        let space = 0;
        if (this.isFreightOffer()) {
          // SNR0 1/0 (both campaigns) chooses the offered goods in v18 before EE.
          // Count only places where the following cargo_load can place that kind.
          for (const target of this.cargoTargets(this.getVar(18) & 0xff)) space += target.space;
          // UW2 scales this result by 8/10 in a 16-bit register before capping its offer at 140.
          if (!this.isGaiden) space = Math.min(space, 0xffff >>> 3);
        } else {
          for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.active(i)) space += this.free(i);
        }
        this.setVar(step.var, space);
        return SIG_NONE;
      }
      case "cargo_load": {
        const goods = this.getVar(step.varGoods) & 0xff;
        let remaining = this.getVar(step.varAmount);
        const targets = this.cargoTargets(goods);
        if (remaining < 0 || remaining > targets.reduce((sum, t) => sum + t.space, 0)) {
          // The dialog yields between quote and loading. Never write half a shipment or
          // execute the deadline / next_section for an offer that can no longer fit.
          if (this.isFreightOffer()) {
            this.setFlag(0, false);
            this.setVar(63, 0);
          }
          if (this.cur >= 0) this.clearText();
          this.showUtf8Text("船上已经装不下这批货了。整理货舱后再来吧。");
          await this.host.waitKey();
          return SIG_STOP;
        }
        for (const { ship, row, held, space } of targets) {
          if (!remaining) break;
          const n = Math.min(space, remaining), cs = this.m.crewSlot(ship);
          cs.setCargoGoods(row, goods);
          cs.setCargoAmts(row, held + n);
          remaining -= n;
        }
        return SIG_NONE;
      }
      case "cargo_unload": {
        const m = this.m, g = this.getVar(step.varGoods) & 0xff;
        let want = this.getVar(step.varAmount);
        this.setVar(step.varAmount, 0);
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          if (!this.active(i)) continue;
          const cs = m.crewSlot(i);
          for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
            if (cs.getCargoGoods(k) !== g) continue;
            const have = cs.getCargoAmts(k), take = srUmin(want, have), nextAmt = (have - take) & 0xffff;
            cs.setCargoAmts(k, nextAmt);
            want = (want - take) & 0xffff;
            if (!nextAmt) cs.setCargoGoods(k, GameConst.EMPTY_SLOT);
            this.setVar(step.varAmount, this.getVar(step.varAmount) + nextAmt);
          }
        }
        return SIG_NONE;
      }

      case "ship_new": {
        const m = this.m, stype = m.shipType(step.type), tmpl = m.ship(step.type + 0x28);
        let slot = 0;
        for (; slot < GameConst.FLEET_SHIPS; slot++) {
          const f = this.slotView(slot).flags & ShipSlotFlag.STATE_MASK;
          if (f !== ShipSlotFlag.ACTIVE && f !== ShipSlotFlag.BUILDING) break;
        }
        const sv = this.slotView(slot);
        const cs = slot < GameConst.FLEET_SHIPS ? m.crewSlot(slot) : null;
        if (!cs) this.onWarn("劇本新船: 艦隊已滿");
        let n = 0;
        for (; n < 0x28; n++) if (m.ship(n).type === GameConst.EMPTY_SLOT) break;
        if (n === 0x28) n = 0;
        const ship = m.ship(n), crew = Math.trunc(9 * stype.durability / 10);
        sv.maxDurability = crew; sv.durability = crew; sv.turn = stype.turn; sv.propulsion = stype.propulsion;
        sv.guns = 0; sv.crew = 0; sv.ship = n; sv.flags = ShipSlotFlag.BUILDING;
        if (cs) {
          cs.water = 0; cs.food = 0; cs.material = 0; cs.ammo = 0;
          cs.navRatio = 0x19; cs.lookRatio = 0x32; cs.captain = m.globals.port | 0x80; cs.loadTotal = 0;
          for (let k = 0; k < GameConst.CARGO_SLOTS; k++) { cs.setCargoGoods(k, GameConst.EMPTY_SLOT); cs.setCargoAmts(k, 0); }
        }
        ship.maxGuns = tmpl.maxGuns; ship.type = step.type; ship.flags = tmpl.flags; ship.maxCrew = tmpl.maxCrew;
        ship.maxCargo = stype.capacity - ship.maxGuns - ship.maxCrew;
        setPortBuildDays(m.portEconomy(m.globals.port), 0);
        return SIG_NONE;
      }
      case "ship_name": {
        const m = this.m;
        if (this.isUtf8Doc) this.expandTextUtf8(step.text);
        else this.expandText(step.text);
        const cap = this.captainCandidate();
        let slot = 0;
        for (; slot < GameConst.FLEET_SHIPS; slot++) if ((this.slotView(slot).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.BUILDING) break;
        const sv = this.slotView(slot), cs = slot < GameConst.FLEET_SHIPS ? m.crewSlot(slot) : null, ship = m.ship(sv.ship);
        sv.flags = (sv.flags & ~ShipSlotFlag.BUILDING) | ShipSlotFlag.ACTIVE;
        if (cs) {
          cs.captain = cap;
          m.person(cap).role = cap === m.globals.hero ? 1 : 2;
        }
        setPortBuildDays(m.portEconomy(m.globals.port), GameConst.EMPTY_SLOT);
        if (this.isUtf8Doc) {
          const utfBytes = encodeUtf8FieldBytes(this.lastUtf8Text || step.text || "", 14);
          writeShipName(ship, utfBytes.length ? utfBytes : this.str);
        } else {
          writeShipName(ship, this.str);
        }
        const fl = heroFleet(m);
        if (!this.host.recalcFleetStrength(fl.addr)) this.onWarn("劇本新船命名後的 0fea:83f9 (艦隊重算)");
        return SIG_NONE;
      }
      case "crew_join": {
        const status = requestStoryCrew(this.m, step.person);
        if (status === "pending") {
          if (this.cur < 0) this.winOpen(0);
          else this.clearText();
          this.showUtf8Text("同伴名單已滿。騰出名額後，這位同伴會自動加入。");
          await this.host.waitKey();
        } else if (status === "unavailable") {
          this.onWarn(`劇本同伴 ${step.person} 無法登記入隊`);
        }
        return SIG_NONE;
      }
      case "barmaid_love": {
        const bm = this.m.barmaid(step.girl);
        bm.affection = srUmin(bm.affection + step.amount, 100);
        return SIG_NONE;
      }
      case "d1": {
        const k = this.getVar(step.var) & 0xff;
        if (!this.host.resumeFleet(this.m.fleet(k).addr)) this.onWarn("劇本命令 D1 (艦隊移動 33aaf)");
        return SIG_NONE;
      }
      case "duel":
        await this.host.runDuel(this.scenarioRef ?? this, step.person, step.var !== undefined ? this.getVar(step.var) : undefined);
        return SIG_NONE;
      case "sleep":
        if (this.host.sleep) await this.host.sleep(step.ticks);
        return SIG_NONE;
      case "screen_op":
        if (this.isGaiden) await this.closeAll();
        this.blackout = step.mode === 0;
        if (this.host.screenOp) await this.host.screenOp(step.mode);
        return SIG_NONE;
      case "discard_item":
        if (this.host.discardItem) {
          await this.host.discardItem();
        } else {
          // 无 UI 测试宿主回退: 若背包满则清空最后一格
          let full = true;
          for (let i = 0; i < GameConst.INV_SLOTS; i++) {
            if (this.m.inventory(i) === GameConst.EMPTY_SLOT) { full = false; break; }
          }
          if (full) discardInventorySlot(this.m, GameConst.INV_SLOTS - 1);
        }
        return SIG_NONE;
      case "log_add": {
        const r = step.args.map(b => ((b & 0x80) ? (this.getVar(b & 0x7f) & 0xff) : (b & 0xff)));
        // appendTradeLog 写盘顺序: +2=kind, +4=g, +6=a6, +8=price, +10=amount; 外传剧本参数按 +2/+4/+6/+8/+10 顺序排列
        appendTradeLog(this.m, this.c.rt, r[0] ?? 0, r[1] ?? 0, r[3] ?? 0, r[4] ?? 0, r[2] ?? 0);
        return SIG_NONE;
      }
      case "gd_call":
        await runGaidenCallback(this, step.group, step.id);
        return SIG_NONE;
      case "stage_nop":
        if (this.isGaiden && step.stageArgs) {
          await this.host.playGaidenStageCue?.({
            rawOp: step.rawOp,
            stageArgs: step.stageArgs,
            movement: step.movement,
          });
        }
        return SIG_NONE;
      case "ending":
        this.blackout = false;
        if (this.isGaiden) {
          await this.closeAll();
          await this.host.screenOp?.(1);
        }
        await this.host.triggerEnding(step.code & 0xff);
        return SIG_STOP;
    }
  }
}
