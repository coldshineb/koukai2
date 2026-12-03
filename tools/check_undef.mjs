// Static check for both TypeScript (.ts) and JavaScript (.js) sources:
// - All .ts files: full TypeScript type checking (equivalent to `tsc --noEmit`).
// - All .js files: syntax errors + missing imports / undeclared identifiers /
//   invalid module imports / const reassignments / duplicate declarations.
// Runs before `vite build` so missing-import bugs cannot slip into builds.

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

const parsed = ts.parseJsonConfigFileContent(
  readResult.config,
  ts.sys,
  ROOT,
  { noEmit: true, checkJs: true },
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

const jsCount = parsed.fileNames.filter(f => /\.[cm]?js$/i.test(f)).length;
const tsCount = parsed.fileNames.length - jsCount;
console.log(`[check_undef] OK (${tsCount} .ts + ${jsCount} .js checked, 0 errors)`);
