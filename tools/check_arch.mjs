// Static architecture boundary gate for UW2 Remake core layers:
// Enforces that scenes/, game/, model/, and domain/ stay free of
// DOM/modern-renderer branching, forbidden UI/renderer imports, and raw DOM globals.
// (The DOS UI layer ui/dos/ has been removed; the legacy DOS build lives on the `legacy` branch.)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_ROOT = path.join(ROOT, "web", "src");

const CORE_DIRS = ["scenes", "game", "model", "domain"];

const FORBIDDEN_SYMBOL_RE = /\b(hasDom|wideRenderer|_battleHudActive|_duelHudActive|wideOverlays|wideDialog|isModern|isWideActive|isBattleHudActive|isDuelHudActive)\b/;

const FORBIDDEN_IMPORT_PREFIXES = [
  "renderer/",
  "ui/modern/",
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

console.log(`[check_arch] OK (${files.length} core files checked, ${allSrcFiles.length} total files free of hasDom)`);
