// scenes/office.ts — 事务所状态与事件桥接 (现代工作台逻辑见 ui/buildings/office.ts)
import { nameItems } from "../data/name_items.ts";
import type { GameContext } from "../ports/context.ts";
import { StorySession, ENV_COMMON } from "../game/story/session.ts";
import type { GameState } from "../model/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { Buildings } from "./buildings.ts";

export const OFFICE_JOB_NAMES = ["商品输送", "商品购入", "信件传送", "海盗征剿", "债款催还"] as const;

export class Office {
  b: Buildings;
  readonly jobs = OFFICE_JOB_NAMES;
  nations: string[];

  constructor(b: Buildings) {
    this.b = b;
    this.nations = nameItems(b.c, "countries").map(s => s);
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  portName(q: number): string { return this.m.port(q & 0xff).name; }

  async run(): Promise<unknown> {
    return this.ui.workbenches.runOffice?.(this);
  }

  // 剧本 2e09:5481 / 53f0 (共用 story0)
  async event(building: number): Promise<0 | 1> {
    if (this.c.noEvents) return 0;
    const sc = (this.c.events ??= new StorySession(this.c));
    sc.scene = this.b.p;
    if (!(await sc.check(ENV_COMMON, this.b.port, building))) return 0;
    await sc.run(ENV_COMMON);
    return 1;
  }
}
