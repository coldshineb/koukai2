// Static check for both TypeScript (.ts) and JavaScript (.js) sources:
// - All .ts files: full TypeScript type checking (equivalent to `tsc --noEmit`).
// - All .js files: syntax errors + missing imports / undeclared identifiers /
//   invalid module imports / const reassignments / duplicate declarations.
// Runs before `vite build` so missing-import bugs cannot slip into builds.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSCONFIG_PATH = path.join(ROOT, "tsconfig.json");

// High-signal semantic diagnostic codes enforced on .js files.
const JS_ENFORCED_CODES = new Set([
  1117,  // An object literal cannot have multiple properties with the same name
  2300,  // Duplicate identifier
  2304,  // Cannot find name '...'
  2305,  // Module '...' has no exported member '...'
  2306,  // File '...' is not a module
  2307,  // Cannot find module '...'
  2448,  // Block-scoped variable used before its declaration
  2451,  // Cannot redeclare block-scoped variable
  2503,  // Cannot find namespace '...'
  2552,  // Cannot find name '...'. Did you mean '...'?
  2588,  // Cannot assign to '...' because it is a constant
  2613,  // Module '...' has no default export
  2614,  // Module '...' has no exported member (default vs named mismatch)
  2662,  // Cannot find name '...'. Did you mean the static member '...'?
  2663,  // Cannot find name '...'. Did you mean the instance member 'this....'?
  2724,  // Module '...' has no exported member named '...'. Did you mean '...'?
  18004, // No value exists in scope for the shorthand property '...'
]);

// AudioWorklet runtime globals (only valid inside the AudioWorklet processor file).
const ALLOWED_WORKLET_GLOBALS = new Map([
  [
    "web/src/core/sfx_worklet.js",
    new Set(["AudioWorkletProcessor", "sampleRate", "registerProcessor"]),
  ],
]);

function relPath(fileName) {
  return path.relative(ROOT, fileName).replace(/\\/g, "/");
}

function isAllowedWorkletGlobal(diag) {
  if (diag.code !== 2304 || !diag.file) return false;
  const allowed = ALLOWED_WORKLET_GLOBALS.get(relPath(diag.file.fileName));
  if (!allowed) return false;
  const msg = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
  const m = msg.match(/^Cannot find name '([^']+)'\.$/);
  return !!(m && allowed.has(m[1]));
}

function formatDiagnostic(diag) {
  const msg = ts.flattenDiagnosticMessageText(diag.messageText, "\n");
  if (!diag.file || diag.start === undefined) {
    return `error TS${diag.code}: ${msg}`;
  }
  const { line, character } = diag.file.getLineAndCharacterOfPosition(diag.start);
  return `${relPath(diag.file.fileName)}(${line + 1},${character + 1}): error TS${diag.code}: ${msg}`;
}

const readResult = ts.readConfigFile(TSCONFIG_PATH, ts.sys.readFile);
if (readResult.error) {
  console.error(formatDiagnostic(readResult.error));
  process.exit(1);
}

const SRC_DIR = path.join(ROOT, "web", "src");
function findResidualJs(dir) {
  const hits = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) hits.push(...findResidualJs(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) hits.push(path.relative(ROOT, full));
  }
  return hits;
}
const residualJs = findResidualJs(SRC_DIR);
if (residualJs.length > 0) {
  console.error(`[check_undef] Residual .js files found under web/src:\n  ${residualJs.join("\n  ")}`);
  process.exit(1);
}

const parsed = ts.parseJsonConfigFileContent(
  readResult.config,
  ts.sys,
  ROOT,
  { noEmit: true },
  TSCONFIG_PATH,
);
if (parsed.errors.length > 0) {
  for (const d of parsed.errors) console.error(formatDiagnostic(d));
  process.exit(1);
}

const program = ts.createProgram({
  rootNames: parsed.fileNames,
  options: parsed.options,
});

const diagnostics = [
  ...program.getOptionsDiagnostics(),
  ...program.getGlobalDiagnostics(),
];

for (const sf of program.getSourceFiles()) {
  if (sf.isDeclarationFile || /[\\/]node_modules[\\/]/.test(sf.fileName)) continue;
  diagnostics.push(...program.getSyntacticDiagnostics(sf));
  const isJs = /\.[cm]?js$/i.test(sf.fileName);
  for (const d of program.getSemanticDiagnostics(sf)) {
    if (!isJs) {
      diagnostics.push(d);
    } else if (JS_ENFORCED_CODES.has(d.code) && !isAllowedWorkletGlobal(d)) {
      diagnostics.push(d);
    }
  }
}

const errors = diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error);
if (errors.length > 0) {
  for (const d of errors) console.error(formatDiagnostic(d));
  console.error(`\n[check_undef] Found ${errors.length} error(s).`);
  process.exit(1);
}

// Verify JS class `this.<method>()` calls and Buildings/Commands cross-file dynamic calls
// so dead-code cleanups cannot delete methods still called elsewhere.
const BLD_MIXIN_CLASSES = new Set([
  "Buildings",
  "TavernMixin",
  "WharfMixin",
  "ShipyardMixin",
  "ChurchInnFortuneMixin",
]);

function checkJsClassAndMixinCalls(prog) {
  const classRecords = [];
  const membersByClass = new Map();
  const addMember = (cname, name) => {
    let set = membersByClass.get(cname);
    if (!set) { set = new Set(); membersByClass.set(cname, set); }
    set.add(name);
  };

  for (const sf of prog.getSourceFiles()) {
    if (sf.isDeclarationFile || /[\\/]node_modules[\\/]/.test(sf.fileName)) continue;
    const rel = relPath(sf.fileName);
    if (!rel.startsWith("web/src/")) continue;

    function collectClasses(node) {
      if (ts.isClassDeclaration(node) && node.name) {
        const cname = node.name.text;
        let superName = null;
        if (node.heritageClauses) {
          for (const hc of node.heritageClauses) {
            if (hc.token === ts.SyntaxKind.ExtendsKeyword && hc.types.length === 1) {
              superName = hc.types[0].expression.getText(sf);
            }
          }
        }
        classRecords.push({ sf, rel, node, cname, superName });
        for (const m of node.members) {
          if (
            (ts.isMethodDeclaration(m) || ts.isGetAccessor(m) || ts.isSetAccessor(m) || ts.isPropertyDeclaration(m)) &&
            m.name &&
            (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name))
          ) {
            addMember(cname, m.name.text);
          }
        }
        // Also collect `this.foo = ...` assignments within class methods/constructor
        function collectThisAssign(n) {
          if (n !== node && (ts.isClassDeclaration(n) || ts.isClassExpression(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n))) return;
          if (
            ts.isBinaryExpression(n) &&
            n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isPropertyAccessExpression(n.left) &&
            n.left.expression.kind === ts.SyntaxKind.ThisKeyword
          ) {
            addMember(cname, n.left.name.text);
          }
          ts.forEachChild(n, collectThisAssign);
        }
        ts.forEachChild(node, collectThisAssign);
      }
      ts.forEachChild(node, collectClasses);
    }
    collectClasses(sf);
  }

  // Merge Buildings + all Buildings mixins into one shared capability set
  const buildingsMembers = new Set();
  for (const mc of BLD_MIXIN_CLASSES) {
    for (const k of membersByClass.get(mc) ?? []) buildingsMembers.add(k);
  }

  const resolveClassMembers = (cname, seen = new Set()) => {
    if (seen.has(cname)) return new Set();
    seen.add(cname);
    if (BLD_MIXIN_CLASSES.has(cname)) return buildingsMembers;
    const out = new Set(membersByClass.get(cname) ?? []);
    const rec = classRecords.find(r => r.cname === cname);
    if (rec?.superName && membersByClass.has(rec.superName)) {
      for (const k of resolveClassMembers(rec.superName, seen)) out.add(k);
    }
    return out;
  };

  const callErrors = [];
  const report = (sf, pos, msg) => {
    const { line, character } = sf.getLineAndCharacterOfPosition(pos);
    callErrors.push(`${relPath(sf.fileName)}(${line + 1},${character + 1}): error JSMIXIN: ${msg}`);
  };

  // 1. Verify `this.<method>()` inside all JS classes under web/src/
  for (const rec of classRecords) {
    if (!/\.[cm]?js$/i.test(rec.rel)) continue;
    if (rec.superName && !membersByClass.has(rec.superName)) continue; // external superclass (Error / AudioWorkletProcessor)
    const avail = resolveClassMembers(rec.cname);

    function checkThisCalls(n) {
      if (n !== rec.node && (ts.isClassDeclaration(n) || ts.isClassExpression(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n))) {
        return;
      }
      if (
        ts.isCallExpression(n) &&
        !n.questionDotToken &&
        ts.isPropertyAccessExpression(n.expression) &&
        !n.expression.questionDotToken &&
        n.expression.expression.kind === ts.SyntaxKind.ThisKeyword
      ) {
        const mname = n.expression.name.text;
        if (!avail.has(mname)) {
          report(rec.sf, n.expression.name.getStart(rec.sf), `Method 'this.${mname}()' does not exist on JS class '${rec.cname}'.`);
        }
      }
      ts.forEachChild(n, checkThisCalls);
    }
    ts.forEachChild(rec.node, checkThisCalls);
  }

  // 2. Verify cross-file `Buildings` (`b`) and `Commands` (`cm`/`cmd`) calls
  // Only inspect scene/UI contexts where `this.b` / `sea.b` / `b` refers to `Buildings`,
  // avoiding false positives on `GameState.b` / `SaveFile.b` (`Uint8Array` buffers).
  const SCENES_WITH_BUILDINGS = new Set([
    "SeaScene", "PortScene", "Commands", "Land", "NavalBattle", "Duel",
    ...BLD_MIXIN_CLASSES,
  ]);
  const commandsMembers = resolveClassMembers("Commands");

  const isBuildingsAliasDecl = (init) => {
    if (!init || !ts.isPropertyAccessExpression(init) || init.questionDotToken || init.name.text !== "b") return false;
    const base = init.expression;
    if (base.kind === ts.SyntaxKind.ThisKeyword) return true;
    if (ts.isIdentifier(base) && (base.text === "sea" || base.text === "scene")) return true;
    if (ts.isPropertyAccessExpression(base) && base.expression.kind === ts.SyntaxKind.ThisKeyword && (base.name.text === "sea" || base.name.text === "scene" || base.name.text === "p")) return true;
    return false;
  };

  for (const sf of prog.getSourceFiles()) {
    if (sf.isDeclarationFile || /[\\/]node_modules[\\/]/.test(sf.fileName)) continue;
    const rel = relPath(sf.fileName);
    if (!rel.startsWith("web/src/")) continue;

    function scanCrossCalls(n, curClass, bAliases) {
      let nextClass = curClass;
      if (ts.isClassDeclaration(n) && n.name) nextClass = n.name.text;

      // Track block/function aliases like `const b = this.sea.b` or UI workbench param `b` in ui/buildings/*.ts
      let nextAliases = bAliases;
      if (ts.isBlock(n) || ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n)) {
        const added = new Set(bAliases);
        if (
          rel.startsWith("web/src/ui/buildings/") &&
          !ts.isBlock(n) &&
          n.parameters.some(p => ts.isIdentifier(p.name) && p.name.text === "b")
        ) {
          added.add("b");
        }
        const stmts = ts.isBlock(n) ? n.statements : [];
        for (const st of stmts) {
          if (!ts.isVariableStatement(st)) continue;
          for (const d of st.declarationList.declarations) {
            if (ts.isIdentifier(d.name) && isBuildingsAliasDecl(d.initializer) && (!nextClass || SCENES_WITH_BUILDINGS.has(nextClass))) {
              added.add(d.name.text);
            }
          }
        }
        nextAliases = added;
      }

      if (ts.isCallExpression(n) && !n.questionDotToken && ts.isPropertyAccessExpression(n.expression) && !n.expression.questionDotToken) {
        const target = n.expression.expression;
        const mname = n.expression.name.text;
        if (ts.isIdentifier(target) && nextAliases.has(target.text) && !buildingsMembers.has(mname)) {
          report(sf, n.expression.name.getStart(sf), `Method '${target.text}.${mname}()' does not exist on Buildings or its mixins.`);
        } else if (ts.isPropertyAccessExpression(target) && !target.questionDotToken) {
          const prop = target.name.text;
          const isExplicitSeaB =
            (ts.isIdentifier(target.expression) && (target.expression.text === "sea" || target.expression.text === "scene")) ||
            (ts.isPropertyAccessExpression(target.expression) && target.expression.expression.kind === ts.SyntaxKind.ThisKeyword && (target.expression.name.text === "sea" || target.expression.name.text === "scene"));
          const isSceneThisB =
            target.expression.kind === ts.SyntaxKind.ThisKeyword &&
            nextClass &&
            SCENES_WITH_BUILDINGS.has(nextClass);
          if (prop === "b" && (isExplicitSeaB || isSceneThisB) && !buildingsMembers.has(mname)) {
            report(sf, n.expression.name.getStart(sf), `Method 'b.${mname}()' does not exist on Buildings or its mixins.`);
          }
          if (
            target.expression.kind === ts.SyntaxKind.ThisKeyword &&
            (prop === "cm" || prop === "cmd") &&
            commandsMembers.size > 0 &&
            !commandsMembers.has(mname)
          ) {
            report(sf, n.expression.name.getStart(sf), `Method '${prop}.${mname}()' does not exist on Commands.`);
          }
        }
      }
      ts.forEachChild(n, child => scanCrossCalls(child, nextClass, nextAliases));
    }
    scanCrossCalls(sf, null, new Set());
  }

  // 3. Verify modern UI workbench bridge property accesses (`shop.F`, `b.setPersons`, etc.)
  const WORKBENCH_BRIDGES = new Map([
    ["web/src/ui/buildings/itemshop.ts", { shop: "ItemShop", b: "Buildings" }],
    ["web/src/ui/buildings/bank.ts", { bank: "Bank", b: "Buildings" }],
    ["web/src/ui/buildings/house.ts", { house: "House", b: "Buildings" }],
    ["web/src/ui/buildings/market.ts", { market: "Market", b: "Buildings" }],
    ["web/src/ui/buildings/office.ts", { office: "Office", b: "Buildings" }],
    ["web/src/ui/buildings/palace.ts", { palace: "Palace", b: "Buildings" }],
    ["web/src/ui/buildings/gamble.ts", { gamble: "Gamble", b: "Buildings" }],
    ["web/src/ui/buildings/tavern.ts", { b: "Buildings" }],
    ["web/src/ui/buildings/wharf.ts", { b: "Buildings" }],
    ["web/src/ui/buildings/shipyard.ts", { b: "Buildings" }],
    ["web/src/ui/buildings/church_inn_fortune.ts", { b: "Buildings" }],
    ["web/src/ui/buildings/shared.ts", { b: "Buildings" }],
    ["web/src/ui/buildings/shipyard_parts.ts", { b: "Buildings" }],
  ]);

  for (const sf of prog.getSourceFiles()) {
    if (sf.isDeclarationFile || /[\\/]node_modules[\\/]/.test(sf.fileName)) continue;
    const rel = relPath(sf.fileName);
    const bridgeMap = WORKBENCH_BRIDGES.get(rel);
    if (!bridgeMap) continue;

    // Collect scratch properties explicitly assigned to bridge params in this file (e.g. `b.b2f4 = ...`).
    const assignedOnParam = new Map();
    for (const k of Object.keys(bridgeMap)) assignedOnParam.set(k, new Set());
    function collectAssigned(n) {
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(n.left) &&
        ts.isIdentifier(n.left.expression) &&
        bridgeMap[n.left.expression.text]
      ) {
        assignedOnParam.get(n.left.expression.text).add(n.left.name.text);
      }
      ts.forEachChild(n, collectAssigned);
    }
    collectAssigned(sf);

    function scanBridgeProps(n, shadowed) {
      let nextShadowed = shadowed;
      const isFn = ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n);
      if (isFn || ts.isBlock(n)) {
        const added = new Set(shadowed);
        if (isFn) {
          const isExportedTopFn = ts.isFunctionDeclaration(n) && n.parent === sf;
          for (const p of n.parameters) {
            if (ts.isIdentifier(p.name) && bridgeMap[p.name.text]) {
              if (isExportedTopFn) added.delete(p.name.text);
              else added.add(p.name.text);
            }
          }
        }
        if (ts.isBlock(n)) {
          for (const st of n.statements) {
            if (!ts.isVariableStatement(st)) continue;
            for (const d of st.declarationList.declarations) {
              if (ts.isIdentifier(d.name) && bridgeMap[d.name.text]) {
                // `const b = shop.b;` is still a Buildings bridge alias, not shadowing.
                if (d.name.text === "b" && isBuildingsAliasDecl(d.initializer)) added.delete("b");
                else added.add(d.name.text);
              }
            }
          }
        }
        nextShadowed = added;
      }

      if (
        ts.isPropertyAccessExpression(n) &&
        !n.questionDotToken &&
        ts.isIdentifier(n.expression) &&
        bridgeMap[n.expression.text] &&
        !nextShadowed.has(n.expression.text)
      ) {
        const targetName = n.expression.text;
        const clsName = bridgeMap[targetName];
        const propName = n.name.text;
        const allowed = resolveClassMembers(clsName);
        if (!allowed.has(propName) && !assignedOnParam.get(targetName).has(propName)) {
          report(sf, n.name.getStart(sf), `Property '${targetName}.${propName}' does not exist on JS class '${clsName}'.`);
        }
      }
      ts.forEachChild(n, child => scanBridgeProps(child, nextShadowed));
    }
    scanBridgeProps(sf, new Set());
  }

  if (callErrors.length > 0) {
    for (const e of callErrors) console.error(e);
    console.error(`\n[check_undef] Found ${callErrors.length} missing JS class/mixin method error(s).`);
    process.exit(1);
  }
}

checkJsClassAndMixinCalls(program);

const jsCount = parsed.fileNames.filter(f => /\.[cm]?js$/i.test(f)).length;
const tsCount = parsed.fileNames.length - jsCount;
console.log(`[check_undef] OK (${tsCount} .ts + ${jsCount} .js checked, 0 errors)`);
