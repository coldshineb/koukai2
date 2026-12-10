// tools/emu/text_format_tests.mjs — 现代文本格式化 formatCstrText 与旧的「截取文字主控台 con.putc」管道逐字一致
// 覆盖 MESSAGE.DAT 全部消息 × 多组典型参数（空、短整数、负数、长整数、字节串、全角数字），以及常用 printf 格式串。
// 旧管道（替换 con.putc 截取）已从生产代码删除；这里保留它的等价参考实现：逐字节过 ESC 过滤器，最后统一解码清理。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const entry = ["text/text_util", "text/printf", "text/main_text", "data/state_data"].map(p => `export * from "./web/src/${p}.ts";`).join("\n");
const bundle = buildSync({ stdin: { contents: entry, resolveDir: process.cwd() }, write: false, bundle: true, format: "esm", platform: "node" });
const U = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const json = p => JSON.parse(readFileSync("web/assets/" + p + ".json", "utf8"));
const codec = new U.TextCodec(json("font/charmap"));
const messages = json("text/message");

const legacy = (fmt, args) => {
  const raw = [];
  const con = { putc: U.createEscStripper(b => raw.push(b)) };
  U.cprintf(fmt, args, ch => con.putc(ch));
  return U.decodeCleanCstr(codec, Uint8Array.from(raw));
};
const name = codec.encode("里斯本{00}");
const ARGS = [[], [1234], [-7, name], [0x12345678, 5], [name, name, 99], [65535, -1, 0], [7, 8, 9, 10, 11, 12]];
let n = 0;
for (let i = 0; i < messages.length; i++) {
  const bytes = U.mainMessageBytes(codec, messages[i]);
  for (const a of ARGS) {
    assert.equal(U.formatCstrText(codec, bytes, a), legacy(bytes, a), `message 0x${i.toString(16)} args ${JSON.stringify(a.map(x => typeof x === "number" ? x : "bytes"))}`);
    n++;
  }
}
const FMTS = ["%d", "%3d", "%-14s|", "%05d", "%ld", "%lu", "%c", "%w", "%.3s", "%-6s%4d名", "{1B}C3%s{1B}C0 %d", "%%", "%x"];
for (const f of FMTS) {
  const fmt = codec.encode(f + "{00}");
  for (const a of [[42, name], [-123456, name], [name, 7], [0x41, 3]]) {
    assert.equal(U.formatCstrText(codec, fmt, a), legacy(fmt, a), `fmt ${f}`);
    n++;
  }
}
assert.equal(U.formatCstrText(null, codec.encode("x{00}"), []), "", "no codec -> empty, same as legacy capture");
console.log(`text format: ${n} message/format cases identical to the legacy console-capture path`);
