// run_local.js — 在本地 Node 运行资料测试 (载入 tools/work/ui_bundle.js 后执行指定的测试脚本)
// 先运行: python tools/emu/prep_local.py
// 用法: node tools/emu/run_local.js <测试.js> ["前置 JS"]
//       node tools/emu/run_local.js data_tests.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const HERE = __dirname, W = path.resolve(HERE, "..", "..", "..").replace(/\\/g, "/");
const test = process.argv[2], pre = process.argv[3] || "";
if (!test) { console.log("usage: node run_local.js <test.js> [pre-js]"); process.exit(1); }
for (const f of ["uw2_remake/tools/work/newgame.bin", "uw2_remake/tools/work/ui_bundle.js", "uw2_remake/tools/work/sea2/KOUKAI2.DAT"])
  if (!fs.existsSync(W + "/" + f)) { console.error("缺少 " + f + ", 先執行 python tools/emu/prep_local.py"); process.exit(1); }
global.session = {}; global.WORKSPACE_DIR = W; global.require = require;
const S = global.session;
const load = f => vm.runInThisContext(fs.readFileSync(f, "utf8"), { filename: f });
const t0 = Date.now();
load(W + "/uw2_remake/tools/work/ui_bundle.js");
if (pre) vm.runInThisContext("(function(S){" + pre + "})(session)");
const r = load(path.isAbsolute(test) ? test : path.join(HERE, test));
Promise.resolve(r).then(() => console.log(`[done] ${((Date.now() - t0) / 1000).toFixed(1)}s`), e => { console.error(e); process.exit(1); });
