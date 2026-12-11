// tools/emu/text_format_tests.mjs — 游戏文本格式化 formatGameText 与 messages.ts 的行为
// %d / %u 按原版 16 位、%ld / %lu 按 32 位；宽度按全角 2、半角 1；全部消息用典型参数展开不抛异常、不留 % 占位。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

const entry = ["text/printf", "text/messages", "text/text_out"].map(p => `export * from "./web/src/${p}.ts";`).join("\n");
const bundle = buildSync({ stdin: { contents: entry, resolveDir: process.cwd() }, write: false, bundle: true, format: "esm", platform: "node" });
const U = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const messages = JSON.parse(readFileSync("web/assets/text/message.json", "utf8"));
const f = U.formatGameText;

const CASES = [
  ["%d", [42], "42"], ["%d", [-7], "-7"], ["%d", [0x12345], "9029"], ["%d", [0xffff], "-1"],
  ["%u", [-1], "65535"], ["%ld", [0x12345678], "305419896"], ["%lu", [-1], "4294967295"],
  ["%3d", [5], "  5"], ["%05d", [-42], "-0042"], ["%-4d|", [7], "7   |"],
  ["%s", ["里斯本"], "里斯本"], ["%-8s|", ["里斯本"], "里斯本  |"], ["%8s", ["ab"], "      ab"],
  ["%.4s", ["里斯本"], "里斯"], ["%.3s", ["abcdef"], "abc"], ["%s", [5], ""], ["%s", [undefined], ""],
  ["%c", [0x41], "A"], ["%%", [], "%"], ["%x", [1], "%x"], ["%-6s%4d名", ["水手", 12], "水手    12名"],
  ["%d,%d", [1], "1,0"],
];
for (const [fmt, args, want] of CASES) assert.equal(f(fmt, args), want, `${fmt} ${JSON.stringify(args)}`);

// 全部消息 × 典型参数：展开后不留可识别的占位符
const ARGS = [[], [1234], [-7, "里斯本"], [0x12345678, 5], ["里斯本", "里斯本", 99], [65535, -1, 0], [7, 8, 9, 10, 11, 12]];
let n = 0;
for (const [i, m] of messages.entries()) {
  assert.equal(typeof m, "string", `message ${i}`);
  for (const a of ARGS) {
    assert.doesNotMatch(f(m, a), /%-?0?\d*(?:\.\d+)?l?[cdsuw]/i, `message 0x${i.toString(16)}`);
    n++;
  }
}

// messages.ts：message / printf 写到 TextOut；messageString / composeText 去控制字符与首尾空白
const out = new U.TextOut(), got = [];
out.sink = s => got.push(s);
const api = U.createMessageApi(["船长:%s\n", "共%d人"], out);
api.message(0, "约翰");
api.printf("%d金币", 30);
assert.deepEqual(got, ["船长:约翰\n", "30金币"]);
out.sink = null;
out.tap = s => got.push("tap:" + s);
api.message(1, 3);
assert.equal(got.at(-1), "tap:共3人");
assert.equal(api.messageString(0, "约翰"), "船长:约翰");
assert.equal(api.printfString(" %d\u0007 ", 5), "5");
assert.equal(api.composeText(t => { t.message(0, "A"); t.puts("B"); t.printf("%02d", 7); }), "船长:A\nB07");
assert.equal(api.messageText(9), "");
console.log(`text format: ${CASES.length} format cases, ${n} message expansions, message api ok`);
