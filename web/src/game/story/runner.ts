// game/story/runner.ts — 逐条执行剧本 JSON 里的指令（格式见 schema.ts）。
import { encodeStoryJournal } from "./journal.ts";
import { storyWorldChangeField } from "./world_changes.ts";
import { assessCommissionBattleTarget, chooseDebtor, receiveCommission } from "../../model/story/business.ts";
import { clearChapterFlags, readStoryValue, writeStoryValue, readStoryFlag, writeStoryFlag } from "../../model/story/progress.ts";
import { STORY_NONE, storyReference, type StoryValue, type StoryReference } from "../../model/story/fields.ts";
import { DiscoveryFlag, GameConst, ShipSlotFlag, Portrait } from "../../model/flags.ts";
import { WorldConst, appendTradeLog, fleetShipSlot, heroFleet, setHeroMoney, collectAvailableCaptains, prepareGrantedShip } from "../../model/world_helpers.ts";
import { calcCargoUsed } from "../../domain/fleet.ts";
import { discardInventorySlot } from "../../domain/inventory.ts";
import { requestStoryCrew } from "../../model/story/crew.ts";
import type { IStoryHost } from "../../ports/protocol.ts";
import { ENV_COMMON, StoryStateAccess, type StoryEnv } from "./adapter.ts";
import { runGaidenAction } from "./gaiden_callbacks.ts";
import { getBuildingLabel } from "../speaker_names.ts";
import type { StoryAluFn, StoryExpression, StoryPredicate, StorySelection, StoryAssignment, StoryDoc, StoryHandler, StoryStep } from "./schema.ts";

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
  readonly mem: StoryStateAccess;
  readonly host: IStoryHost;
  readonly onWarn: (msg: string) => void;

  /** 剧本的随机数种子（与游戏主随机数分开） */
  seed = 1;

  cur = -1;
  readonly stack: [number, number] = [0xff, 0xff];
  count = 0;

  env!: StoryEnv;
  doc: StoryDoc | null = null;
  chap = 0;
  sec = 0;
  handler: StoryHandler | null = null;
  triggerPort = 0xff;
  buildingKind = 0;
  nextSec = 0;
  nextChap = 0;
  ret = 1;
  duelHpFn: (() => number) | null = null;
  storyRef: any = null;
  /** 最近一次展开的文本，rename / ship_name 用它做名字 */
  lastText = "";
  blackout = false;
  private pendingShip: { slot: number; captain: number | null; buildDays: number | null } | null = null;

  constructor(
    ctx: any,
    mem: StoryStateAccess,
    host: IStoryHost,
    onWarn: (msg: string) => void,
    duelHpFn: (() => number) | null = null,
    storyRef: any = null,
  ) {
    this.c = ctx;
    this.mem = mem;
    this.host = host;
    this.onWarn = onWarn;
    this.duelHpFn = duelHpFn;
    this.storyRef = storyRef;
  }

  get m() { return this.c.state.model; }
  get isGaiden(): boolean { return this.doc?.campaign === "gaiden" || this.c.state?.campaign === "gaiden"; }
  get money(): number { return this.m.globals.money; }
  set money(v: number) { setHeroMoney(this.m, v); }

  // Named cross-entrance progress and execution-local dataflow values.
  readonly locals = new Map<string, StoryValue>();
  private get progress(){return this.mem.progress(this.env??ENV_COMMON);}
  readValue(name:string):StoryValue{return name.startsWith("local.")?this.locals.get(name)??0:readStoryValue(this.progress,name);}
  readNumber(name:string):number{return this.scalar(this.readValue(name));}
  writeValue(name:string,value:StoryValue):void{
    if(name.startsWith("local.")){this.locals.set(name,value);return;}
    writeStoryValue(this.progress,name,value);
  }
  readFlag(name:string):boolean{return readStoryFlag(this.progress,name);}
  writeFlag(name:string,on:boolean):void{writeStoryFlag(this.progress,name,on);}
  nextRand(range:number):number{
    if(!range)return 0;
    this.seed=(Math.imul(this.seed,0x5d588b65)+1)>>>0;
    return ((this.seed>>>8)&0x7fff)%range;
  }
  private scalar(value:StoryValue):number{
    if(typeof value!=="number")throw Error("Expected a numeric story expression: "+JSON.stringify(value));
    return value;
  }
  private reference(value:StoryValue):StoryReference{
    if(typeof value==="number")throw Error("Expected a story selection: "+value);
    return value;
  }
  private resolveSelection(s:StorySelection):StoryReference{
    const index=this.scalar(this.readExpression(s.index));
    const member=s.memberIndex===undefined?undefined:this.scalar(this.readExpression(s.memberIndex));
    const property=member===undefined?s.property:s.property.replace("[0]","["+member+"]");
    if(s.collection==="party"&&s.property==="inventory[0]"&&member===20)return storyReference("party",0,"inventory[20]");
    if(s.collection==="party"&&s.property==="crewIds[0]"&&member===30)return storyReference("party",0,"crewIds[30]");
    return this.mem.select(s.collection,index,property);
  }
  readExpression(expr:StoryExpression):StoryValue{
    if(typeof expr==="number")return expr;
    if("variableValue" in expr)return this.readValue(expr.variableValue);
    if("flag" in expr)return this.readFlag(expr.flag)?expr.asMask?65535:1:0;
    if("system" in expr){
      const r=this.c.rt;
      switch(expr.system){
        case "worldCell":{const fl=heroFleet(this.m);return Math.trunc(fl.x/24)+Math.trunc(fl.y/24)*90;}
        case "year":return r.year;
        case "month":return r.month;
        case "day":return r.day;
        case "currentPort":return this.m.globals.port??STORY_NONE;
        case "duelHealth":return this.duelHpFn?this.duelHpFn():0;
        case "hour":return this.isGaiden?Math.trunc(r.time/3):r.time;
      }
    }
    if("property" in expr)return this.mem.readProperty(this.resolveSelection(expr.property));
    if("selection" in expr)return this.resolveSelection(expr.selection);
    if("goodsName" in expr)return this.mem.readGoodsNameReference(this.resolveSelection(expr.goodsName));
    if("entityIndex" in expr){
      const ref=this.reference(this.readExpression(expr.entityIndex.entity));
      if(ref.table!==expr.entityIndex.collection)throw Error("Unexpected entity collection "+JSON.stringify(ref));
      return ref.index;
    }
    if("arrayMember" in expr){
      const ref=this.reference(this.readExpression(expr.arrayMember.entity));
      const {collection,property}=expr.arrayMember;
      if(ref.table!==collection)throw Error("Unexpected array collection "+JSON.stringify(ref));
      // Array selections include the explicit past-the-end search position.
      const [prefix,suffix]=property.split("[0]");
      if(!ref.field.startsWith(prefix+"[")||!ref.field.endsWith(suffix))throw Error("Unexpected array member "+JSON.stringify(ref));
      const member=ref.field.slice(prefix.length+1,ref.field.length-suffix.length);
      if(!/^\d+\]$/.test(member))throw Error("Invalid array member "+JSON.stringify(ref));
      return Number(member.slice(0,-1));
    }
    if("arithmetic" in expr){
      const a=this.numberExpression(expr.left),b=this.numberExpression(expr.right);
      const n=this.applyArithmetic(expr.arithmetic,a,b);
      return n;
    }
    throw Error("Unknown story expression "+JSON.stringify(expr));
  }
  numberExpression(expr:StoryExpression):number{return this.scalar(this.readExpression(expr));}
  nameExpression(expr:StoryExpression):string{
    const v=this.readExpression(expr);
    if(v===0){this.mem.onTodo("Empty story name selection");return "";}
    return this.mem.readString(this.reference(v));
  }
  private testPredicate(p:StoryPredicate):boolean{
    if("invert" in p)return !this.testPredicate(p.invert);
    if("all" in p)return p.all.every(x=>this.testPredicate(x));
    if("any" in p)return p.any.some(x=>this.testPredicate(x));
    // Preserve the source evaluation order for text-producing selections.
    const b=this.readExpression(p.right),a=this.readExpression(p.left);
    if(typeof a!=="number"||typeof b!=="number"){
      if(p.compare!=="eq"&&p.compare!=="ne")throw Error("Ordered comparison of entity selections");
      const equal=typeof a!=="number"&&typeof b!=="number"&&a.table===b.table&&a.index===b.index&&a.field===b.field;
      return p.compare==="eq"?equal:!equal;
    }
    switch(p.compare){case "eq":return a===b;case "ne":return a!==b;case "ge":return a>=b;case "le":return a<=b;case "lt":return a<b;case "gt":return a>b;}
  }
  private applyArithmetic(fn:StoryAluFn,a:number,b:number):number{
    switch(fn){
      case "add":return a+b;
      case "sub":return a-b;
      case "mul":return a * b;
      case "div":if(b)return this.isGaiden?Math.trunc(a/b):Math.trunc(a/b);console.error("Story division by zero");return 65535;
      case "or":return a|b;
      case "and":return a&b;
      case "shr":return this.isGaiden?a>>(b&7):a>>>(b&7);
      case "shl":return a<<(b&7);
    }
  }
  private assign(to:StoryAssignment,expression:StoryExpression):void{
    if("variable" in to){this.writeValue(to.variable,this.readExpression(expression));return;}
    if("flag" in to){this.writeFlag(to.flag,this.readExpression(expression)!==0);return;}
    if("property" in to){
      const ref=this.resolveSelection(to.property),value=this.numberExpression(expression);
      this.mem.writeProperty(ref,value);
      return;
    }
    throw Error("Unknown story assignment "+JSON.stringify(to));
  }

  // ---------------- 文本展开：{{hero.givenName}}、{{name:变量}}、{{value:变量}} ----------------
  expandText(text: string): string {
    const hero=this.m.globals.hero;
    this.lastText=(text??"").replace(/\{\{(hero\.(?:givenName|familyName)|(?:name|value):[A-Za-z][A-Za-z0-9.]*)\}\}/g,(_full,token:string)=>{
      if(token.startsWith("hero."))return this.mem.readString(storyReference("persons",hero,token.slice(5)));
      const [kind,name]=token.split(":");
      return kind==="name"?this.nameExpression({variableValue:name}):String(this.readNumber(name));
    });
    return this.lastText;
  }

  showText(text: string): void { this.host.showText(text); }

  private async showStoryText(text: string, win: number | undefined): Promise<void> {
    const expanded = this.expandText(text);
    if (this.isGaiden && this.blackout && this.count === 0 && win === undefined && this.host.showBlackoutText) await this.host.showBlackoutText(expanded);
    else this.showText(expanded);
  }

  // ---------------- 发言窗口 ----------------
  clearText(): void { this.host.clearWindowText(this.cur); }
  selectWin(): void { this.host.selectWindow(this.cur); }
  openTop(): void {
    const id = this.stack[this.count - 1];
    this.host.openWindow(id);
    if (id !== 3) this.selectWin();
  }
  winOpen(b: number): void {
    if (b >= 4) return;
    if (this.cur >= 0 && this.cur !== 3) this.clearText();
    this.cur = b;
    for (let i = 0; i < this.count; i++) {
      if (this.stack[i] === b) { this.selectWin(); return; }
    }
    if (this.count >= 4) return;
    this.stack[this.count++] = b;
    this.openTop();
  }
  async closeTop(): Promise<void> {
    const id = this.stack[this.count - 1];
    if (id === 0) this.cur = id;
    await this.host.closeWindow(id);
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
        if (kind === null && row < 0) row = k;
      }
      if (row < 0) continue;
      const held = cs.getCargoGoods(row) === goods ? cs.getCargoAmts(row) : 0;
      const space = Math.min(this.free(ship), 0xffff - held);
      if (space > 0) targets.push({ ship, row, held, space });
    }
    return targets;
  }
  panels(): void { this.host.refreshPanels(); }

  // ---------------- 章节与触发匹配 ----------------
  matchTrigger(doc: StoryDoc, env: StoryEnv, port: number, building: number): boolean {
    this.doc = doc;
    this.triggerPort = port;
    this.buildingKind = building;
    if (this.chap === 0xff) return false;
    const ch = doc.chapters[this.chap];
    if (!ch) { this.chap = 0xff; return false; }
    const sec = ch.sections[this.sec];
    if (!sec) {
      this.onWarn(`剧本 ${doc.id} 章 ${this.chap} 节 ${this.sec} 不存在`);
      return false;
    }
    const portMax = this.isGaiden ? WorldConst.TOTAL_PORTS : env.portMax;
    for (const tr of sec.triggers) {
      if (!(tr.port === port || (port < portMax && tr.port === 0xa3))) continue;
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
      this.sec = this.sec + 1;
      if (this.chap !== 0xff) {
        const ch = doc.chapters[this.chap];
        if (!ch) this.chap = 0xff;
        else {
          if (!ch.sections[this.sec]) this.onWarn(`剧本 ${doc.id} 章 ${this.chap} 节 ${this.sec} 不存在`);
        }
      }
    }
    if (this.nextChap) {
      this.chap = this.chap + 1;
      this.sec = 0;
      clearChapterFlags(this.progress);
      if (this.chap !== 0xff) {
        const ch = doc.chapters[this.chap];
        if (!ch) this.chap = 0xff;
        else {
          if (!ch.sections[0]) this.onWarn(`剧本 ${doc.id} 章 ${this.chap} 节 0 不存在`);
        }
      }
    }
  }

  // ---------------- 执行剧情动作树 ----------------
  async runHandler(doc: StoryDoc, env: StoryEnv): Promise<number> {
    this.doc = doc;
    this.locals.clear();
    this.pendingShip = null;
    const hero = this.m.heroPerson(), r = this.c.rt, old = this.mem.getChapter(env).chap;
    let v = (hero.navExp + hero.navLevel) * r.month * r.year + r.day;
    if (env.addTime) v += r.time;
    this.seed = (v << 8) >>> 0;

    this.nextSec = 0;
    this.nextChap = 0;
    this.ret = 1;
    this.blackout = false;
    const prevFallbackArt = this.c.storyFallbackArtUrl ?? null;
    const prevFallbackSpeaker = this.c.storyFallbackSpeaker ?? null;
    const sceneRef = this.storyRef?.scene;
    const isPortBuilding = this.triggerPort < 0xa0 && this.buildingKind >= 0 && this.buildingKind <= 11;
    this.c.storyFallbackArtUrl = isPortBuilding
      ? this.c.ui?.primitives.getBuildingArtUrl(this.buildingKind, sceneRef) ?? null
      : null;
    this.c.storyFallbackSpeaker = isPortBuilding
      ? getBuildingLabel(this.buildingKind, sceneRef)
      : null;
    try {
      if (this.handler) {
        await this.execSteps(this.handler.steps);
      }
      this.blackout = false;
      await this.closeAll();
      if (this.isGaiden && this.host.screenOp) await this.host.screenOp(1);
    } finally {
      this.c.storyFallbackArtUrl = prevFallbackArt;
      this.c.storyFallbackSpeaker = prevFallbackSpeaker;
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
        if (this.testPredicate(step.predicate)) return this.execSteps(step.then);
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
      case "next_section": this.nextSec = 1; return SIG_NONE;
      case "next_chapter": this.nextChap = 1; return SIG_NONE;
      case "return0": this.ret = 0; return SIG_NONE;

      // 融合高层对话步骤
      case "say": {
        if (step.win !== undefined) this.winOpen(step.win);
        const faceMask = this.isGaiden ? 0xffff : 0xff;
        if (this.cur >= 0) {
          if (step.face !== undefined) this.host.drawFace(step.face & faceMask, this.cur);
          else if (step.portrait !== undefined) this.host.drawFace(this.numberExpression(step.portrait) & faceMask, this.cur);
        }
        await this.showStoryText(step.text, step.win);
        if (step.wait) await this.host.waitKey();
        return SIG_NONE;
      }

      case "assess_commission_battle_target":
        assessCommissionBattleTarget(this.m);
        return SIG_NONE;
      case "choose_debtor":
        this.writeValue(step.result, chooseDebtor(this.m, this.numberExpression(step.difficulty), n => this.nextRand(n)));
        return SIG_NONE;
      case "pay_commission":
        if (!receiveCommission(this.m, this.numberExpression(step.amount))) {
          this.winOpen(0);
          this.showText("这笔款项将超过现金上限。请先存款或花掉一部分现金，再来领取。");
          await this.host.waitKey();
          this.ret = 0;
          return SIG_STOP;
        }
        this.panels();
        return SIG_NONE;
      case "choose_regional_trade_good": {
        // 南美地区的第六项为空。只在原有的六个候选栏中抽取有效商品。
        const region = this.m.regionPrice(Math.max(0, Math.min(12, this.numberExpression(step.region))));
        const slots: number[] = [];
        for (let i = 0; i < 6; i++) if (region.getBuyGoods(i) !== null) slots.push(i);
        const slot = slots.length ? slots[this.nextRand(slots.length)] : GameConst.EMPTY_SLOT;
        this.writeValue(step.selectionResult, slot);
        this.writeValue(step.goodsResult, slot === GameConst.EMPTY_SLOT ? GameConst.EMPTY_SLOT : region.getBuyGoods(slot));
        return SIG_NONE;
      }
      case "configure_fleet_ship": {
        const slot=this.numberExpression(step.slot);
        const fleet=this.m.st.records.fleets[step.fleet];
        const hull=this.m.st.records.shipTypes[step.shipType];
        const ship=this.m.st.records.ships[step.ship];
        const target=fleet?.ships[slot];
        if(!target||!hull||!ship)throw Error("Invalid fleet ship configuration "+JSON.stringify(step));
        Object.assign(target,{crew:step.crew,durability:hull.durability,maxDurability:hull.durability,
          turn:hull.turn,propulsion:hull.propulsion,guns:ship.maxGuns,ship:step.ship,flags:step.flags});
        return SIG_NONE;
      }
      case "assign":this.assign(step.to,step.expression);return SIG_NONE;
      case "observe_story_world": {
        // These three source observations can retain a prior numeric context.
        const entity=this.numberExpression(step.entity);
        const observed=step.observation==="tradeRegion"?this.m.portEconomy(entity).priceRegion:
          step.observation==="opponentFleet"?this.m.person(entity).fleet:this.m.barmaid(entity).affection;
        this.writeValue(step.contextResult,observed);
        return SIG_NONE;
      }
      case "assign_ship_record_for_type":
        this.writeValue(step.result,40+this.numberExpression(step.shipType));
        return SIG_NONE;
      case "apply_world_change": {
        const spec=storyWorldChangeField(step.change);
        const field=this.mem.select(spec.collection,step.change.entity,spec.property);
        const current=this.mem.readProperty(field);
        const updated=spec.mask!==undefined?current|spec.mask:current+spec.delta!;
        // Preserve the cross-entrance calculation result independently of the world change.
        if(step.contextResult!==undefined&&step.contextBefore!==undefined){
          const context=(this.numberExpression(step.contextBefore)&0xff00)|current;
          this.writeValue(step.contextResult,spec.mask!==undefined?context|spec.mask:context+spec.delta!);
        }
        this.mem.writeProperty(field,updated);
        return SIG_NONE;
      }
      case "set_person_portrait_id": {
        const person=this.m.person(this.numberExpression(step.person));
        person.portrait=(person.portrait&~Portrait.ID_MASK)|this.numberExpression(step.portraitId);
        return SIG_NONE;
      }
      case "rename":this.mem.writeString(this.reference(this.readExpression(step.selection)),this.lastText);return SIG_NONE;

      case "win_open": this.winOpen(step.win); return SIG_NONE;
      case "win_close":
        if (this.count) await this.closeTop();
        this.cur = this.count ? this.stack[this.count - 1] : -1;
        return SIG_NONE;
      case "win_close_all": await this.closeAll(); return SIG_NONE;
      case "win_select":
        if (step.win < 4) {
          for (let i = 0; i < this.count; i++) {
            if (this.stack[i] === step.win) {
              this.cur = step.win;
              this.selectWin();
              break;
            }
          }
        }
        return SIG_NONE;
      case "face":
        if (this.cur >= 0) this.host.drawFace(step.face & (this.isGaiden ? 0xffff : 0xff), this.cur);
        return SIG_NONE;
      case "portrait":
        if (this.cur >= 0) this.host.drawFace(this.numberExpression(step.expression) & (this.isGaiden ? 0xffff : 0xff), this.cur);
        return SIG_NONE;
      case "msg":
        await this.showStoryText(step.text, undefined);
        return SIG_NONE;
      case "msg_expand":
        this.expandText(step.text);
        return SIG_NONE;
      case "wait_key":
        await this.host.waitKey();
        return SIG_NONE;
      case "menu":
        this.writeValue(step.result, await this.host.selectMenu([...step.options]));
        return SIG_NONE;
      case "music":
        if (this.isGaiden && this.host.playGaidenMusic) this.host.playGaidenMusic(step.song);
        else this.host.playMusic(step.song);
        return SIG_NONE;
      case "picture": await this.host.showPicture(step.pic); return SIG_NONE;
      case "yes_no": this.writeFlag(step.result, await this.host.confirmYesNo()); return SIG_NONE;

      case "random":
        this.writeValue(step.result, this.nextRand(step.range));
        return SIG_NONE;
      case "seed_set": this.seed = (this.numberExpression(step.expression) << 8) >>> 0; return SIG_NONE;
      case "seed_get": this.writeValue(step.result, (this.seed >>> 8) & 0xffff); return SIG_NONE;

      case "money_set":
        this.money = this.isGaiden ? this.numberExpression(step.amount) : this.numberExpression(step.amount);
        this.panels();
        return SIG_NONE;
      case "money_add":
        this.money = this.money + this.numberExpression(step.amount);
        this.panels();
        return SIG_NONE;
      case "money_sub": {
        const x = Math.max(0, this.numberExpression(step.amount));
        this.money = x >= this.money ? 0 : this.money - x;
        this.panels();
        return SIG_NONE;
      }
      case "money_div10000": this.writeValue(step.result, Math.trunc(this.money / 10000)); return SIG_NONE;
      case "cargo_free": {
        let space = 0;
        if (this.isFreightOffer()) {
          // story0 1/0 (both campaigns) chooses the offered goods in v18 before EE.
          // Count only places where the following cargo_load can place that kind.
          for (const target of this.cargoTargets(this.readNumber("contractSubject"))) space += target.space;
          // UW2 scales this result by 8/10 in a 16-bit register before capping its offer at 140.
          if (!this.isGaiden) space = Math.min(space, 0xffff >>> 3);
        } else {
          for (let i = 0; i < GameConst.FLEET_SHIPS; i++) if (this.active(i)) space += this.free(i);
        }
        this.writeValue(step.result, space);
        return SIG_NONE;
      }
      case "cargo_load": {
        const goods = this.numberExpression(step.goods);
        let remaining = this.numberExpression(step.amount);
        const targets = this.cargoTargets(goods);
        if (remaining < 0 || remaining > targets.reduce((sum, t) => sum + t.space, 0)) {
          // The dialog yields between quote and loading. Never write half a shipment or
          // execute the deadline / next_section for an offer that can no longer fit.
          if (this.isFreightOffer()) {
            this.writeFlag("chapter.cargoDelivered", false);
            this.writeValue("eventHandled", 0);
          }
          if (this.cur >= 0) this.clearText();
          this.showText("船上已经装不下这批货了。整理货舱后再来吧。");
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
        const m = this.m, g = this.numberExpression(step.goods);
        let want = this.readNumber(step.amount);
        this.writeValue(step.amount, 0);
        for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
          if (!this.active(i)) continue;
          const cs = m.crewSlot(i);
          for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
            if (cs.getCargoGoods(k) !== g) continue;
            const have = cs.getCargoAmts(k), take = Math.min(want, have), nextAmt = have - take;
            cs.setCargoAmts(k, nextAmt);
            want = want - take;
            if (!nextAmt) cs.setCargoGoods(k, null);
            this.writeValue(step.amount, this.readNumber(step.amount) + nextAmt);
          }
        }
        return SIG_NONE;
      }

      case "find_item_discovery": {
        // 发现物顺序随开局而变。找不到时返回空编号，不能继续读表外记录。
        const first = this.numberExpression(step.item), last = step.lastItem ?? first;
        let result: number = GameConst.EMPTY_SLOT;
        for (let i = 0; i < WorldConst.TOTAL_DISCOVERIES; i++) {
          const d = this.m.discovery(i);
          if (step.foundOnly && (d.flags & DiscoveryFlag.STATE_MASK) !== DiscoveryFlag.FOUND) continue;
          if (d.item >= first && d.item <= last) { result = i; break; }
        }
        this.writeValue(step.result, result);
        return SIG_NONE;
      }
      case "ship_new": {
        const m = this.m, port = m.globals.port ?? this.triggerPort;
        if (port >= WorldConst.NORMAL_PORTS) return SIG_STOP;
        const granted = prepareGrantedShip(m, step.type, port, step.replaceSlot);
        if (!granted) {
          this.onWarn("剧本新船没有可用船位或船只记录");
          this.ret = 0;
          return SIG_STOP;
        }
        // 同一事件内直接命名的赠船无需占用造船厂，分阶段领船则保留本港在建标记。
        const eco = m.portEconomy(port).data;
        this.pendingShip = { slot: granted.slot, captain: granted.captain, buildDays: eco.buildDays };
        if (eco.buildDays === null) eco.buildDays = 0;
        return SIG_NONE;
      }
      case "ship_name": {
        const m = this.m, name = this.expandText(step.text);
        const pending = this.pendingShip;
        this.pendingShip = null;
        let slot = pending?.slot ?? 0;
        const port = m.globals.port ?? this.triggerPort;
        if (port >= WorldConst.NORMAL_PORTS) return SIG_STOP;
        const tag = port | GameConst.DOCKED_CAPTAIN;
        for (; slot < GameConst.FLEET_SHIPS; slot++) {
          if ((this.slotView(slot).flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.BUILDING
              && m.crewSlot(slot).captain === tag) break;
        }
        if (slot >= GameConst.FLEET_SHIPS) {
          this.onWarn("本港没有可领取的剧本新船");
          this.ret = 0;
          return SIG_STOP;
        }
        const sv = this.slotView(slot);
        m.ship(sv.ship).name = name;
        // 暂无可用船长时保留已命名的船，不能把主角同时分配给两艘船。
        const cap = pending?.captain ?? collectAvailableCaptains(m)[0];
        if (cap === undefined) return SIG_NONE;
        sv.flags = (sv.flags & ~ShipSlotFlag.BUILDING) | ShipSlotFlag.ACTIVE;
        m.crewSlot(slot).captain = cap;
        m.person(cap).role = cap === m.globals.hero ? 1 : 2;
        m.portEconomy(port).data.buildDays = pending?.buildDays ?? null;
        const fl = heroFleet(m);
        if (!this.host.recalcFleetStrength(fl.ref)) this.onWarn("剧本新船命名后的 0fea:83f9 (舰队重算)");
        return SIG_NONE;
      }
      case "crew_join": {
        const status = requestStoryCrew(this.m, step.person);
        if (status === "pending") {
          if (this.cur < 0) this.winOpen(0);
          else this.clearText();
          this.showText("同伴名单已满。腾出名额后，这位同伴会自动加入。");
          await this.host.waitKey();
        } else if (status === "unavailable") {
          this.onWarn(`剧本同伴 ${step.person} 无法登记入队`);
        }
        return SIG_NONE;
      }
      case "barmaid_love": {
        const bm = this.m.barmaid(step.girl);
        bm.affection = Math.min(bm.affection + step.amount, 100);
        return SIG_NONE;
      }
      case "resume_fleet": {
        const k = this.numberExpression(step.fleet);
        if (!this.host.resumeFleet(k < 70 ? k + 1 : 0)) this.onWarn("剧本命令 D1 (舰队移动 33aaf)");
        return SIG_NONE;
      }
      case "duel":
        await this.host.runDuel(this.storyRef ?? this, step.person, step.health !== undefined ? this.numberExpression(step.health) : undefined);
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
            if (this.m.inventory(i) === null) { full = false; break; }
          }
          if (full) discardInventorySlot(this.m, GameConst.INV_SLOTS - 1);
        }
        return SIG_NONE;
      case "record_journal": {
        appendTradeLog(this.m,this.c.rt,...encodeStoryJournal(step.entry,e=>this.numberExpression(e)));
        return SIG_NONE;
      }
      case "read_regional_sell_price":case "guild_job_prompt":
      case "settle_pirate_tribute":case "voyage_to_algiers":case "sea_fortress_battle":
      case "refresh_port_building":case "check_harbor_on_exit":
        await runGaidenAction(this,step);
        return SIG_NONE;
      case "ending":
        this.blackout = false;
        if (this.isGaiden) {
          await this.closeAll();
          await this.host.screenOp?.(1);
        }
        await this.host.triggerEnding(step.code);
        return SIG_STOP;
    }
  }
}
