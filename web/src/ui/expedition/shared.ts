// ui/expedition/shared.ts — 航海统筹面板共享辅助函数与常量
import { GameConst } from "../../model/flags.ts";
import { WorldConst } from "../../model/world_helpers.ts";
import { decodeCleanCstr, toSimp } from "../text_util.ts";

export const COUNTRY_NAMES = ["葡萄牙", "西班牙", "奥斯曼帝国", "英国", "意大利", "荷兰", "无所属/海盗"];
export const ROLE_NAMES = ["提督", "船长", "助手", "会计", "水手长", "水手"];
export const RANK_NAMES = ["无爵位", "士爵", "准爵士", "爵士", "准男爵", "男爵", "子爵", "伯爵", "侯爵", "公爵"];
export const PIRATE_RANK_NAMES = ["见习海盗", "战士", "猛士", "英雄"];
export const DISC_KIND_NAMES = ["遗迹/历史", "村落/部族", "生物", "植物", "地质奇观", "海兽/传闻", "珍宝", "秘境"];

export const GOOD_CATEGORY_NAMES = [
  "食料品", "调味料", "嗜好品", "香料", "医药品",
  "织品", "贵金属", "美术品", "宝石", "武器/矿石",
];

export const ITEM_KIND_NAMES = [
  "匕首", "西洋剑", "弯刀", "军刀", "盾牌", "防具", "铠甲",
  "航海工具", "海上用品", "消耗品", "饰品", "宝物", "地图", "遗物",
];

export const WEATHER_NAMES = ["晴朗", "多云", "阴雨", "浓雾", "暴风", "暴风雨"];
export const DIR_LABELS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"];

const FALLBACK_LIQUORS = [
  "葡萄酒", "啤酒", "雪莉酒", "琴酒", "威士忌", "白兰地", "朗姆酒",
  "伏特加", "龙舌兰", "清酒", "绍兴酒", "高粱酒", "水果酒", "特产酒",
];
const FALLBACK_PRICE_REGIONS = [
  "伊比利亚", "地中海北岸", "地中海南岸", "北欧", "西非", "东非", "中东",
  "印度", "东南亚", "远东", "加勒比", "中南美", "北美",
];
const FALLBACK_REGION_GROUPS = [
  "伊比利亚", "北欧", "地中海", "非洲", "印度", "东南亚", "远东", "新大陆",
];

function capPlainMsg(ctx: any, msgId: number): string {
  if (!ctx?.message || !ctx?.capture) return "";
  try {
    const raw = String(ctx.capture(() => ctx.message(msgId)) ?? "");
    return toSimp(raw.replace(/\{[^}]*\}/g, "").replace(/[\r\n]+/g, " ").trim());
  } catch {
    return "";
  }
}

export function getLiquorNames(ctx: any): string[] {
  const raw: string[] = ctx?.portAssets?.data?.tavern?.liquors ?? [];
  return Array.from({ length: 14 }, (_, i) =>
    (raw[i] ? decText(ctx, expHexBytes(raw[i])) : "") || FALLBACK_LIQUORS[i] || `酒类 #${i}`,
  );
}

export function getPriceRegionNames(ctx: any): string[] {
  return Array.from({ length: 13 }, (_, i) =>
    capPlainMsg(ctx, 0x181 + i) || FALLBACK_PRICE_REGIONS[i] || `物价区 #${i}`,
  );
}

export function getRegionGroupNames(ctx: any): string[] {
  return Array.from({ length: 8 }, (_, i) =>
    capPlainMsg(ctx, 0x1d1 + i) || FALLBACK_REGION_GROUPS[i] || `海域 #${i}`,
  );
}

export function getShipTypeName(ctx: any, m: any, typeId: number): string {
  if (typeId === GameConst.EMPTY_SLOT) return "（空）";
  const slotIdx = typeId < 25 ? 40 + typeId : 65 + (typeId - 25);
  return decText(ctx, m.ship(slotIdx).nameBytes) || `船型 #${typeId}`;
}

export function formatGameClock(timeSlot: number): string {
  const t = Math.max(0, Math.min(71, timeSlot | 0));
  const hh = String(Math.floor(t / 3)).padStart(2, "0");
  const mm = String((t % 3) * 20).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function decText(ctx: any, bts: Uint8Array): string {
  if (!ctx?.codec) return "";
  return toSimp(decodeCleanCstr(ctx.codec, bts));
}

export function expHexBytes(hex: string): Uint8Array {
  const clean = String(hex ?? "").replace(/\s+/g, "");
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  return out;
}

export function getGoodsNames(ctx: any): string[] {
  const goodsRaw: string[] = ctx?.portAssets?.data?.goods ?? [];
  return Array.from({ length: 46 }, (_, i) =>
    (goodsRaw[i] ? decText(ctx, expHexBytes(goodsRaw[i])) : "") || `商品 #${i}`,
  );
}

export function getPortName(ctx: any, m: any, pid: number): string {
  if (pid === GameConst.EMPTY_SLOT) return "海上";
  if (pid < 0 || pid >= WorldConst.TOTAL_PORTS) return `未知(${pid})`;
  const nm = decText(ctx, m.port(pid).nameBytes);
  if (nm) return nm;
  return pid >= 100 ? `补给港 #${pid}` : `港口 #${pid}`;
}

export function getPersonName(ctx: any, m: any, pid: number): string {
  if (pid === GameConst.EMPTY_SLOT) return "无";
  if (pid < 0 || pid >= 120) return `人物 #${pid}`;
  const pv = m.person(pid);
  const gName = decText(ctx, pv.givenNameBytes);
  const fName = decText(ctx, pv.familyNameBytes);
  const full = `${gName}${gName && fName ? "·" : ""}${fName}`.trim();
  return full || `航海家 #${pid}`;
}

export function formatLatLon(x: number, y: number): { lat: string; lon: string; full: string } {
  const sx = ((Math.round(x) % 0x870) + 0x870) % 0x870;
  const sy = Math.round(y);
  let si = (sx + 0x7bd) % 0x870;
  let ew = "东经";
  if (si > 0x438) {
    ew = "西经";
    si = 0x870 - si;
  }
  const lonDeg = Math.round(si / 6);
  const dLat = 0x280 - sy;
  const ns = dLat >= 0 ? "北纬" : "南纬";
  const latDeg = Math.round(Math.abs(dLat) * 8 / 0x39);
  return { lat: `${ns}${latDeg}°`, lon: `${ew}${lonDeg}°`, full: `${ns}${latDeg}° ${ew}${lonDeg}°` };
}

export function syncGameVisuals(ctx: any, msg?: string): void {
  const scene = ctx?.clock?.portScene;
  if (scene) {
    if (scene.port !== GameConst.EMPTY_SLOT) scene.panels();
    else scene.seaPanel();
    if (ctx.scr) ctx.scr.dirty = true;
  }
  if (msg) ctx?.shell?.showToast?.(msg);
}

export function makeNumEditor(
  label: string,
  val: number,
  min: number,
  max: number,
  onCommit: (v: number) => void,
): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "uw2-exp-field";
  const lbl = document.createElement("label");
  lbl.textContent = label;
  const inp = document.createElement("input");
  inp.type = "number";
  inp.min = String(min);
  inp.max = String(max);
  inp.value = String(val);
  inp.className = "uw2-input uw2-num-inp";
  inp.addEventListener("change", () => {
    const num = Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)));
    inp.value = String(num);
    onCommit(num);
  });
  wrap.append(lbl, inp);
  return wrap;
}

export function makeChipRow<T extends string>(
  items: Array<[T, string]>,
  active: T,
  onPick: (val: T) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "uw2-chip-row";
  for (const [val, text] of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `uw2-cargo-chip ${val === active ? "selected" : ""}`;
    btn.textContent = text;
    btn.addEventListener("click", () => onPick(val));
    row.appendChild(btn);
  }
  return row;
}
