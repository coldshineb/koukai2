// scenario.js — 剧情触发与执行引擎 (基于语义化 story0..6.json + StoryRunner；支持由原版 VM 指令集无损提升)
import { loadJSON } from "../core/assets.js";
import { duelFromScenario } from "../scenes/duel.js";
import { mainEnding } from "./endgame.js";
import { GameConst, OptionFlag } from "../model/flags.ts";
import { LegacyScenarioHost } from "../ui/dos/legacy_presenter.ts";
import { ENV_COMMON, ENV_HERO, ScenarioMemoryAdapter } from "./scenario_adapter.ts";
import { StoryRunner } from "./story_runner.ts";
import { liftScenarioToStory } from "./story_lifter.ts";

export { ENV_COMMON, ENV_HERO };

const scWarned = new Set();
const scTodo = n => { if (!scWarned.has(n)) { scWarned.add(n); console.warn("尚未移植: " + n); } };

export class Scenario {
  constructor(ctx) {
    this.c = ctx;
    this.mem = ctx.scenarioMemory ?? new ScenarioMemoryAdapter(ctx, scTodo);
    this.host = ctx.scenarioHost ?? new LegacyScenarioHost(ctx, () => this.scene, {
      runDuel: (sc, person, duelVar) => duelFromScenario(sc, person, duelVar),
      triggerEnding: (scene, code) => mainEnding(scene, code),
    });
    this.runner = new StoryRunner(ctx, this.mem, this.host, scTodo, () => this.duelHp(), this);
    this.files = {};
    this._vmPromise = null;
    this._filePromises = {};
    this.vm = null;
    this.F = null;
    this.env = ENV_COMMON;
    this.fileNo = 0;
  }

  get st() { return this.c.state; }
  get m() { return this.c.state.model; }
  get extra() { return this.mem.extra; }
  get str() { return this.mem.str; }
  get b876() { return this.runner.b876; }
  get chap() { return this.runner.chap; }
  set chap(v) { this.runner.chap = v; }
  get sec() { return this.runner.sec; }
  set sec(v) { this.runner.sec = v; }
  get seed() { return this.runner.seed; }
  set seed(v) { this.runner.seed = v; }

  async closeAll() { await this.runner.closeAll(); }
  panels() { this.runner.panels(); }

  duelHp() {
    if (this.c.battleDS) return this.c.battleDS[0x9c2a];
    const h = (this.scene?.P ?? {}).battle?.ds?.["9bfe"];
    return h ? parseInt(h.substr((0x9c2a - 0x9bfe) * 2, 2), 16) : 0;
  }

  async init() {
    if (this.vm) return this;
    if (!this._vmPromise) {
      const D = this.c.scenarioData;
      this._vmPromise = (D?.vm ? Promise.resolve(D.vm) : loadJSON(this.c.ASSETS + "/scenario/vm.json"))
        .then(vm => {
          this.vm = vm;
          this.runner.setVmConfig(vm);
          return this;
        })
        .catch(err => {
          this._vmPromise = null;
          throw err;
        });
    }
    return this._vmPromise;
  }

  async file(n) {
    const camp = this.st?.campaign === "gaiden" ? "gaiden" : "uw2";
    const key = `${camp}:${n}`;
    if (this.files[key]) return this.files[key];
    if (this._filePromises[key]) return this._filePromises[key];
    // 仅保留公用剧本 (0) 与当前激活主角剧本，避免把 7 份大体积剧情 AST 全量滞留在 V8 堆内
    const g = this.m?.globals;
    const keepCommon = `${camp}:0`;
    const keepHero = g ? `${camp}:${(g.hero & 0xff) + 1}` : null;
    for (const oldKey of Object.keys(this.files)) {
      if (oldKey !== keepCommon && oldKey !== keepHero && oldKey !== key) delete this.files[oldKey];
    }
    const D = this.c.scenarioData;
    let story = camp === "uw2" ? D?.story?.[n] : D?.gaidenStory?.[n];
    if (!story) {
      if (camp === "uw2" && D?.snr?.[n] && D?.mes?.[n]) {
        story = liftScenarioToStory(n, D.snr[n], D.mes[n]);
      } else {
        const sub = camp === "gaiden" ? "gaiden/scenario" : "scenario";
        const p = loadJSON(`${this.c.ASSETS}/${sub}/story${n}.json`, { cache: false })
          .then(doc => {
            this.files[key] = doc;
            return doc;
          })
          .finally(() => {
            delete this._filePromises[key];
          });
        this._filePromises[key] = p;
        return p;
      }
    }
    return (this.files[key] = story);
  }

  preload() {
    if (this.c.noEvents) return Promise.resolve();
    const tasks = [this.init(), this.file(0)];
    const g = this.m?.globals;
    if (g && g.heroChap !== GameConst.EMPTY_SLOT && (g.options & OptionFlag.SCENARIO)) {
      tasks.push(this.file((g.hero & 0xff) + 1));
    }
    return Promise.all(tasks).then(() => undefined, () => undefined);
  }

  // 2e09:5481 (共用) / 55c2 (主角): 返回 1 = 有事件 (命中触发器并已选定 handler)
  async check(env, port, building) {
    await this.init();
    this.mem.clearEvent(env);
    this.runner.triggerPort = port;
    this.runner.b876 = building;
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
  async run(env) {
    this.env = env;
    this.runner.env = env;
    return this.runner.runHandler(this.F, env);
  }
}
