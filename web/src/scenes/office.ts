// office.ts — 事务所状态与事件桥接 (现代工作台逻辑见 ui/buildings/office.ts)
import type { GameContext } from "../core/context.ts";
import { Scenario, ENV_COMMON } from "../game/scenario.ts";
import type { GameState } from "../game/state.ts";
import type { WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";
import type { IGameUI } from "../ui/dos/protocol.ts";
import type { Buildings } from "./buildings.ts";

const ofHex = (s: string): Uint8Array => {
  const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16)));
  const o = new Uint8Array(b.length + 1);
  o.set(b);
  return o;
};

export class Office {
  b: Buildings;
  jobs: Uint8Array[];
  nations: Uint8Array[];

  constructor(b: Buildings) {
    this.b = b;
    const D = b.p.P.data.bld2 as { jobs: string[]; nations: string[] };
    this.jobs = D.jobs.map(ofHex);
    this.nations = D.nations.map(ofHex);
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  portName(q: number): Uint8Array { return this.m.port(q & 0xff).nameBytes; }

  async run(): Promise<unknown> {
    return this.ui.workbenches.runOffice(this, async () => {});
  }

  // 剧本 2e09:5481 / 53f0 (共用 SNR0)
  async event(building: number): Promise<0 | 1> {
    if (this.c.noEvents) return 0;
    const sc = (this.c.events ??= new Scenario(this.c));
    sc.scene = this.b.p;
    if (!(await sc.check(ENV_COMMON, this.b.port, building))) return 0;
    await sc.run(ENV_COMMON);
    return 1;
  }
}
