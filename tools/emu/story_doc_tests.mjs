// story_doc_tests.mjs — 剧本 JSON（web/assets/**/scenario/storyN.json）是手工维护的源文件，这里检查它们本身：
//   格式与指令、每条指令只带该有的字段、选中的世界字段存在、剧情进度名已登记、文本里没有旧控制码。
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { readAssetJson } from "./assets.mjs";

const js = buildSync({ stdin: { contents: `
export { parseStoryDoc } from "./web/src/game/story/resource.ts";
export { storyField } from "./web/src/model/story/fields.ts";
export { STORY_EVENT_NAMES } from "./web/src/data/story/event_names.ts";
export { STORY_VALUE_NAMES_UW2 } from "./web/src/data/story/value_names_uw2.ts";
export { STORY_VALUE_NAMES_GAIDEN } from "./web/src/data/story/value_names_gaiden.ts";
`, resolveDir: process.cwd(), loader: "ts" }, bundle: true, platform: "node", format: "esm", write: false }).outputFiles[0].text;
const M = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

// 每条指令允许的字段（? = 可选）
const FIELDS = {
  assign: "to expression", configure_fleet_ship: "fleet slot crew shipType ship flags",
  observe_story_world: "observation entity contextBefore contextResult", assign_ship_record_for_type: "shipType result",
  apply_world_change: "change contextBefore? contextResult?", set_person_portrait_id: "person portraitId", rename: "selection",
  assess_commission_battle_target: "", if: "predicate then else?", loop: "body", break: "", continue: "", block: "label body", exit: "target",
  say: "text win? face? portrait? wait?", win_open: "win", win_close: "", win_close_all: "", win_select: "win", face: "face",
  portrait: "expression", msg: "text", msg_expand: "text", wait_key: "", menu: "result options", music: "song", picture: "pic",
  yes_no: "result", random: "result range", seed_set: "expression", seed_get: "result",
  money_set: "amount", money_add: "amount", money_sub: "amount", money_div10000: "result", cargo_free: "result",
  find_item_discovery: "item lastItem? foundOnly? result",
  cargo_load: "goods amount", cargo_unload: "goods amount", ship_new: "type replaceSlot?", ship_name: "text", crew_join: "person personName?",
  barmaid_love: "girl girlName? amount", resume_fleet: "fleet", duel: "person personName? health?", sleep: "ticks", screen_op: "mode",
  discard_item: "", record_journal: "entry", choose_regional_trade_good: "region selectionResult goodsResult",
  read_regional_sell_price: "region goods result", guild_job_prompt: "prompt goods quantity months destination? portrait?",
  settle_pirate_tribute: "total payment remaining", voyage_to_algiers: "", sea_fortress_battle: "result", refresh_port_building: "building",
  check_harbor_on_exit: "", ending: "code", next_section: "", next_chapter: "", return0: "", stop: "",
};
// 这些字段的值是剧情进度名 / 局部变量名
const VALUE_KEYS = new Set(["result", "contextResult", "selectionResult", "goodsResult", "total", "payment", "remaining"]);
const END_POSITIONS = new Set(["party:inventory[20]", "party:crewIds[30]"]);
const PLACEHOLDER = /\{\{([^}]*)\}\}/g;

const docs = [];
for (let n = 0; n < 7; n++) docs.push(["uw2", n, `scenario/story${n}.json`]);
for (let n = 0; n < 3; n++) docs.push(["gaiden", n, `gaiden/scenario/story${n}.json`]);
let steps = 0, texts = 0;
const used = { flags: new Set(), values: new Set() };
for (const [campaign, n, file] of docs) {
  const doc = M.parseStoryDoc(readAssetJson("web/assets/" + file));
  assert.equal(doc.id, n, file);
  assert.equal(doc.campaign, campaign, file);
  assert.deepEqual(Object.keys(doc).sort(), ["campaign", "chapters", "format", "id", "title"], file);
  const scope = n === 0 ? "common" : "hero";
  const flagNames = new Set(M.STORY_EVENT_NAMES[scope]);
  const valueNames = new Set((campaign === "uw2" ? M.STORY_VALUE_NAMES_UW2 : M.STORY_VALUE_NAMES_GAIDEN)[scope]);
  const fail = (where, msg) => assert.fail(`${file} ${where}: ${msg}`);
  const value = (name, where) => {
    if (typeof name !== "string" || !name) fail(where, "变量名无效 " + JSON.stringify(name));
    if (name.startsWith("local.")) return;
    if (!valueNames.has(name)) fail(where, `剧情进度名 ${name} 没有登记在 data/story/value_names_${campaign}.ts 的 ${scope}`);
    used.values.add(campaign + ":" + scope + ":" + name);
  };
  const flag = (name, where) => {
    if (!flagNames.has(name)) fail(where, `剧情旗标 ${name} 没有登记在 data/story/event_names.ts 的 ${scope}`);
    used.flags.add(scope + ":" + name);
  };
  const field = (collection, property, where) => {
    const table = collection === "heroShip" ? "dockSlots" : collection;
    if (M.storyField(table, property) === undefined && !END_POSITIONS.has(table + ":" + property)) fail(where, `字段 ${collection}.${property} 不在 model/story/fields.ts 里`);
  };
  const text = (t, where) => {
    texts++;
    if (typeof t !== "string") fail(where, "文本应为字符串");
    if (/[\u0000-\u0009\u000b-\u001f\u007f]|\{1B\}|\$[nsdr]\d*|\{#[0-9A-F]{4}\}/i.test(t)) fail(where, "文本里有旧控制码：" + JSON.stringify(t.slice(0, 40)));
    for (const [, token] of t.matchAll(PLACEHOLDER)) {
      if (token === "hero.givenName" || token === "hero.familyName") continue;
      const m = /^(name|value):([A-Za-z][A-Za-z0-9.]*)$/.exec(token);
      if (!m) fail(where, "未知的占位符 {{" + token + "}}");
      value(m[2], where);
    }
  };
  // 表达式 / 谓词 / 赋值目标里的引用
  const refs = (x, where) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) { x.forEach(v => refs(v, where)); return; }
    if ("variableValue" in x) value(x.variableValue, where);
    if ("variable" in x) value(x.variable, where);
    if (typeof x.flag === "string") flag(x.flag, where);
    for (const k of ["property", "selection", "goodsName"]) if (x[k] && typeof x[k] === "object" && "collection" in x[k]) field(x[k].collection, x[k].property, where);
    if (x.arrayMember) field(x.arrayMember.collection, x.arrayMember.property, where);
    for (const v of Object.values(x)) refs(v, where);
  };
  const walk = (list, where) => list.forEach((s, i) => {
    const at = `${where}[${i}]`;
    steps++;
    const spec = FIELDS[s.op];
    if (spec === undefined) fail(at, "未知指令 " + s.op);
    const keys = spec.split(" ").filter(Boolean);
    const allowed = new Set(keys.map(k => k.replace("?", "")));
    for (const k of Object.keys(s)) if (k !== "op" && !allowed.has(k)) fail(at, `${s.op} 不该有字段 ${k}`);
    for (const k of keys) if (!k.endsWith("?") && !(k in s)) fail(at, `${s.op} 缺字段 ${k}`);
    if (s.op === "ship_new" && "replaceSlot" in s) assert.ok(Number.isInteger(s.replaceSlot) && s.replaceSlot >= 0 && s.replaceSlot < 10, at);
    if (s.op === "yes_no") flag(s.result, at);
    else for (const k of VALUE_KEYS) if (k in s) value(s[k], at);
    if (s.op === "cargo_unload") value(s.amount, at);
    if ("text" in s) text(s.text, at);
    if (s.op === "menu") {
      assert.ok(Array.isArray(s.options) && s.options.length >= 2, at);
      s.options.forEach(o => { text(o, at); if (/\s/.test(o)) fail(at, "选项里不要有空白：" + o); });
    }
    for (const [k, v] of Object.entries(s)) if (!["op", "then", "else", "body", "text", "options"].includes(k)) refs(v, at + "." + k);
    for (const k of ["then", "else", "body"]) if (s[k]) walk(s[k], at + "." + k);
  });
  doc.chapters.forEach((ch, ci) => {
    if (!ch) return;
    assert.equal(ch.chapter, ci, `${file} 章节编号`);
    ch.sections.forEach((sec, si) => {
      if (!sec) return;
      assert.equal(sec.section, si, `${file} 章 ${ci} 节编号`);
      for (const t of sec.triggers) assert.deepEqual(Object.keys(t).sort(), ["building", "buildingLabel", "handler", "port", "portLabel"], `${file} ${ci}/${si} 触发器字段`);
      for (const [key, h] of Object.entries(sec.handlers)) {
        assert.deepEqual(Object.keys(h), ["steps"], `${file} ${ci}/${si}/${key}`);
        walk(h.steps, `${ci}/${si}/${key}`);
      }
    });
  });
}
console.log(`OK   10 份剧本，${steps} 条指令、${texts} 段文本；用到 ${used.flags.size} 个旗标、${used.values.size} 个进度值，均已登记`);
