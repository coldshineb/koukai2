// game/story/session.ts — 剧情触发：按港口和建筑找到当前章节的 handler，交给 StoryRunner 执行
import { loadJSON } from "../../platform/assets.ts";
import type { GameContext } from "../../ports/context.ts";
import { GameConst, OptionFlag } from "../../model/flags.ts";
import type { WorldModel } from "../../model/schema_views.ts";
import type { IStoryHost } from "../../ports/protocol.ts";
import { ENV_COMMON, ENV_HERO, StoryStateAccess, type StoryEnv } from "./adapter.ts";
import { StoryRunner } from "./runner.ts";
import type { StoryDoc } from "./schema.ts";
import { parseStoryDoc } from "./resource.ts";
import type { GameState } from "../../model/state.ts";

export { ENV_COMMON, ENV_HERO };

export interface StorySceneRef {
  P?: Partial<import("../../ports/context.ts").PortAssets>;
}

const scWarned = new Set<string>();
const scTodo = (n: string): void => {
  if (!scWarned.has(n)) {
    scWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

export class StorySession {
  c: GameContext;
  mem: StoryStateAccess;
  host: IStoryHost;
  runner: StoryRunner;
  files: Record<string, StoryDoc>;
  _filePromises: Record<string, Promise<StoryDoc> | undefined>;
  F: StoryDoc | null;
  env: StoryEnv;
  fileNo: number;
  scene?: StorySceneRef;

  constructor(ctx: GameContext) {
    this.c = ctx;
    this.mem = (ctx.storyMemory as StoryStateAccess | undefined) ?? new StoryStateAccess(ctx, scTodo);
    if (!ctx.storyHost) throw new Error("StorySession: ctx.storyHost 未设置");
    this.host = ctx.storyHost as IStoryHost;
    this.runner = new StoryRunner(ctx, this.mem, this.host, scTodo, () => this.duelHp(), this);
    this.files = {};
    this._filePromises = {};
    this.F = null;
    this.env = ENV_COMMON;
    this.fileNo = 0;
  }

  get st(): GameState { return this.c.state as GameState; }
  get m(): WorldModel { return this.st.model; }
  get buildingKind(): number { return this.runner.buildingKind; }
  get chap(): number { return this.runner.chap; }
  set chap(v: number) { this.runner.chap = v; }
  get sec(): number { return this.runner.sec; }
  set sec(v: number) { this.runner.sec = v; }
  get seed(): number { return this.runner.seed; }
  set seed(v: number) { this.runner.seed = v; }

  async closeAll(): Promise<void> { await this.runner.closeAll(); }
  panels(): void { this.runner.panels(); }

  duelHp(): number {
    if (this.c.duelHealthBalance !== undefined) return this.c.duelHealthBalance;
    return 0;
  }

  async init(): Promise<this> {
    return this;
  }

  async file(n: number): Promise<StoryDoc> {
    const camp = this.st?.campaign === "gaiden" ? "gaiden" : "uw2";
    const key = `${camp}:${n}`;
    if (this.files[key]) return this.files[key];
    const existing = this._filePromises[key];
    if (existing) return existing;
    // 仅保留公用剧本 (0) 与当前激活主角剧本，避免把 7 份大体积剧情 AST 全量滞留在 V8 堆内
    const g = this.m?.globals;
    const keepCommon = `${camp}:0`;
    const keepHero = g ? `${camp}:${(g.hero & 0xff) + 1}` : null;
    for (const oldKey of Object.keys(this.files)) {
      if (oldKey !== keepCommon && oldKey !== keepHero && oldKey !== key) delete this.files[oldKey];
    }
    const D = this.c.storyData;
    const story = (camp === "uw2" ? D?.story?.[n] : D?.gaidenStory?.[n]) as StoryDoc | undefined;
    if (!story) {
      const sub = camp === "gaiden" ? "gaiden/scenario" : "scenario";
      const p = loadJSON<unknown>(`${this.c.ASSETS}/${sub}/story${n}.json`, { cache: false })
        .then(raw => {
          const doc = parseStoryDoc(raw);
          this.files[key] = doc;
          return doc;
        })
        .finally(() => {
          delete this._filePromises[key];
        });
      this._filePromises[key] = p;
      return p;
    }
    return (this.files[key] = story);
  }

  preload(): Promise<void> {
    if (this.c.noEvents) return Promise.resolve();
    const tasks: Array<Promise<unknown>> = [this.init(), this.file(0)];
    const g = this.m?.globals;
    if (g && g.heroChap !== GameConst.EMPTY_SLOT && (g.options & OptionFlag.SCENARIO)) {
      tasks.push(this.file((g.hero & 0xff) + 1));
    }
    return Promise.all(tasks).then(() => undefined, () => undefined);
  }

  // 2e09:5481 (共用) / 55c2 (主角): 返回 1 = 有事件 (命中触发器并已选定 handler)
  async check(env: StoryEnv, port: number, building: number): Promise<0 | 1> {
    await this.init();
    this.mem.clearEvent(env);
    this.runner.triggerPort = port;
    this.runner.buildingKind = building;
    if (env === ENV_HERO && (this.m.globals.heroChap === GameConst.EMPTY_SLOT || !(this.m.globals.options & OptionFlag.SCENARIO))) return 0;
    this.env = env;
    this.runner.env = env;
    this.fileNo = env === ENV_COMMON ? 0 : this.m.globals.hero + 1;
    this.F = await this.file(this.fileNo);
    const { chap, sec } = this.mem.getChapter(env);
    this.runner.chap = chap;
    this.runner.sec = sec;
    return this.runner.matchTrigger(this.F, env, port, building) ? 1 : 0;
  }

  // 2e09:53f0 / 5546
  async run(env: StoryEnv): Promise<unknown> {
    this.env = env;
    this.runner.env = env;
    return this.runner.runHandler(this.F!, env);
  }
}
