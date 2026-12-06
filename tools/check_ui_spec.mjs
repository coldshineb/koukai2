// Static UI Specification gate for UW2 Remake (enforces docs/UI_SPEC.md rules):
// 1. No `accent-color` anywhere in web/src/ui/
// 2. No `pushKey(0, 0)` anywhere in web/src/ui/
// 3. No inline button padding/height/fontSize overrides in web/src/ui/**/*.ts
// 4. Every `.type = "range"` input in web/src/ui/**/*.ts assigns `uw2-slider` nearby

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const UI_ROOT = path.join(ROOT, "web", "src", "ui");

const BTN_EXEMPT = new Set(["ui/modern/gaiden_intro_player.ts"]);
const BTN_STYLE_PROP_RE = /\b[A-Za-z0-9_]*[Bb]tn[A-Za-z0-9_]*\.style\.(padding|height|fontSize)\b/;
const BTN_CSSTEXT_RE = /\b[A-Za-z0-9_]*[Bb]tn[A-Za-z0-9_]*\.style\.cssText\s*=\s*(.+)$/;
const CSSTEXT_FORBIDDEN_SIZE_RE = /(?:["'`\s;])(?:padding|height|font-size)\s*:/i;

function walk(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, exts));
    else if (exts.some(ext => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const cssFiles = walk(UI_ROOT, [".css"]);
const tsFiles = walk(UI_ROOT, [".ts"]);
const violations = [];

for (const fullPath of [...cssFiles, ...tsFiles]) {
  const rel = path.relative(path.join(ROOT, "web", "src"), fullPath).replace(/\\/g, "/");
  const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const codeOnly = fullPath.endsWith(".css") ? lines[i] : lines[i].replace(/\/\/.*$/, "");

    if (/\baccent-color\b/i.test(codeOnly)) {
      violations.push(`${rel}:${lineNo} forbidden 'accent-color' (all sliders must use theme.css custom styles)`);
    }
    if (/\bpushKey\s*\(\s*0\s*,\s*0\s*\)/.test(codeOnly)) {
      violations.push(`${rel}:${lineNo} forbidden 'pushKey(0, 0)' in UI layer (causes spurious 0xFF click events)`);
    }

    if (fullPath.endsWith(".ts") && !BTN_EXEMPT.has(rel)) {
      const propMatch = codeOnly.match(BTN_STYLE_PROP_RE);
      if (propMatch) {
        violations.push(`${rel}:${lineNo} forbidden inline button style override '${propMatch[0]}' (use UI_SPEC classes)`);
      }
      const cssMatch = codeOnly.match(BTN_CSSTEXT_RE);
      if (cssMatch && CSSTEXT_FORBIDDEN_SIZE_RE.test(cssMatch[1])) {
        violations.push(`${rel}:${lineNo} forbidden inline button cssText sizing (use UI_SPEC classes)`);
      }
    }
  }

  if (fullPath.endsWith(".ts")) {
    for (let i = 0; i < lines.length; i++) {
      const codeOnly = lines[i].replace(/\/\/.*$/, "");
      if (!/\.type\s*=\s*["']range["']/.test(codeOnly)) continue;
      const start = Math.max(0, i - 4);
      const end = Math.min(lines.length - 1, i + 4);
      const windowText = lines.slice(start, end + 1).join("\n");
      if (!/\buw2-slider\b/.test(windowText)) {
        violations.push(`${rel}:${i + 1} range input missing required 'uw2-slider' class within ±4 lines`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`[check_ui_spec] FAILED (${violations.length} violation(s)):`);
  for (const v of violations) console.error("  " + v);
  process.exit(1);
}

console.log(`[check_ui_spec] OK (${tsFiles.length} .ts + ${cssFiles.length} .css checked, 0 violations)`);
