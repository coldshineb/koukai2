// house.js — 住宅状态与学费桥接 (现代工作台逻辑见 ui/buildings/house.ts)
import { getUI } from "../ui/dos/legacy_presenter.ts";

const hsUmin = (a, b) => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

export class House {
  constructor(b) { this.b = b; this.D = b.p.P.data.bld2; this.stats = this.D.stats.map(s => Uint8Array.from([...(s.match(/../g) || []).map(h => parseInt(h, 16)), 0])); }
  get c() { return this.b.c; }
  get ui() { return getUI(this.c); }
  get st() { return this.b.st; }
  get m() { return this.b.st.model; }
  get money() { return this.b.money; } set money(v) { this.b.money = v; }

  async run() {
    const m = this.m, b = this.b;
    if (m.isGaiden && (b.port === 4 || b.port === 8)) {
      this.noble = m.noble(b.port === 4 ? 17 : 16);
      return this.ui.workbenches.runGaidenSpecialHouse(this, b.port === 4 ? "pirate_hq" : "miranda_home", async () => {});
    }
    const maxNobles = m.isGaiden ? 22 : 20;
    for (let i = 0; i < maxNobles; i++) {
      const noble = m.noble(i);
      if (noble.port !== b.port) continue;
      this.noble = noble;
      const t = noble.kind;
      if (t > 3) {
        if (m.isGaiden) {
          return this.ui.workbenches.runGaidenSpecialHouse(this, b.port === 35 ? "wolf_lab" : "generic", async () => {});
        }
        return;
      }
      return this.ui.workbenches.runHouse(this, async () => {});
    }
    b.crewSpeaks(); this.c.message(0x3a5); await b.wait(); await b.closeTalk();
  }
  // 学费 = min((5000 / (主角 +22 / 5 + 1) + 200) × 100 (16 比特), 60000)
  fee() { return hsUmin(Math.imul(Math.trunc(5000 / (Math.trunc(this.m.heroPerson().getStats(6) / 5) + 1)) + 200, 100), 60000); }
}
