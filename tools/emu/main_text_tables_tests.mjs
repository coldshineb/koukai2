// 固定菜单、对话、物品与发现物文案：都是简体中文纯字符串，不含控制字符；发现物条目与剧本读到的一致。
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildSync } from "esbuild";
import { Converter } from "opencc-js/t2cn";

const js = buildSync({ stdin: { contents: [
  'export * from "./web/src/text/main_text.ts";',
  'export * from "./web/src/text/message_ids.ts";',
  'export { MenuId } from "./web/src/model/flags.ts";',
  'export { colonyEntry } from "./web/src/game/list_rows.ts";',
  'export { StoryStateAccess } from "./web/src/game/story/adapter.ts";',
  'export { storyReference } from "./web/src/model/story/fields.ts";',
].join("\n"), resolveDir: process.cwd(), loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node" }).outputFiles[0];
const M = await import("data:text/javascript;base64," + Buffer.from(js.contents).toString("base64"));
const json = file => JSON.parse(fs.readFileSync("web/assets/" + file, "utf8"));
const simplify = Converter({ from: "t", to: "cn" });
function checkText(text, { newlines = false } = {}) {
  assert.equal(typeof text, "string");
  assert.doesNotMatch(text, newlines ? /[\u0000-\u0009\u000b-\u001f\u007f]/ : /[\u0000-\u001f\u007f]/, JSON.stringify(text));
  assert.equal(simplify(text), text, "must be simplified Chinese");
}
for (const id of Object.values(M.MenuId)) assert.ok(M.MAIN_MENUS[id]?.length > 0, "menu " + id);
for (const items of Object.values(M.MAIN_MENUS)) items.forEach(s => checkText(s));
const messages = json("text/message.json");
for (const id of Object.values(M.MessageId)) assert.ok(id >= 0 && id < messages.length);
messages.forEach(m => checkText(m, { newlines: true }));
assert.equal(messages[885], "船长:%s\n");
assert.equal(messages[908], "");
for (const text of json("text/item_mes.json")) checkText(text, { newlines: true });
for (const file of ["text/colony.json", "gaiden/text/colony.json"]) {
  const colony = json(file), ctx = { portAssets: { colony }, state: { records: {}, session: {} } };
  const mem = new M.StoryStateAccess(ctx, () => {});
  for (const [i, entry] of colony.entries()) {
    const e = M.colonyEntry(ctx, i);
    const clean = s => s.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    assert.equal(e.name, clean(entry.name));
    assert.equal(e.icon, entry.icon);
    assert.equal(e.description, clean(entry.description));
    mem.colonyRead(i);
    assert.equal(mem.readString(M.storyReference("colonyText",0,"name")), e.name);
    assert.equal(mem.readString(M.storyReference("colonyText",0,"description")), e.description);
  }
}
console.log("OK   menus, all messages, item descriptions, and colony entries are plain simplified-Chinese strings");
