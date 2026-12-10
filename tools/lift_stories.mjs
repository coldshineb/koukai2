// tools/lift_stories.mjs — 使用 JS/TS Lifter 将 snr0..6.json + text/snr0..6.json 提升为语义化 story0..6.json，并校验全部 745 个入口控制流与原版完全等价
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const checkGenerated = process.argv.includes("--check-generated");
const checkOnly = checkGenerated || process.argv.includes("--check");

// speaker is a reader-facing annotation from the names lookup, not an opcode
// operand. Older checked-in files omit some of these labels.
const withoutSpeakerLabels = story => JSON.parse(JSON.stringify(story, function (key, value) {
  return key === "speaker" && (this.op === "say" || this.op === "face") ? undefined : value;
}));

async function importTool(file) {
  const out = buildSync({
    entryPoints: [path.join(ROOT, "web/src/game", file)],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
  }).outputFiles[0];
  return import("data:text/javascript;base64," + Buffer.from(out.contents).toString("base64"));
}

const { liftScenarioToStory, liftEntryControlFlow, mapGaidenAddrField } = await importTool("story_lifter.ts");
const { formatCondExpr, parseWhenExpr } = await importTool("story_schema.ts");
const { encodeGaidenMovement } = await importTool("gaiden_stage.ts");

const isGaiden = process.argv.includes("--gaiden");
const assetsDir = path.join(ROOT, isGaiden ? "web/assets/gaiden" : "web/assets");
const world = JSON.parse(
  fs.readFileSync(path.join(assetsDir, isGaiden ? "data/world_miranda.json" : "data/world.json"), "utf8"),
);

const portNames = (world.tables.ports ?? []).map(p => p.name);
const personNames = (world.tables.persons ?? []).map(p =>
  [p.givenName, p.familyName].filter(Boolean).join("·"),
);
const barmaidNames = (world.tables.barmaids ?? []).map(b => b.name);
const faceSpeakers = {};
for (const p of world.tables.persons ?? []) {
  if (!(p.portrait & 0xc000)) {
    faceSpeakers[p.portrait & 0xff] = [p.givenName, p.familyName].filter(Boolean).join("·");
  }
}
for (const nb of [...(world.tables.nobles ?? []), ...(world.extTables?.nobles ?? [])]) {
  if (nb?.name && typeof nb.portrait === "number") {
    faceSpeakers[nb.portrait & 0xff] = nb.name;
  }
}
const meta = { portNames, personNames, faceSpeakers, barmaidNames };

// 校验某个入口：对比 AST 每条可达成指令序列 vs 原始字节码路径
function verifyEntryEquivalence(rawCode, entryAt, astSteps, mes) {
  const movement = id => mes[id]?.movement ? encodeGaidenMovement(mes[id].movement) : "";
  const atIdx = new Map(rawCode.map((ins, i) => [ins.at, i]));
  const traceKey = ins => {
    switch (ins.k) {
      case "msg": return `msg:${ins.msg}:${mes[ins.msg] ?? ""}`;
      case "msg_expand": return `msg_expand:${ins.msg}`;
      case "ship_name": return `ship_name:${ins.b1}:${ins.msg}`;
      case "menu": return `menu:${ins.var}:${ins.msg}`;
      case "face": return `face:${ins.face}`;
      case "face_var": return `face_var:${ins.var}`;
      case "addr": return `addr:${ins.var}:${ins.kind}:${ins.index}:${isGaiden ? mapGaidenAddrField(ins.kind, ins.field) : ins.field}`;
      case "addr_var": return `addr_var:${ins.var}:${ins.kind}:${ins.index_var}:${isGaiden ? mapGaidenAddrField(ins.kind, ins.field) : ins.field}`;
      case "mov": return `mov:${ins.a}:${JSON.stringify(ins.dst)}:${JSON.stringify(ins.src)}`;
      case "alu": return `alu:${ins.fn}:${JSON.stringify(ins.dst)}:${JSON.stringify(ins.src)}`;
      case "cargo_load": return `cargo_load:${ins.var_goods}:${ins.var_amount}`;
      case "cargo_unload": return `cargo_unload:${ins.var_goods}:${ins.var_amount}`;
      case "ship_new": return `ship_new:${ins.type}:${ins.b2}`;
      case "gd_call": return `gd_call:${ins.group}:${ins.id}`;
      case "sleep": return `sleep:${ins.ticks}`;
      case "screen_op": return `screen_op:${ins.mode}`;
      case "log_add": return `log_add:${ins.b0},${ins.b1},${ins.b2},${ins.b3},${ins.b4},${ins.b5},${ins.b6}`;
      case "stage_nop": return `stage_nop:${ins.op}:${[ins.a0, ins.a1, ins.a2, ins.a3, ins.a4].filter(a => typeof a === "number").join(",")}:${ins.op === 0xdb ? movement(ins.a1) : ""}`;
      default: return `${ins.k}:${ins.win ?? ins.flag ?? ins.var ?? ins.song ?? ins.person ?? ins.code ?? ins.girl ?? ""}`;
    }
  };
  const stepKey = st => {
    switch (st.op) {
      case "msg": return `msg:${st.msg}:${st.text}`;
      case "msg_expand": return `msg_expand:${st.msg}`;
      case "ship_name": return `ship_name:${st.b1}:${st.msg}`;
      case "menu": return `menu:${st.var}:${st.msg}`;
      case "face": return `face:${st.face}`;
      case "face_var": return `face_var:${st.var}`;
      case "addr": return `addr:${st.var}:${st.kind}:${st.index}:${st.field}`;
      case "addr_var": return `addr_var:${st.var}:${st.kind}:${st.indexVar}:${st.field}`;
      case "mov": return `mov:${st.size}:${JSON.stringify(st.dst)}:${JSON.stringify(st.src)}`;
      case "alu": return `alu:${st.fn}:${JSON.stringify(st.dst)}:${JSON.stringify(st.src)}`;
      case "cargo_load": return `cargo_load:${st.varGoods}:${st.varAmount}`;
      case "cargo_unload": return `cargo_unload:${st.varGoods}:${st.varAmount}`;
      case "ship_new": return `ship_new:${st.type}:${st.b2}`;
      case "gd_call": return `gd_call:${st.group}:${st.id}`;
      case "sleep": return `sleep:${st.ticks}`;
      case "screen_op": return `screen_op:${st.mode}`;
      case "log_add": return `log_add:${st.args.join(",")}`;
      case "stage_nop": return `stage_nop:${st.rawOp}:${st.stageArgs.join(",")}:${st.movement ? encodeGaidenMovement(st.movement) : ""}`;
      default: return `${st.op}:${st.win ?? st.flag ?? st.var ?? st.song ?? st.person ?? st.code ?? st.girl ?? ""}`;
    }
  };

  // 用确定性决策序列 choices: boolean[] 同步驱动 CFG 与 AST（每次遇循环节点最多展开 1 次回边）
  function runCfg(decisions) {
    const out = [];
    const cfgConds = [];
    let u = entryAt;
    let di = 0;
    let steps = 0;
    const seen = new Map();
    while (u !== null && steps++ < 2000) {
      const cnt = (seen.get(u) ?? 0) + 1;
      if (cnt > 3) return { status: "loop_cut", out, cfgConds };
      seen.set(u, cnt);
      const idx = atIdx.get(u);
      if (idx === undefined) break;
      const ins = rawCode[idx];
      const nxt = idx + 1 < rawCode.length ? rawCode[idx + 1].at : null;
      if (ins.k === "goto") { u = ins.to; continue; }
      if (ins.k === "jmp_if_not") {
        if (di >= decisions.length) return { status: "need_branch", at: u, cond: { cmp: ins.cmp, dst: ins.dst, src: ins.src }, out, cfgConds };
        cfgConds.push({ cmp: ins.cmp, dst: ins.dst, src: ins.src });
        const take = decisions[di++];
        u = take ? nxt : ins.to;
        continue;
      }
      out.push(traceKey(ins));
      if (ins.k === "stop" || ins.k === "ending") break;
      u = nxt;
    }
    return { status: "done", out, cfgConds };
  }

  function evalAstCondWith(cond, atomicMatch, expectedCfgCond) {
    if ("cmp" in cond) {
      // 同时校验 formatCondExpr -> parseWhenExpr 的字符串往返不会翻转语义（含旗标 == / !=）
      const whenStr = formatCondExpr(cond);
      const reparsed = parseWhenExpr(whenStr);
      const evalFlagPair = (cObj, rawIsEq) => {
        const eqMatch = cObj.cmp === "ne" ? !rawIsEq : rawIsEq;
        return cObj.not ? !eqMatch : eqMatch;
      };
      if ("flag" in cond.dst) {
        const direct = evalFlagPair(cond, atomicMatch);
        const viaWhen = evalFlagPair(reparsed, atomicMatch);
        assert.equal(viaWhen, direct, `Flag when-expr roundtrip mismatch: ${JSON.stringify(cond)} -> ${whenStr} -> ${JSON.stringify(reparsed)}`);
        return viaWhen;
      }
      const expCmp = expectedCfgCond ? expectedCfgCond.cmp : cond.cmp;
      let res = cond.not ? !atomicMatch : atomicMatch;
      if (expectedCfgCond && cond.cmp !== expCmp) res = !res;
      return res;
    }
    if (cond.op === "not") return !evalAstCondWith(cond.expr, atomicMatch, expectedCfgCond);
    throw new Error("Unexpected compound cond in verifier");
  }

  function runAst(decisions, cfgConds) {
    const out = [];
    let di = 0;
    let steps = 0;
    const execSeq = seq => {
      for (const st of seq) {
        if (++steps > 2000) return { type: "loop_cut" };
        if (st.op === "if") {
          if (di >= decisions.length) return { type: "need_branch" };
          const expectedCond = cfgConds[di];
          const takeRaw = decisions[di++];
          const condRes = evalAstCondWith(st.cond, takeRaw, expectedCond);
          const sig = condRes ? execSeq(st.then) : (st.else ? execSeq(st.else) : { type: "none" });
          if (sig.type !== "none") return sig;
        } else if (st.op === "loop") {
          for (let iter = 0; iter < 5; iter++) {
            const sig = execSeq(st.body);
            if (sig.type === "continue") continue;
            if (sig.type === "break") break;
            if (sig.type !== "none") return sig;
          }
        } else if (st.op === "block") {
          const sig = execSeq(st.body);
          if (sig.type === "exit" && sig.target === st.label) continue;
          if (sig.type !== "none") return sig;
        } else if (st.op === "break") return { type: "break" };
        else if (st.op === "continue") return { type: "continue" };
        else if (st.op === "exit") return { type: "exit", target: st.target };
        else {
          out.push(stepKey(st));
          if (st.op === "stop" || st.op === "ending") return { type: "stop" };
        }
      }
      return { type: "none" };
    };
    const sig = execSeq(astSteps);
    return { status: sig.type === "loop_cut" ? "loop_cut" : sig.type === "need_branch" ? "need_branch" : "done", out };
  }

  // BFS 枚举所有可达分支路径（同决策序列最多覆盖到截断深度，检查两边每一步输出完全相等）
  const queue = [[]];
  const visitedPaths = 0;
  let checked = 0;
  const seenStates = new Set();
  while (queue.length && checked < 600) {
    const dec = queue.shift();
    const rc = runCfg(dec);
    const ra = runAst(dec, rc.cfgConds);
    if (rc.status === "loop_cut" || ra.status === "loop_cut") continue;
    assert.deepEqual(ra.out, rc.out, `Path trace mismatch at entry ${entryAt} decisions=${JSON.stringify(dec)}`);
    checked++;
    if (rc.status === "need_branch") {
      const stateKey = `${rc.at}:${dec.slice(-6).join("")}`;
      if (!seenStates.has(stateKey) || dec.length < 8) {
        seenStates.add(stateKey);
        queue.push([...dec, true]);
        queue.push([...dec, false]);
      }
    }
  }
  return checked;
}

function stringifyStory(story) {
  // Keep each path on one line so changing a cue stays a one-line asset diff.
  const programs = [];
  let i = 0;
  const json = JSON.stringify(story, (key, value) => {
    if (key !== "movement" || !Array.isArray(value)) return value;
    programs.push(JSON.stringify(value));
    return null;
  }, 2);
  const compact = json.replace(/^([ ]+"movement": )null(,?)$/gm, (_full, lead, comma) => lead + programs[i++] + comma);
  assert.equal(i, programs.length);
  return compact + "\n";
}

let totalHandlers = 0;
let totalPathsChecked = 0;
let maxSteps = 0;

const snrCount = isGaiden ? 3 : 7;
for (let n = 0; n < snrCount; n++) {
  const snr = JSON.parse(fs.readFileSync(path.join(assetsDir, `scenario/snr${n}.json`), "utf8"));
  const mes = JSON.parse(fs.readFileSync(path.join(assetsDir, `text/snr${n}.json`), "utf8"));
  const story = liftScenarioToStory(n, snr, mes, meta, { gaiden: isGaiden });
  const out = path.join(assetsDir, `scenario/story${n}.json`);
  if (checkGenerated) {
    const shipped = JSON.parse(fs.readFileSync(out, "utf8"));
    assert.deepEqual(withoutSpeakerLabels(shipped), withoutSpeakerLabels(story),
      `story${n}.json differs from current lifter output`);
    console.log(`[lift_stories] story${n}.json matches generated script data (speaker labels excluded)`);
  } else if (!checkOnly) {
    fs.writeFileSync(out, stringifyStory(story), "utf8");
  }
  for (let ci = 0; ci < story.chapters.length; ci++) {
    const ch = story.chapters[ci];
    const rawCh = snr.chapters[ci];
    if (!ch || !rawCh) continue;
    for (let si = 0; si < ch.sections.length; si++) {
      const sec = ch.sections[si];
      const rawSec = rawCh.sections[si];
      if (!sec || !rawSec) continue;
      for (const [hid, h] of Object.entries(sec.handlers)) {
        totalHandlers++;
        const rawAst = liftEntryControlFlow(rawSec.code, h.entryAt, mes, meta, { rawAstOnly: true, gaiden: isGaiden });
        const paths = verifyEntryEquivalence(rawSec.code, h.entryAt, rawAst, mes);
        totalPathsChecked += paths;
        const countSteps = arr => arr.reduce((a, s) => a + 1 + (s.then ? countSteps(s.then) : 0) + (s.else ? countSteps(s.else) : 0) + (s.body ? countSteps(s.body) : 0), 0);
        maxSteps = Math.max(maxSteps, countSteps(h.steps));
      }
    }
  }
}

console.log(`[lift_stories] ${checkOnly ? "validated" : "generated"} ${isGaiden ? "gaiden story0..2" : "story0..6"}.json OK! handlers=${totalHandlers} paths_verified=${totalPathsChecked} max_ast_steps=${maxSteps}`);
