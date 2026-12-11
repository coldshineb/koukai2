// Static architecture boundary gate for UW2 Remake core layers:
// Enforces that scenes/, game/, model/, and domain/ stay free of
// DOM/modern-renderer branching, forbidden UI/renderer imports, and raw DOM globals.
// (The DOS UI layer ui/dos/ has been removed; the legacy DOS build lives on the `legacy` branch.)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_ROOT = path.join(ROOT, "web", "src");

const CORE_DIRS = ["scenes", "game", "model", "domain"];

const FORBIDDEN_SYMBOL_RE = /\b(hasDom|wideRenderer|_battleHudActive|_duelHudActive|wideOverlays|wideDialog|isModern|isWideActive|isBattleHudActive|isDuelHudActive)\b/;

const FORBIDDEN_IMPORT_PREFIXES = [
  "renderer/",
  "ui/buildings/",
  "ui/modal_base",
  "ui/world_hud",
  "ui/title_screen",
  "ui/battle_hud",
  "ui/duel_hud",
  "ui/shell",
  "ui/info_cards",
  "ui/strings",
];

const IMPORT_SPEC_RE = /^\s*(?:import|export)\b[^"']*?\bfrom\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const RAW_DOM_RE = /(?<![./\w])(?:document|window)\s*\.(?!js\b)/;
const RAW_DOM_EXEMPT = new Set();

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(js|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function isForbiddenImportTarget(fileDir, spec) {
  if (!spec.startsWith(".")) return false;
  const resolved = path.relative(SRC_ROOT, path.resolve(fileDir, spec)).replace(/\\/g, "/");
  for (const prefix of FORBIDDEN_IMPORT_PREFIXES) {
    if (prefix.endsWith("/")) {
      if (resolved.startsWith(prefix)) return resolved;
    } else if (resolved === prefix || resolved === `${prefix}.ts` || resolved === `${prefix}.js` || resolved.startsWith(`${prefix}/`)) {
      return resolved;
    }
  }
  if (resolved.startsWith("ui/") && /_modal(?:\.ts)?$/.test(resolved)) return resolved;
  return null;
}

const files = CORE_DIRS.flatMap(d => walk(path.join(SRC_ROOT, d)));
const violations = [];

for (const fullPath of files) {
  const rel = path.relative(SRC_ROOT, fullPath).replace(/\\/g, "/");
  const dir = path.dirname(fullPath);
  const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNo = i + 1;
    const codeOnly = line.replace(/\/\/.*$/, "");

    const symMatch = line.match(FORBIDDEN_SYMBOL_RE);
    if (symMatch) {
      violations.push(`${rel}:${lineNo} forbidden UI/renderer symbol '${symMatch[1]}'`);
    }

    IMPORT_SPEC_RE.lastIndex = 0;
    let impMatch;
    while ((impMatch = IMPORT_SPEC_RE.exec(codeOnly)) !== null) {
      const spec = impMatch[1] || impMatch[2] || impMatch[3];
      if (!spec) continue;
      const target = isForbiddenImportTarget(dir, spec);
      if (target) {
        violations.push(`${rel}:${lineNo} forbidden import '${spec}' (resolves to '${target}')`);
      }
    }

    if (!RAW_DOM_EXEMPT.has(rel)) {
      const domMatch = codeOnly.match(RAW_DOM_RE);
      if (domMatch) {
        violations.push(`${rel}:${lineNo} forbidden DOM global '${domMatch[0]}'`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`[check_arch] FAILED (${violations.length} violation(s) across ${files.length} core files):`);
  for (const v of violations) console.error("  " + v);
  process.exit(1);
}

const allSrcFiles = walk(SRC_ROOT);
const hasDomHits = [];
for (const fullPath of allSrcFiles) {
  const rel = path.relative(SRC_ROOT, fullPath).replace(/\\/g, "/");
  const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (/\bhasDom\b/.test(lines[i])) hasDomHits.push(`${rel}:${i + 1}`);
  }
}
if (hasDomHits.length > 0) {
  console.error(`[check_arch] FAILED (forbidden 'hasDom' found in web/src): ${hasDomHits.join(", ")}`);
  process.exit(1);
}

// ---- 分层依赖方向 -------------------------------------------------------------
// web/src 下每个一级目录是一层，只能引用比自己更底层的层（import type 也算依赖）。
//   platform  运行环境与外设：输入输出、音频、存储、设置、资源加载
//   text      字符表、字库、printf、文本工具
//   data      原版数据解码与内容表（美术清单、名称表、航海 / 港口规则）
//   model     游戏状态与世界模型
//   domain    不依赖界面的纯规则（舰队、库存、要塞）
//   save      存档格式与存储
//   game      游戏逻辑：剧情、月结算、舰队 AI、新游戏
//   scenes    场景：港口、海上、海战、单挑、各建筑
//   ports     各层共用的接口与上下文类型（GameContext、IGameUI）
//   renderer  画面：WebGL / Canvas 渲染（读取场景状态来画，场景不引用渲染层）
//   ui        DOM 界面与演出
//   app       最外层装配：时钟、标题流程、结局、输入、调色盘
const BELOW = {
  platform: [],
  text: ["platform"],
  data: ["platform", "text"],
  model: ["platform", "text", "data"],
  domain: ["platform", "text", "data", "model"],
  save: ["platform", "text", "data", "model", "domain"],
  game: ["platform", "text", "data", "model", "domain", "save", "ports"],
  scenes: ["platform", "text", "data", "model", "domain", "save", "game", "ports"],
  ports: ["platform", "text", "data", "model", "domain", "save", "game", "scenes", "renderer", "ui", "app"],
  renderer: ["platform", "text", "data", "model", "domain", "save", "game", "scenes", "ports"],
  ui: ["platform", "text", "data", "model", "domain", "save", "game", "scenes", "ports", "renderer", "app"],
  app: ["platform", "text", "data", "model", "domain", "save", "game", "scenes", "ports", "renderer", "ui"],
};
// 已知且有理由的例外：[引用方, 被引用方, 原因]。新增例外必须在这里写明原因。
const LAYER_EXCEPTIONS = [
  ["game/fleetai.ts", "scenes/sea.ts", "FleetAI 是海上场景的舰队 AI，只引用 SeaScene 的类型"],
];
const layerHits = [];
for (const file of allSrcFiles) {
  const rel = path.relative(SRC_ROOT, file).replace(/\\/g, "/");
  if (!rel.includes("/")) continue; // main.ts 等根文件不属于任何层
  const from = rel.split("/")[0];
  if (!Object.hasOwn(BELOW, from)) { layerHits.push(`${rel}: 未登记的层 '${from}'，请先在 check_arch.mjs 里声明`); continue; }
  const source = ts.createSourceFile(rel, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  for (const node of source.statements) {
    if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
    const spec = node.moduleSpecifier.text;
    if (!spec.startsWith(".")) continue;
    const target = path.relative(SRC_ROOT, path.resolve(path.dirname(file), spec)).replace(/\\/g, "/");
    if (!target.includes("/")) continue;
    const to = target.split("/")[0];
    if (to === from) continue;
    if (BELOW[from].includes(to)) continue;
    const targetFile = target.replace(/\.js$/, ".ts").replace(/(?<!\.ts)$/, ".ts");
    if (LAYER_EXCEPTIONS.some(([a, b]) => a === rel && b === targetFile)) continue;
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    layerHits.push(`${rel}:${line + 1} ${from} 不能引用 ${to}（${spec}）`);
  }
}
if (layerHits.length) {
  console.error("[check_arch] FAILED (layer direction):\n  " + layerHits.join("\n  "));
  process.exit(1);
}
console.log(`[check_layers] OK (${allSrcFiles.length} files, ${LAYER_EXCEPTIONS.length} documented exception)`);

// No runtime gameplay code, including the SNR runner, may access original addresses.
const addressMembers = new Set(["u8", "u16", "s16", "set8", "set16", "or8", "and8", "bytes", "cstr", "addr", "rd8", "wr8", "rd16", "wr16", "rd32", "wr32", "recordAddr", "snrProjection", "legacyProjectionForTests", "legacyRecordPointer", "parseFieldTarget", "exportSaveBytes", "exportExtBytes", "loadSaveBytes", "loadExtBytes", "restoreNamedState", "fromNamedState", "statePatch", "scriptWorkspace", "gaidenExtHex"]);
const obsoleteMembers = new Set(["battleDS", "battleMv", "duelDSInit"]);
const addressHits = [];
for (const file of allSrcFiles) {
  const rel = path.relative(SRC_ROOT, file).replace(/\\/g, "/");
  const source = ts.createSourceFile(rel, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  function visit(node) {
    const member = ts.isPropertyAccessExpression(node) ? node.name.text :
      ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) ? node.argumentExpression.text : null;
    const addressAccess = member && addressMembers.has(member) &&
      (member !== "bytes" || (ts.isCallExpression(node.parent) && node.parent.expression === node));
    const spec = (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)
      ? node.moduleSpecifier.text : "";
    const legacyImport = /(?:^|\/)legacy\/(?:addresses|record_projection|session_projection|story_projection|layout)\.ts$/.test(spec);
    const forbiddenImport = legacyImport || /(?:^|\/)tools\//.test(spec);
    if (forbiddenImport || (member && (obsoleteMembers.has(member) || addressAccess)) ||
        (ts.isStringLiteral(node) && /(?:^|\/)(?:schema|battle|buildings2|fleet|newgame|sea|commands|port|names|portchip|portmap|za_dat)\.json$/.test(node.text))) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      addressHits.push(`${rel}:${line + 1}: ${node.getText(source)}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
if (addressHits.length) {
  console.error("[check_arch] FAILED (gameplay address access or obsolete layout):\n" + addressHits.join("\n"));
  process.exit(1);
}
for(const file of allSrcFiles){
  const source=fs.readFileSync(file,"utf8");
  if(/\bSTORY_LANES\b|\bsetStoryValue\b/.test(source))throw Error("Packed story field access in "+path.relative(SRC_ROOT,file));
}
const storyAccess=fs.readFileSync(path.join(SRC_ROOT,"game/story/adapter.ts"),"utf8");
if(/^\s*(?:private\s+)?(?:advance|readByte|writeByte|readNumber)\s*\(/m.test(storyAccess))throw Error("Packed traversal in runtime story adapter");
console.log(`[check_arch] OK (${files.length} core files checked, ${allSrcFiles.length} total files, 0 forbidden address accesses)`);

// The game has exactly one save codec and one storage layer. The original byte
// fixture projection is allowed only in offline tools, never in the runtime.
const saveDir = fs.readdirSync(path.join(SRC_ROOT, "save")).sort();
if (JSON.stringify(saveDir) !== JSON.stringify(["format.ts", "store.ts"])) throw Error("Unexpected runtime save compatibility module");
for (const file of allSrcFiles) {
  const source = fs.readFileSync(file, "utf8");
  if (/uw2-save-v[123]\b|uw2-world-[1234]\b|uw2\.saves\.v[123]\b|previous_remake|scriptWorkspace|statePatch|gaidenExtHex|importStoryReference/.test(source)) throw Error("Obsolete save format in " + path.relative(SRC_ROOT, file));
}
console.log("[check_save] OK (one named save format, no historical migration or address projection)");

// Runtime data is a reviewed catalog of content, not extracted executable tables.
// Adding an asset requires an explicit catalog entry and a semantic format.
const dataCatalog = {
  data: {
    "ending_scripts.json": "uw2-ending-scripts-v2",
    "mapnodes.json": "uw2-mapnodes-v2",
    "monster.json": "uw2-sea-encounters-v2",
    "port_layouts.json": "uw2-port-layouts-v2",
    "windcur.json": "uw2-windcur-v2",
    "world.json": "uw2-world-seed-v2",
    "worldmap.json": "uw2-worldmap-rle-v2",
  },
  "gaiden/data": {
    "ending_data.json": "gaiden-ending-v2",
    "intro_data.json": "gaiden-intro-v2",
    "script_names.json": "gaiden-script-names-v2",
    "world_miranda.json": "uw2-gaiden-world-v3",
    "world_salvador.json": "uw2-gaiden-start-v3",
  },
};
const obsoleteDataKey = /^(?:reserved\d*|unused\w*|rawSegments|coordinateHash|hiFlag|weatherBits|reservedBits|listSelections|initialWorkBytes|scriptWorkspace(?:Overrides)?|paletteCycle|\w+Pointers)$/;
let dataCount = 0;
for (const [dir, catalog] of Object.entries(dataCatalog)) {
  const root = path.join(ROOT, "web", "assets", dir);
  const entries = fs.readdirSync(root).sort();
  const expected = Object.keys(catalog).sort();
  if (JSON.stringify(entries) !== JSON.stringify(expected)) {
    throw new Error(`[check_data] ${dir}: unexpected resource inventory: ${entries.join(", ")}`);
  }
  for (const [name, format] of Object.entries(catalog)) {
    const doc = JSON.parse(fs.readFileSync(path.join(root, name), "utf8"));
    if (doc.format !== format) throw new Error(`[check_data] ${dir}/${name}: expected ${format}`);
    if (format === "uw2-world-seed-v2" && Object.hasOwn(doc, "runtime")) throw new Error("[check_data] 初始世界不得保存重复的运行时默认状态");
    function inspect(value, location) {
      if (value === null || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (obsoleteDataKey.test(key)) throw new Error(`[check_data] ${location}.${key}: obsolete layout field`);
        inspect(child, `${location}.${key}`);
      }
    }
    inspect(doc, `${dir}/${name}`);
    dataCount++;
  }
}
console.log(`[check_data] OK (${dataCount} reviewed runtime resources, no obsolete layout fields)`);

// The shipped scenario tree is hand-maintained JSON in the runtime format (story_doc_tests.mjs checks names and fields).
const schemaSource = fs.readFileSync(path.join(SRC_ROOT, "game", "story", "schema.ts"), "utf8");
const stepSchema = schemaSource.split(/export type StoryStep(?:<[^>]+>)? =/)[1].split("export interface StoryTrigger")[0];
const storyOps = new Set([...stepSchema.matchAll(/readonly op: "([^"]+)"/g)].map(m => m[1]));
let storyCount = 0, storyNodes = 0;
for (const [folder, count] of [["scenario", 7], ["gaiden/scenario", 3]]) {
  const dir = path.join(ROOT, "web", "assets", folder);
  const actual = fs.readdirSync(dir).sort();
  const expected = Array.from({length: count}, (_, i) => "story" + i + ".json");
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error("Unexpected runtime story files: " + folder);
  for (const name of actual) {
    const story = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    if (story.format !== "uw2-story-v3" || !Array.isArray(story.chapters)) throw Error("Unsupported story format: " + name);
    function inspect(value) {
      if (typeof value === "string" && (/^\*?v\d+$|^sys#\d+$/.test(value))) throw Error("Raw operand: "+value);
      if (value === null || typeof value !== "object") return;
      if (typeof value.op === "string") {
        if (!storyOps.has(value.op)) throw Error("Unsupported runtime story operation: " + value.op);
        storyNodes++;
      }
      for (const [key, child] of Object.entries(value)) {
        if (["size","ptrLoad","when","var","varGoods","varAmount","faceVar","selectedProperty","selectedValue","memberAfter","replaceLow","lowPart","part","msg","encoding","nodes","blocks"].includes(key)) throw Error("Raw story field: "+key);
        inspect(child);
      }
    }
    inspect(story.chapters);
    storyCount++;
  }
}
console.log(`[check_story] OK (${storyCount} story files, ${storyNodes} instructions)`);
