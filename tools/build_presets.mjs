// tools/build_presets.mjs — 生成本篇 6 主角与外传 2 主角全章节预制剧本存档 (uw2-save-v4)
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";
import readWorldSeed from "./emu/world_seed.cjs";

const ROOT = process.cwd();
const TMP = path.join(ROOT, "tools/work/presets_bundle.mjs");
const OUT_DIR = path.join(ROOT, "web/assets/presets");

fs.mkdirSync(path.dirname(TMP), { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
for (const f of fs.readdirSync(OUT_DIR)) {
  if (f.endsWith(".json")) fs.unlinkSync(path.join(OUT_DIR, f));
}

buildSync({
  stdin: {
    contents: `
      export { GameState } from "./web/src/model/state.ts";
      export { DiscoveryFlag, FleetFlag, GameConst, ItemFlag, OptionFlag, ShipSlotFlag } from "./web/src/model/flags.ts";
      export { createNamedSaveSlot, validateSaveSlot } from "./web/src/save/format.ts";
      export { requestStoryCrew } from "./web/src/model/story/crew.ts";
      export {
        clearExploreMap,
        clearTradeLogsBuffer,
        isWorldCellExplored,
        markExploreLocationNode,
        markWorldCellExplored,
      } from "./web/src/model/world_helpers.ts";
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: TMP,
});

const {
  GameState,
  DiscoveryFlag,
  FleetFlag,
  GameConst,
  ItemFlag,
  OptionFlag,
  ShipSlotFlag,
  createNamedSaveSlot,
  validateSaveSlot,
  requestStoryCrew,
  clearExploreMap,
  clearTradeLogsBuffer,
  isWorldCellExplored,
  markExploreLocationNode,
  markWorldCellExplored,
} = await import("file://" + TMP.replace(/\\/g, "/"));

const mapNodesJson = JSON.parse(
  fs.readFileSync(path.join(ROOT, "web/assets/data/mapnodes.json"), "utf8"),
);
const MAP_NODES = (mapNodesJson.nodes ?? []).map(({ x, y }) => ({ x, y }));

const HERO_DEFS = [
  { campaign: "uw2", heroId: 0, name: "约翰·法雷尔", given: "约翰", family: "法雷尔", storyFile: "scenario/story1.json" },
  { campaign: "uw2", heroId: 1, name: "卡特琳娜·艾兰茨", given: "卡特琳娜", family: "艾兰茨", storyFile: "scenario/story2.json" },
  { campaign: "uw2", heroId: 2, name: "奥托·斯宾诺拉", given: "奥托", family: "斯宾诺拉", storyFile: "scenario/story3.json" },
  { campaign: "uw2", heroId: 3, name: "恩斯特·洛佩斯", given: "恩斯特", family: "洛佩斯", storyFile: "scenario/story4.json" },
  { campaign: "uw2", heroId: 4, name: "皮耶德·康迪", given: "皮耶德", family: "康迪", storyFile: "scenario/story5.json" },
  { campaign: "uw2", heroId: 5, name: "阿兰·维斯特", given: "阿兰", family: "维斯特", storyFile: "scenario/story6.json" },
  { campaign: "gaiden", heroId: 0, name: "米兰达·贝尔蒂", given: "米兰达", family: "贝尔蒂", storyFile: "gaiden/scenario/story1.json", seedFile: "gaiden/data/world_miranda.json" },
  { campaign: "gaiden", heroId: 1, name: "萨尔瓦多·雷斯", given: "萨尔瓦多", family: "雷斯", storyFile: "gaiden/scenario/story2.json", seedFile: "gaiden/data/world_salvador.json" },
];

const CHAPTER_META = {
  // 本篇 0: 约翰·法雷尔
  uw2_h0_c00: { title: "启程里斯本", desc: "奉父亲莱昂公爵之命寻找普莱斯特·约翰国，在里斯本结识洛克、恩里克与多明戈，筹备首航。" },
  uw2_h0_c01: { title: "营救多明戈", desc: "发现同伴多明戈失踪并查明其王子身份，一路追寻线索将其救出并护送回里斯本王宫。" },
  uw2_h0_c02: { title: "卡特琳娜追击", desc: "海上遭遇卡特琳娜伏击，在伊斯坦堡与中东港口周旋脱身，同时协助打听萨莎下落。" },
  uw2_h0_c03: { title: "马沙华防卫战", desc: "远航至红海马沙华，结识麦克白并卷入当地防卫战，迎战来犯敌舰。" },
  uw2_h0_c04: { title: "东航寻踪路琪亚", desc: "路琪亚遭绑架，恩里克请求东航日本，舰队向长崎等东方海域追查线索。" },
  uw2_h0_c05: { title: "决战马丁内斯", desc: "追踪至界港与远海，与卡特琳娜联手营救路琪亚，在最终海战与单挑中击败马丁内斯。", port: 98 },

  // 本篇 1: 卡特琳娜·艾兰茨
  uw2_h1_c00: { title: "叛离塞维尔", desc: "获悉哥哥舰队遇袭内幕，与桑多中尉在塞维尔夺船「瑞贝尔」脱逃，踏上复仇之路。" },
  uw2_h1_c01: { title: "艾泽格围剿", desc: "遭西班牙司令艾泽格率舰队围捕，激战突围并收服海盗安德鲁·纪德加入麾下。" },
  uw2_h1_c02: { title: "追查法雷尔之子", desc: "从港口传闻中得知莱昂公爵之子约翰已出海，开始搜寻其行踪。" },
  uw2_h1_c03: { title: "港口仗义相助", desc: "途中遇人遭围攻出手解围，继续在各地王宫与码头打听法雷尔家族动向。" },
  uw2_h1_c04: { title: "佩罗的情报", desc: "通过佩罗获取约翰行踪与关键线索，在各地酒馆与王宫间追查真相。" },
  uw2_h1_c05: { title: "休达与亚力山卓追踪", desc: "循线追至里斯本、休达与亚力山卓，逐步揭开马丁内斯幕后阴谋并与敌舰交锋。" },
  uw2_h1_c06: { title: "马沙华并肩守城", desc: "追抵红海马沙华，得知约翰守城经历并与其并肩击退敌舰，化解旧怨。" },
  uw2_h1_c07: { title: "联手终结阴谋", desc: "赴里斯本面见公爵夫人，与约翰联手营救路琪亚，在最终海战与单挑中清算马丁内斯。" },

  // 本篇 2: 奥托·斯宾诺拉
  uw2_h2_c00: { title: "英王密令与潜入塞维尔", desc: "接受亨利八世私掠密令，与马休在伦敦整备后潜入塞维尔侦察西班牙舰队动向。" },
  uw2_h2_c01: { title: "神秘商船跟踪", desc: "航行途中遭可疑商船尾随，在港口调查并在海上迎战来袭敌舰。" },
  uw2_h2_c02: { title: "密会卡特琳娜", desc: "获知卡特琳娜行踪并设法与其在港口会面交涉，商讨对抗西班牙舰队之策。" },
  uw2_h2_c03: { title: "伦敦酒馆探情", desc: "返回伦敦酒馆打探军情，围绕西班牙舰队的新动向展开调查与备战。" },
  uw2_h2_c04: { title: "受领终极王命", desc: "奉亨利八世召见返回伦敦王宫受领军令，出击迎战西班牙主力舰队。" },
  uw2_h2_c05: { title: "决战艾泽格", desc: "在酒馆与王宫敲定决战部署，率领英国私掠舰队与艾泽格舰队展开最终较量。" },

  // 本篇 3: 恩斯特·洛佩斯
  uw2_h3_c00: { title: "梅尔卡特之托", desc: "在阿姆斯特丹受地理学家梅尔卡特所托，与路德·斯塔特驾「梅尔卡特」号启程测绘海图。" },
  uw2_h3_c01: { title: "海图初成扬名", desc: "首批测绘成果在欧洲大获成功，继续远航探索未知海域并向梅尔卡特汇报。" },
  uw2_h3_c02: { title: "结识少女劳拉", desc: "带着神秘少女劳拉拜访梅尔卡特，一边推进世界地图绘制一边探寻她的身世。" },
  uw2_h3_c03: { title: "世界地图风靡", desc: "梅尔卡特地图在各国出版热销，舰队筹备跨越印度洋、深入东方的远航。" },
  uw2_h3_c04: { title: "东航长安寻亲", desc: "循着黄金之国与东亚线索一路东行至长安，解开劳拉身世之谜并完成环球测绘。" },

  // 本篇 4: 皮耶德·康迪
  uw2_h4_c00: { title: "热那亚举债与受助", desc: "在热那亚与好友凯麦隆筹款还债，赴里斯本获公爵夫人资助，驾「法尔孔」号出海。" },
  uw2_h4_c01: { title: "金质奖章之谜", desc: "途中听闻神秘的「金质奖章」传闻，在各地酒馆与码头搜集探险线索。" },
  uw2_h4_c02: { title: "寻访圣人手杖", desc: "拿到圣人手杖藏宝图，经占卜师与酒馆指引远赴红海马沙华追寻秘宝。" },
  uw2_h4_c03: { title: "黄金国与东航寻踪", desc: "深入南美追查黄金国并在海上救起遇险者，随后远航日本与东亚揭晓真相。" },

  // 本篇 5: 阿兰·维斯特
  uw2_h5_c00: { title: "伊斯坦堡筹资启航", desc: "在伊斯坦堡与萨达姆借贷筹资，购得商船「友谊」号，踏上经商与寻找妹妹萨莎之旅。" },
  uw2_h5_c01: { title: "偿债与初获声望", desc: "在伊斯坦堡清偿酒馆、银行旧债，逐步建立商业信用并持续打听萨莎下落。" },
  uw2_h5_c02: { title: "重逢萨莎的线索", desc: "应对战时商税与海上袭击，找到酷似妹妹的少女萨莎并努力取得她的信任。" },
  uw2_h5_c03: { title: "远航界港寻皮耶德", desc: "经银行出纳拉迪楠提示，为查证身世信物远航至日本界港寻访冒险家皮耶德。" },
  uw2_h5_c04: { title: "苏丹召见与信物", desc: "受奥斯曼苏丹召见，为向萨莎证明亲兄身份而奔走寻找关键信物。" },
  uw2_h5_c05: { title: "兄妹团聚购置宅邸", desc: "战云之下妥善安置萨莎，筹足巨款向夏洛克行长买下伊斯坦堡大宅，迎来团圆。" },

  // 外传 0: 米兰达·贝尔蒂
  gaiden_h0_c00: { title: "热那亚追夫启程", desc: "听闻皮耶德出海，在热那亚拉上青梅竹马托尼，筹得帆船「南风」号扬帆追寻。" },
  gaiden_h0_c01: { title: "那不勒斯结识朱亚诺", desc: "前往那不勒斯拜访朱亚诺教授，接下地图与遗迹调查委托，正式踏上冒险之路。" },
  gaiden_h0_c02: { title: "狮身人面像首航", desc: "启程前往埃及一带调查狮身人面像，完成初次远航勘察并向教授复命。" },
  gaiden_h0_c03: { title: "英伦圣杯调查", desc: "奉教授之托赴伦敦酒馆打探圣杯线索，体验登陆探索并遭遇海盗伏击。", port: 29 },
  gaiden_h0_c04: { title: "获封爵位与新动向", desc: "凭借发现物获封爵位、受到热那亚总督嘉奖，并打听到皮耶德的最新去向。" },
  gaiden_h0_c05: { title: "韦拉克路斯救人", desc: "海上出手相助遇险少女，远航新大陆韦拉克路斯追查烟雾岛与玛雅遗迹线索。" },
  gaiden_h0_c06: { title: "阿姆斯特丹与非洲考据", desc: "赴阿姆斯特丹红鲸亭打听恩斯特下落，循线索向好望角与马达加斯加进发。" },
  gaiden_h0_c07: { title: "印度湿婆神像之谜", desc: "携带同伴卡秋帕深入印度洋，在各地酒馆搜集湿婆神像与印度奇观情报。" },
  gaiden_h0_c08: { title: "新大陆特产采购", desc: "奉教授之命赴危险港口采购稀缺特产，途中险象环生并初次品尝咖喱。" },
  gaiden_h0_c09: { title: "马萨瓦追踪皮耶德", desc: "经玛琪露塔与里斯本情报追踪至红海马萨瓦，在旅馆与码头探寻皮耶德踪迹。" },
  gaiden_h0_c10: { title: "东航大明与日本长崎", desc: "突破大明海禁并抵达日本长崎与界港，在酒馆与旅馆中卷入当地风波。" },
  gaiden_h0_c11: { title: "教授的奇梦委托", desc: "返回那不勒斯听取朱亚诺教授的奇异梦境，展开新一轮秘宝线索调查。" },
  gaiden_h0_c12: { title: "太阳石封印与终章", desc: "声望超越皮耶德后赴韦拉克路斯酒馆汇合，直奔封印湖决战并封印太阳石。", port: 49, sec: 6 },

  // 外传 1: 萨尔瓦多·雷斯
  gaiden_h1_c00: { title: "阿尔及尔违令出战", desc: "擅自出战遭黑胡子希尔顿斥责，获赠「胜利者」号与土耳其弯刀，开启海盗生涯。" },
  gaiden_h1_c01: { title: "塞维利亚初试锋芒", desc: "袭击商船积累海盗名声，按父亲派来的密使指引前往塞维利亚周边活动。" },
  gaiden_h1_c02: { title: "休达酒馆密探", desc: "遭阿尔及尔据点禁入，前往休达酒馆打探新目标与海上情报。" },
  gaiden_h1_c03: { title: "那不勒斯伏击雅各布", desc: "赴那不勒斯海域搜寻并截击雅各布舰队，途中与米兰达一行不期而遇。" },
  gaiden_h1_c04: { title: "首次缴纳贡金", desc: "遭遇总部催收贡金，继续劫掠商船扩充实力以赢得希尔顿重视。" },
  gaiden_h1_c05: { title: "讨伐风波与挽回声望", desc: "阿尔及尔派约克抢先立功，萨尔瓦多受命出击以挽回海盗声望。" },
  gaiden_h1_c06: { title: "北欧追击沃尔格·阿里", desc: "经休达与里斯本获取高价情报，一路北上斯德哥尔摩追击沃尔格·阿里。", port: 26 },
  gaiden_h1_c07: { title: "截击奥斯曼舰队", desc: "围绕阿尔金与休达追踪奥斯曼舰队动向，迎战增援舰队夺取海战胜利。", port: 26 },
  gaiden_h1_c08: { title: "归港受冷与新冲突", desc: "击溃奥斯曼舰队凯旋却遭冷遇，在休达与港口遭遇挑衅冲突。" },
  gaiden_h1_c09: { title: "新大陆追寻卡特琳娜", desc: "远赴新大陆海域搜寻活跃中的海盗卡特琳娜并展开海上交锋。", port: 48 },
  gaiden_h1_c10: { title: "红港潜行与突围", desc: "违抗待命命令在阿尔及尔与汉堡一带暗中侦察，深夜潜行并迎战拦截舰队。" },
  gaiden_h1_c11: { title: "东航泉州长崎寻火药", desc: "跨越好望角与印度洋，深入大明泉州与日本长崎打听新型火药下落。" },
  gaiden_h1_c12: { title: "交付火药与备战尼科西亚", desc: "将火药运抵汉堡交予沃尔夫博士，新型火炮完工，阿尔及尔宣布对尼科西亚开战。" },
  gaiden_h1_c13: { title: "新大陆催贡与英雄门槛", desc: "再次遭遇总部催缴贡金，为获得参加尼科西亚大战的资格而提升海盗威名。" },
  gaiden_h1_c14: { title: "奇袭尼科西亚夏洛克", desc: "潜入尼科西亚与托哥会合，在造船厂与酒馆摸清敌情后迎战夏洛克舰队。" },
  gaiden_h1_c15: { title: "战后归返与质询", desc: "击破夏洛克后得知同伴受牵连，决定返回阿尔及尔向养父希尔顿当面问明真相。" },
  gaiden_h1_c16: { title: "追寻传说之铠", desc: "赴那不勒斯、卑尔根与波尔多调查传说之铠与龙鳞线索，与神秘女盗再会。" },
  gaiden_h1_c17: { title: "突围英国舰队", desc: "海上突遭舰队合围，强行突围击退英国舰队后全速追击阿尔及尔主力。" },
  gaiden_h1_c18: { title: "卡特琳娜伏击战", desc: "再次陷入海上包围圈，与出动的卡特琳娜舰队正面交锋。" },
  gaiden_h1_c19: { title: "汉堡重逢里奥诺", desc: "追抵斯德哥尔摩与汉堡造船厂，与失散的里奥诺重逢并直面希尔顿追兵。" },
  gaiden_h1_c20: { title: "里斯本线索与终极决战", desc: "在里斯本与卡宴寻访生还海员与沃尔夫博士，引出阿尔及尔主力迎来最终海上决战。" },
};

function makeDeterministicRng(seed) {
  let state = (seed >>> 0) || 1;
  return {
    random(limit) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return limit > 0 ? state % limit : 0;
    },
  };
}

function initNewGameWorld(m, rng) {
  const g = m.globals;
  const p = m.heroPerson();
  const fl = m.fleet(p.fleet);
  fl.flags |= FleetFlag.AT_SEA;
  p.setStats(7, rng.random(0x65));
  if (m.isGaiden) {
    fl.homePort = g.port;
    g.lastPort = GameConst.EMPTY_SLOT;
  } else {
    g.port = fl.homePort;
    g.lastPort = GameConst.EMPTY_SLOT;
  }
  m.port(g.port).region |= 0x50;

  // 16854: 发现物与宝物分布
  for (let i = 0; i < 98; i++) m.discovery(i).flags |= DiscoveryFlag.FOUND;
  for (let n = 0; n < 50;) {
    const k = rng.random(98) & 0xff;
    const d = m.discovery(k);
    if (d.flags & DiscoveryFlag.FOUND) {
      d.flags &= ~DiscoveryFlag.FOUND;
      n++;
    }
  }
  for (let n = 0; n < 10;) {
    const k = rng.random(98) & 0xff;
    const d = m.discovery(k);
    if ((d.flags & DiscoveryFlag.FOUND) && d.item < 0x5a) {
      d.item = n + 0x5a;
      m.item(0x50 + n).power = k;
      n++;
    }
  }

  // 167bd: 初始已探索海域
  clearExploreMap(m);
  for (let row = 8; row <= 0x11; row++) {
    for (let col = 4; col <= 0x10; col++) {
      markWorldCellExplored(m, col, row);
    }
  }
  MAP_NODES.forEach(({ x, y }, i) => {
    const cx = Math.floor(x / 24);
    const cy = Math.trunc(y / 24);
    if (isWorldCellExplored(m, cx, cy)) markExploreLocationNode(m, i);
  });

  clearTradeLogsBuffer(m);
}

function syncMapView(m) {
  const g = m.globals;
  const fl = m.fleet(m.heroPerson().fleet);
  const s16 = v => (v << 16) >> 16;
  const x = s16(fl.x);
  const base = Math.trunc(x / 0x2d0) * 0x2d0;
  let vx = s16(x - 11);
  if (vx < base) vx = base;
  else if (base + 0x2b8 <= vx) vx = base + 0x2b8;
  let vy = s16(fl.y - 11);
  if (vy < 0) vy = 0;
  else if (0x420 <= vy) vy = 0x420;
  g.seaViewX = vx;
  g.seaViewY = vy;
}

function hasStoryProgress(node) {
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(hasStoryProgress);
  if (
    node.op === "next_section" ||
    node.op === "next_chapter" ||
    node.op === "ending" ||
    node.op === "sea_fortress_battle" ||
    node.op === "voyage_to_algiers"
  ) {
    return true;
  }
  return Object.values(node).some(hasStoryProgress);
}

function collectProgressPorts(section) {
  const out = [];
  if (!section) return out;
  const handlers = section.handlers ?? {};
  for (const tr of section.triggers ?? []) {
    const port = Number(tr.port);
    if (!Number.isInteger(port) || port < 0 || port >= 130) continue;
    const hv = handlers[tr.handler];
    if (!hv || !hasStoryProgress(hv)) continue;
    if (!out.includes(port)) out.push(port);
  }
  return out;
}

function resolveChapterPort(chapObj, homePort) {
  const sections = (chapObj.sections ?? []).filter(Boolean);
  const s0ProgPorts = collectProgressPorts(sections[0]);
  if (s0ProgPorts.length > 0) {
    // 优先使用 section 0 真正推进剧情的非母港港口，其次使用 section 0 推进港口
    const nonHome = s0ProgPorts.find(p => p !== homePort);
    return nonHome ?? s0ProgPorts[0];
  }
  // section 0 为任意港/海上触发时，落点到本章推进剧情的首个非母港真实港口
  const allProgPorts = [];
  for (const sec of sections) {
    for (const p of collectProgressPorts(sec)) {
      if (!allProgPorts.includes(p)) allProgPorts.push(p);
    }
  }
  if (allProgPorts.length > 0) {
    const nonHome = allProgPorts.find(p => p !== homePort);
    return nonHome ?? allProgPorts[0];
  }
  return homePort;
}

function assignFlagship(m, shipTypeId, heroId) {
  const fl = m.fleet(m.heroPerson().fleet);
  const stype = m.shipType(shipTypeId);
  const tmpl = m.ship(shipTypeId + 0x28);

  let shipIdx = 0;
  for (; shipIdx < 0x28; shipIdx++) {
    if (m.ship(shipIdx).type === GameConst.EMPTY_SLOT) break;
  }
  if (shipIdx >= 0x28) shipIdx = 0;

  const ship = m.ship(shipIdx);
  ship.name = tmpl.name;
  ship.type = shipTypeId;
  ship.flags = tmpl.flags;
  ship.maxGuns = tmpl.maxGuns;
  ship.maxCrew = tmpl.maxCrew;
  ship.maxCargo = Math.max(0, stype.capacity - ship.maxGuns - ship.maxCrew);

  const sv = fl.shipSlot(0);
  const dur = Math.max(10, Math.trunc((9 * stype.durability) / 10));
  sv.maxDurability = dur;
  sv.durability = dur;
  sv.turn = stype.turn;
  sv.propulsion = stype.propulsion;
  sv.guns = Math.min(ship.maxGuns, Math.max(5, Math.round(ship.maxGuns * 0.6)));
  sv.crew = Math.min(ship.maxCrew, Math.max(stype.minCrew + 10, Math.round(ship.maxCrew * 0.7)));
  sv.ship = shipIdx;
  sv.flags = ShipSlotFlag.ACTIVE | 2;

  const cs = m.crewSlot(0);
  const maxCargo = Math.max(20, ship.maxCargo);
  const waterUnits = Math.min(Math.floor(maxCargo * 0.35), 40) * 10;
  const foodUnits = Math.min(Math.floor(maxCargo * 0.35), 40) * 10;
  const material = Math.min(Math.floor(maxCargo * 0.1), 15);
  const ammo = Math.min(Math.floor(maxCargo * 0.15), 25);
  cs.water = waterUnits;
  cs.food = foodUnits;
  cs.material = material;
  cs.ammo = ammo;
  cs.navRatio = 25;
  cs.lookRatio = 50;
  cs.loadTotal = Math.floor(waterUnits / 10) + Math.floor(foodUnits / 10) + material + ammo;
  cs.captain = heroId;
  cs.morale = 90;
  cs.figurehead = 0;
  for (let k = 0; k < GameConst.CARGO_SLOTS; k++) {
    cs.setCargoGoods(k, GameConst.EMPTY_SLOT);
    cs.setCargoAmts(k, 0);
  }

  m.heroPerson().role = 1;
  return ship.name;
}

function extractChapterSnippet(chapObj, heroDef) {
  let found = "";
  const walk = node => {
    if (found || !node || typeof node !== "object") return;
    if (node.op === "say" && typeof node.text === "string" && node.text.trim()) {
      const cleaned = node.text
        .replace(/\{\{hero\.givenName\}\}/g, heroDef.given)
        .replace(/\{\{hero\.familyName\}\}/g, heroDef.family)
        .replace(/\{\{[^}]+\}\}/g, "…")
        .replace(/§[^§]+§\s*/g, "")
        .replace(/〔[^〕]+〕\s*/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned.length >= 6) {
        found = cleaned.length > 44 ? cleaned.slice(0, 44) + "…" : cleaned;
        return;
      }
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else {
      for (const val of Object.values(node)) walk(val);
    }
  };
  walk(chapObj);
  return found;
}
function equipStageGear(m, heroDef, ratio) {
  for (let i = 0; i < GameConst.INV_SLOTS; i++) m.setInventory(i, GameConst.EMPTY_SLOT);
  for (let i = 0; i < 100; i++) m.item(i).kindFlags &= ~ItemFlag.EQUIPPED;

  const isGaiden = heroDef.campaign === "gaiden";
  let weaponId;
  let armorId;
  const extras = [];

  if (ratio < 0.25) {
    weaponId = isGaiden && heroDef.heroId === 1 ? 7 : 2;
    armorId = 17;
    extras.push(isGaiden ? 21 : 20, 24);
  } else if (ratio < 0.65) {
    weaponId = isGaiden ? 27 : 11;
    armorId = 19;
    extras.push(21, 23, 24);
  } else if (ratio < 0.85) {
    weaponId = isGaiden ? (heroDef.heroId === 0 ? 28 : 73) : 74;
    armorId = isGaiden ? 48 : 78;
    extras.push(isGaiden ? 21 : 22, 23, 24, 42);
  } else {
    weaponId = isGaiden ? (heroDef.heroId === 0 ? 28 : 49) : 76;
    armorId = isGaiden ? (heroDef.heroId === 0 ? 46 : 75) : 75;
    extras.push(isGaiden ? 21 : 22, 23, 24, 42, 43);
  }

  const bag = [weaponId, armorId, ...extras];
  for (let i = 0; i < bag.length && i < GameConst.INV_SLOTS; i++) {
    m.setInventory(i, bag[i]);
  }
  m.item(weaponId).kindFlags |= ItemFlag.EQUIPPED;
  m.item(armorId).kindFlags |= ItemFlag.EQUIPPED;

  return {
    weaponName: m.item(weaponId).name,
    armorName: m.item(armorId).name,
  };
}

// 各主角按剧情走向的必要入队/离队人物表（严格对齐 story1..6.json 与外传 story1..2.json 的 crew_join 与离队节点）
function resolveStoryCrew(campaign, heroId, chapNo) {
  if (chapNo <= 0) return [];
  if (campaign === "uw2") {
    switch (heroId) {
      case 0: { // 约翰·法雷尔：洛克(69)全程；恩里克(70) ch1..ch4(ch4 s1离队)；多明戈(71) ch1(ch1 s2离队)
        const list = [{ personId: 69, role: 3 }];
        if (chapNo <= 4) list.push({ personId: 70, role: 4 });
        if (chapNo === 1) list.push({ personId: 71, role: 6 });
        return list;
      }
      case 1: { // 卡特琳娜·艾兰茨：桑多(72)全程；安德鲁·纪德(73) ch1剧情入队，ch2起在队
        const list = [{ personId: 72, role: 3 }];
        if (chapNo >= 2) list.push({ personId: 73, role: 4 });
        return list;
      }
      case 2: // 奥托·斯宾诺拉：马休·路易(75)
        return [{ personId: 75, role: 3 }];
      case 3: // 恩斯特·洛佩斯：路德·斯塔特(77)
        return [{ personId: 77, role: 3 }];
      case 4: // 皮耶德·康迪：凯麦隆·斯蒂芬(76)
        return [{ personId: 76, role: 3 }];
      case 5: // 阿兰·维斯特：加汉·萨达姆(78)
        return [{ personId: 78, role: 3 }];
      default:
        return [];
    }
  }
  if (campaign === "gaiden") {
    if (heroId === 0) { // 米兰达·贝尔蒂：托尼·罗西(69)
      return [{ personId: 69, role: 3 }];
    }
    if (heroId === 1) { // 萨尔瓦多·雷斯：霍莱斯(70)全程；里奥诺(71) ch1入队、ch15离队，故 ch2..ch15 在队
      const list = [{ personId: 70, role: 3 }];
      if (chapNo >= 2 && chapNo <= 15) list.push({ personId: 71, role: 4 });
      return list;
    }
  }
  return [];
}

const uw2Seed = readWorldSeed("data/world.json");
const indexEntries = [];

for (const heroDef of HERO_DEFS) {
  const isGaiden = heroDef.campaign === "gaiden";
  const seed = isGaiden ? readWorldSeed(heroDef.seedFile) : uw2Seed;
  const storyDoc = JSON.parse(
    fs.readFileSync(path.join(ROOT, "web/assets", heroDef.storyFile), "utf8"),
  );
  const chapters = (storyDoc.chapters ?? []).filter(Boolean);
  const maxIdx = Math.max(1, chapters.length - 1);

  for (let idx = 0; idx < chapters.length; idx++) {
    const chapObj = chapters[idx];
    const chapNo = Number(chapObj.chapter ?? idx);
    const ratio = idx / maxIdx;
    const id = `${heroDef.campaign}_h${heroDef.heroId}_c${String(chapNo).padStart(2, "0")}`;
    const meta = CHAPTER_META[id];

    const st = GameState.fromCurrentState(structuredClone(seed));
    const m = st.model;
    const g = m.globals;
    g.hero = heroDef.heroId;
    g.options |= OptionFlag.SCENARIO;

    const rng = makeDeterministicRng((isGaiden ? 1000 : 100) + heroDef.heroId * 37 + chapNo);
    initNewGameWorld(m, rng);

    g.heroChap = chapNo;
    g.heroSec = Number.isInteger(meta?.sec) ? meta.sec : 0;

    const hp = m.heroPerson();
    const hi = m.heroInfo();
    const fl = m.fleet(hp.fleet);
    const homePort = fl.homePort;
    const targetPort = Number.isInteger(meta?.port)
      ? meta.port
      : chapNo === 0
        ? homePort
        : resolveChapterPort(chapObj, homePort);
    const portRec = m.port(targetPort);

    g.port = targetPort;
    g.lastPort = GameConst.EMPTY_SLOT;
    portRec.region |= 0x50;
    fl.x = portRec.x;
    fl.y = portRec.y;
    const cx0 = Math.floor(fl.x / 24);
    const cy0 = Math.trunc(fl.y / 24);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const cx = (cx0 + dx + 90) % 90;
        const cy = Math.max(0, Math.min(44, cy0 + dy));
        markWorldCellExplored(m, cx, cy);
      }
    }
    syncMapView(m);

    let shipCount = 0;
    let shipName = "";
    let weaponName = "";
    let armorName = "";
    const crewNames = [];
    if (chapNo > 0) {
      g.year = Math.min(255, g.year + Math.round(ratio * 4));
      const money = Math.round(8000 + Math.pow(ratio, 1.5) * 492000);
      const fame = Math.round(800 + Math.pow(ratio, 1.3) * 42000);
      const lv = Math.round(3 + ratio * 25);

      g.money = Math.max(g.money, money);
      hp.navLevel = Math.max(hp.navLevel, lv);
      hp.battleLevel = Math.max(hp.battleLevel, lv);
      hi.tradeFame = Math.max(hi.tradeFame, fame);
      hi.pirateFame = Math.max(hi.pirateFame, fame);
      hi.adventureFame = Math.max(hi.adventureFame, fame);

      const shipTypeId = ratio < 0.25 ? 5 : ratio < 0.65 ? 10 : 15;
      shipName = assignFlagship(m, shipTypeId, heroDef.heroId);
      shipCount = 1;

      const gear = equipStageGear(m, heroDef, ratio);
      weaponName = gear.weaponName;
      armorName = gear.armorName;

      // 按剧情推进阶段加入必要同伴并设置职位与同步成长等级
      const storyCrew = resolveStoryCrew(heroDef.campaign, heroDef.heroId, chapNo);
      const crewLv = Math.max(2, Math.round(lv * 0.85));
      for (const { personId, role } of storyCrew) {
        const status = requestStoryCrew(m, personId);
        if (status === "joined") {
          const p = m.person(personId);
          p.role = role;
          p.navLevel = Math.max(p.navLevel, crewLv);
          p.battleLevel = Math.max(p.battleLevel, crewLv);
          const fullName = [p.givenName, p.familyName].filter(Boolean).join("·");
          if (fullName) crewNames.push(fullName);
        }
      }
    }
    const snap = st.captureNamedState(false);
    const slot = createNamedSaveSlot(0, snap);
    validateSaveSlot(slot);

    const file = `${id}.json`;
    fs.writeFileSync(path.join(OUT_DIR, file), JSON.stringify(slot), "utf8");

    const chapterTitle = meta?.title || `第 ${chapNo + 1} 章`;
    const chapterDesc = meta?.desc || extractChapterSnippet(chapObj, heroDef) || `${heroDef.name} 第 ${chapNo + 1} 章剧情节点`;
    indexEntries.push({
      id,
      campaign: heroDef.campaign,
      heroId: heroDef.heroId,
      heroName: heroDef.name,
      chapterNo: chapNo,
      chapterLabel: `第 ${chapNo + 1} 章`,
      chapterTitle,
      desc: chapterDesc,
      file,
      dateStr: slot.summary.dateStr,
      year: slot.summary.year,
      month: slot.summary.month,
      day: slot.summary.day,
      portId: slot.summary.portId,
      portName: slot.summary.portName,
      money: slot.summary.money,
      shipCount,
      shipName,
      weaponName,
      armorName,
      crewNames,
      navLevel: hp.navLevel,
      battleLevel: hp.battleLevel,
    });
  }
}

fs.writeFileSync(
  path.join(OUT_DIR, "index.json"),
  JSON.stringify({ format: "uw2-presets-v1", presets: indexEntries }, null, 2) + "\n",
  "utf8",
);
console.log(`[build_presets] Generated ${indexEntries.length} validated presets in ${OUT_DIR}`);
