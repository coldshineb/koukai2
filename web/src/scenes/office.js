// office.js — 事务所状态与事件桥接 (现代工作台逻辑见 ui/buildings/office.ts)
import { Scenario, ENV_COMMON } from "../game/scenario.ts";
import { getUI } from "../ui/dos/legacy_presenter.ts";

const ofHex = s => { const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1); o.set(b); return o; };

export class Office {
  constructor(b) {
    this.b = b; const D = b.p.P.data.bld2;
    this.jobs = D.jobs.map(ofHex); this.nations = D.nations.map(ofHex);
  }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.st.model; }
  portName(q) { return this.m.port(q & 0xff).nameBytes; }

  async run() {
    return this.ui.workbenches.runOffice(this, async () => {});
  }
  // 剧本 2e09:5481 / 53f0 (共用 SNR0)
  async event(building) {
    if (this.c.noEvents) return 0;
    const sc = (this.c.events ??= new Scenario(this.c)); sc.scene = this.b.p;
    if (!(await sc.check(ENV_COMMON, this.b.port, building))) return 0;
    await sc.run(ENV_COMMON);
    return 1;
  }
}
