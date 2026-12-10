// house.ts — 住宅状态与学费桥接 (现代工作台逻辑见 ui/buildings/house.ts)
import { assetCstr } from "../platform/asset_text.ts";
import { nameItems } from "../data/name_items.ts";
import type { GameContext } from "../ports/context.ts";
import type { GameState } from "../model/state.ts";
import type { NobleView, WorldModel } from "../model/schema_views.ts";
import { getUI } from "../ports/protocol.ts";
import type { IGameUI } from "../ports/protocol.ts";
import type { Buildings } from "./buildings.ts";

const hsUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

export interface HouseSkillStats {
  navigation: readonly number[];
  gunnery: readonly number[];
}

export class House {
  b: Buildings;
  skillStats: HouseSkillStats;
  stats: Uint8Array[];
  noble?: NobleView;

  constructor(b: Buildings) {
    this.b = b;
    this.skillStats = (b.p.P.data.bld2 as { house: { skillStats: HouseSkillStats } }).house.skillStats;
    // The eighth pointer overlaps the next DS table and spells "d" in MAIN.EXE.
    this.stats = [...nameItems(b.c, "stats"), "d"].map(s => assetCstr(b.c, s));
  }

  get c(): GameContext { return this.b.c; }
  get ui(): IGameUI { return getUI(this.c); }
  get st(): GameState { return this.b.st; }
  get m(): WorldModel { return this.b.st.model; }
  get money(): number { return this.b.money; }
  set money(v: number) { this.b.money = v; }

  async run(): Promise<unknown> {
    const m = this.m;
    const b = this.b;
    if (m.isGaiden && (b.port === 4 || b.port === 8)) {
      this.noble = m.noble(b.port === 4 ? 17 : 16);
      return this.ui.workbenches.runGaidenSpecialHouse?.(this, b.port === 4 ? "pirate_hq" : "miranda_home");
    }
    const maxNobles = m.isGaiden ? 22 : 20;
    for (let i = 0; i < maxNobles; i++) {
      const noble = m.noble(i);
      if (noble.port !== b.port) continue;
      this.noble = noble;
      const t = noble.kind;
      if (t > 3) {
        if (m.isGaiden) {
          return this.ui.workbenches.runGaidenSpecialHouse?.(this, b.port === 35 ? "wolf_lab" : "generic");
        }
        return;
      }
      return this.ui.workbenches.runHouse?.(this);
    }
    b.crewSpeaks();
    this.c.message!(0x3a5);
    await b.wait();
    await b.closeTalk();
  }

  // 学费 = min((5000 / (主角 +22 / 5 + 1) + 200) × 100 (16 比特), 60000)
  fee(): number {
    return hsUmin(Math.imul(Math.trunc(5000 / (Math.trunc(this.m.heroPerson().getStats(6) / 5) + 1)) + 200, 100), 60000);
  }
}
