// newgame.js — 开始新航海 (MAIN.EXE 0FEA 段)
//   16f96 标题菜单「开始新航海」处理
//   16564 主角选择 (6 位主角头像, 调色盘循环, 框选高亮)   1637a 主角数据窗口   1630f 确认框
//   164b7 改名 (2e09:2a38 键盘)   164e0 / 16506 姓名备份/还原
//   16949 新游戏初始化: 162e4, 16854 (发现物/宝物), 168ea (地图窗口), 1681a, 167bd + 1fd9:333a (已探索范围)
import { getUI } from "../ui/dos/legacy_presenter.ts";
import { DiscoveryFlag, FleetFlag, GameConst } from "../model/flags.ts";
import {
  clearExploreMap,
  clearTradeLogsBuffer,
  isWorldCellExplored,
  markExploreLocationNode,
  markWorldCellExplored,
  writePersonNamePart,
} from "../model/world_helpers.ts";
import { captureConsoleText, decodeCleanCstr } from "../ui/text_util.ts";
import { encodeUtf8FieldBytes } from "../core/utf8_cstr.ts";
import { activateCampaign } from "../model/campaign.ts";

const ngHex = s => { const b = Uint8Array.from((s.match(/../g) || []).map(h => parseInt(h, 16))), o = new Uint8Array(b.length + 1); o.set(b); return o; };

export class NewGame {
  // data: assets/data/newgame.json; nodes: assets/data/mapnodes.json 解码后的节点字节表 (每笔 16 bytes)
  constructor(ctx, data, nodes) {
    this.c = ctx; this.d = data; this.nodes = nodes;
    this.skillNames = data.skillNames.map(ngHex);
  }
  get ui() { return getUI(this.c); }
  get st() { return this.c.state; }
  get m() { return this.c.state.model; }

  // 16f96: [03d5] ≠ 0 时先选主角 (本版本恒为 1); 取消返回 0
  async run() {
    this.c._pendingGaidenIntro = null;
    if (this.c.flag03d5 ?? 1) { if (await this.select(0) === -1) return 0; }
    this.init();
    if (this.c._pendingGaidenIntro !== null && this.c._pendingGaidenIntro !== undefined) {
      const introHero = this.c._pendingGaidenIntro;
      this.c._pendingGaidenIntro = null;
      await this.ui.workbenches.runGaidenHeroIntro(introHero);
    }
    // [03d5] = 0 时会把姓名写进 USERNAME.DAT (本版本不会发生)
    return 1;
  }
  captureMessage(n, ...args) {
    return captureConsoleText(this.c, () => this.c.message(n, ...args));
  }
  // 16564 主角选择; 返回主角编号, 取消返回 -1
  async select(di) {
    const { art, codec } = this.c;
    let cachedHeroes = [];
    let cachedGaidenHeroes;
    return await this.ui.workbenches.runNewGame(
      {
        di,
        prepareData: async () => {
          // 若当前仍停留在外传战役态, 先切回本篇快照以便读取 6 位本篇主角初始档案
          if (this.c.campaign === "gaiden") {
            await activateCampaign(this.c, "uw2");
          }
          const dec = b => decodeCleanCstr(codec, b);
          const buildHero = i => {
            this.m.globals.hero = i;
            const p = this.m.heroPerson();
            return {
              id: i,
              name: this.captureMessage(0x3a6, p.givenNameBytes, p.familyNameBytes),
              given: dec(p.givenNameBytes),
              family: dec(p.familyNameBytes),
              age: p.age,
              stats: Array.from({ length: 7 }, (_, k) => p.getStats(k)),
              skill: dec(this.skillNames[this.d.heroSkill[i]]),
              intro: this.captureMessage(this.d.heroMessage[i]),
              portraitUrl: art.portraitUrl(i),
            };
          };
          const heroes = Array.from({ length: 6 }, (_, i) => buildHero(i));

          // 预备外传双主角 (米兰达·贝尔蒂 & 萨尔瓦多·雷斯) 档案卡片（不阻塞加载整套外传资源，仅在确认选择外传主角时按需载入）
          const gd = this.c.gaidenAssets;
          const mkGaidenHero = (id, worldJson, fallbackAge, fallbackStats, name, given, family, skill, intro, portraitId) => {
            const p = worldJson?.tables?.persons?.[id];
            return {
              id,
              name,
              given,
              family,
              age: p?.age ?? fallbackAge,
              stats: (p?.stats ?? fallbackStats).slice(0, 7),
              skill,
              intro,
              portraitUrl: art.gaidenPortraitUrl
                ? art.gaidenPortraitUrl(portraitId)
                : `${art.baseUrl}/gaiden/hd/portraits/portrait_${String(portraitId).padStart(3, "0")}.png`,
            };
          };
          const gaidenHeroes = [
            mkGaidenHero(
              0,
              gd?.worldMiranda,
              16,
              [71, 70, 62, 88, 86, 61, 96],
              "米兰达·贝尔蒂",
              "米兰达",
              "贝尔蒂",
              "会计",
              "热那亚的元气少女。因三年前的一场误会，深信著名冒险家皮耶德曾向自己求婚，遂带着青梅竹马托尼扬帆出海，踏上追寻皮耶德与世界奇观的冒险之旅。",
              130,
            ),
            mkGaidenHero(
              1,
              gd?.worldSalvador,
              17,
              [86, 79, 67, 52, 88, 89, 92],
              "萨尔瓦多·雷斯",
              "萨尔瓦多",
              "雷斯",
              "炮术",
              "阿尔及尔海盗首领希尔顿·雷斯的养子。年少气盛、骁勇善战，立志成为地中海最强海盗，却在征战与进贡的背后逐渐揭开自己身世与洋上要塞的惊天阴谋。",
              131,
            ),
          ];

          cachedHeroes = heroes;
          cachedGaidenHeroes = gaidenHeroes;
          return { heroes, gaidenHeroes };
        },
        applySelection: async res => {
          const writeIfChanged = (isFamily, origStr, newStr) => {
            const trimmed = String(newStr ?? "").trim();
            if (!trimmed || trimmed === origStr) return;
            const bts = encodeUtf8FieldBytes(trimmed, 12);
            if (!bts.length) return;
            const padded = new Uint8Array(13);
            padded.set(bts.subarray(0, 12));
            writePersonNamePart(this.m.heroPerson(), isFamily, padded);
          };

          if (res.campaign === "gaiden") {
            await activateCampaign(this.c, "gaiden", { heroId: res.id });
            const orig = cachedGaidenHeroes[res.id];
            writeIfChanged(false, orig.given, res.given);
            writeIfChanged(true, orig.family, res.family);
            this.c._pendingGaidenIntro = res.id;
            return res.id;
          }

          this.m.globals.hero = res.id;
          writeIfChanged(false, cachedHeroes[res.id].given, res.given);
          writeIfChanged(true, cachedHeroes[res.id].family, res.family);
          return res.id;
        },
      },
      async () => -1,
    );
  }
  // ---------------- 16949 新游戏初始化 ----------------
  init() {
    const m = this.m, g = m.globals, rng = this.c.sys.rng, p = m.heroPerson(), fl = m.fleet(p.fleet);
    fl.flags |= FleetFlag.AT_SEA;
    p.setStats(7, rng.random(0x65));
    if (m.isGaiden) {
      // 外传保留 world_miranda / world_salvador 指定的初始港口 (热那亚=8 / 阿尔及尔=4)
      // 并将 lastPort 重置为 EMPTY_SLOT，确保首次进港执行 initNpcs() 与码头定位
      fl.homePort = g.port;
      g.lastPort = GameConst.EMPTY_SLOT;
    } else {
      g.port = fl.homePort;                                               // 出发港
    }
    m.port(g.port).region |= 0x50;
    this.shuffleDiscoveries(rng);                                         // 16854
    this.mapView();                                                       // 168ea
    this.c.rt = { year: g.year, month: g.month, day: g.day, time: g.time };   // 1681a: [0532..0535]
    this.c.scenario = g.hero + 1;
    this.c.eventFile = `EVENT${g.hero + 1}.DAT`;                          // 1681a 结尾: [0a89] = '1' + 主角 (剧情插图档, scenario.js CB)
    this.c.windOffset = g.month >= 3 && g.month < 9 ? 0 : 0x1c2;
    { const r = (g.mouseSens + 2) * 2; this.c.sys.mickeyRatio = [r, r]; }
    this.exploreStart();                                                  // 167bd
    this.c.buf0c8e = clearTradeLogsBuffer(m);
  }
  // 16854: 98 个发现物先全部标成「未发现」(+6 bit7), 再随机取消 50 个;
  //   然后替宝物 #80..89 各随机指定一个仍未发现、且 +4 < 0x5a 的发现物 (+4 = 0x5a + 序号, 宝物 +0x12 = 发现物编号)
  shuffleDiscoveries(rng) {
    const m = this.m;
    for (let i = 0; i < 98; i++) m.discovery(i).flags |= DiscoveryFlag.FOUND;
    for (let n = 0; n < 50;) {
      const k = rng.random(98) & 0xff, d = m.discovery(k);
      if (d.flags & DiscoveryFlag.FOUND) { d.flags &= ~DiscoveryFlag.FOUND; n++; }
    }
    for (let n = 0; n < 10;) {
      const k = rng.random(98) & 0xff, d = m.discovery(k);
      if ((d.flags & DiscoveryFlag.FOUND) && d.item < 0x5a) {
        d.item = n + 0x5a; m.item(0x50 + n).power = k; n++;
      }
    }
  }
  // 168ea: 世界地图窗口左上角 seaViewX / seaViewY = 舰队座标 - 11, 限制在范围内
  mapView() {
    const m = this.m, g = m.globals, fl = m.fleet(m.heroPerson().fleet), s16 = v => (v << 16) >> 16;
    const x = s16(fl.x), base = Math.trunc(x / 0x2d0) * 0x2d0;
    let vx = s16(x - 11);
    if (vx < base) vx = base; else if (base + 0x2b8 <= vx) vx = base + 0x2b8;
    let vy = s16(fl.y - 11);
    if (vy < 0) vy = 0; else if (0x420 <= vy) vy = 0x420;
    g.seaViewX = vx; g.seaViewY = vy;
  }
  // 167bd: 清除已探索点阵 EXPLORE_MAP (每列 12 bytes = 96 格), 标记第 8..17 列 x 第 4..16 栏
  exploreStart() {
    const m = this.m;
    clearExploreMap(m);
    for (let row = 8; row <= 0x11; row++) for (let col = 4; col <= 0x10; col++) {
      markWorldCellExplored(m, col, row);
    }
    this.markExplored();
  }
  // 1fd9:333a
  markExplored() {
    const m = this.m, N = this.nodes, n = N.length >> 4;
    for (let i = 0; i < n; i++) {
      const w0 = N[i * 16] | (N[i * 16 + 1] << 8), w2 = ((N[i * 16 + 2] | (N[i * 16 + 3] << 8)) << 16) >> 16;
      const cx = Math.floor((w0 & 0x7fff) / 0x18), cy = Math.trunc(w2 / 0x18);
      if (isWorldCellExplored(m, cx, cy)) markExploreLocationNode(m, i);
    }
  }
}
