// ui/expedition_modal/shared.ts — 远征窗口的类型、共享状态、数据访问与数值编辑器
import { GameConst, SkillFlag } from "../../model/flags.ts";
import { toS16 } from "../../model/world_helpers.ts";
import { colonyEntry } from "../../game/list_rows.ts";
import type { MainColony } from "../../text/main_text.ts";
import type { ScrollMemory } from "../modal_base.ts";
import { cleanText } from "../../text/text_util.ts";
import { NAME_CATALOG } from "../../text/name_catalog.ts";
import { UI_STR } from "../strings.ts";
import { refreshExpeditionWindow } from "./window.ts";

export type TabId = "ports" | "economy" | "villages" | "hero" | "items" | "diplomacy" | "navigators" | "ships" | "world_debug";
export type PortFilter = "all" | "normal" | "supply" | "found" | "unfound";
export type VillageFilter = "unfound_active" | "sea_found" | "known_unrep" | "supply_unfound" | "all_disc";
export type NavFilter = "party" | "free" | "admirals" | "all";
export type ShipFilter = "fleet" | "dock" | "all_slots";

interface WinState {
  root: HTMLElement | null;
  statusEl: HTMLElement | null;
  minBtn: HTMLButtonElement | null;
  tabsEl: HTMLElement | null;
  bodyEl: HTMLElement | null;
  ctx: any;
  activeTab: TabId;
  collapsed: boolean;
  portSearch: string;
  portFilter: PortFilter;
  villageSearch: string;
  villageFilter: VillageFilter;
  selectedVillageIdx: number | null;
  navSearch: string;
  navFilter: NavFilter;
  selectedPersonId: number;
  shipFilter: ShipFilter;
  selectedShipSlot: number;
  newShipType: number;
  colonyFallback: MainColony[] | null;
  loadingColony: boolean;
  posX: number | null;
  posY: number | null;
  scrollMem: ScrollMemory | null;
}

export const state: WinState = {
  root: null,
  statusEl: null,
  minBtn: null,
  tabsEl: null,
  bodyEl: null,
  ctx: null,
  activeTab: "ports",
  collapsed: false,
  portSearch: "",
  portFilter: "all",
  villageSearch: "",
  villageFilter: "unfound_active",
  selectedVillageIdx: null,
  navSearch: "",
  navFilter: "party",
  selectedPersonId: 0,
  shipFilter: "fleet",
  selectedShipSlot: 0,
  newShipType: 0,
  colonyFallback: null,
  loadingColony: false,
  posX: null,
  posY: null,
  scrollMem: null,
};

export const STAT_LABELS = [...NAME_CATALOG.stats, "运气"];
export const SKILL_ITEMS: Array<[number, string]> = [
  [SkillFlag.SURVEY, "测量"],
  [SkillFlag.CARTOGRAPHY, "地图制作"],
  [SkillFlag.GUNNERY, "炮术"],
  [SkillFlag.ACCOUNTING, "会计"],
  [SkillFlag.NEGOTIATE, "交涉"],
];
export const COUNTRY_NAMES: readonly string[] = UI_STR.countryNames;
export const ROLE_NAMES = ["提督", "船长", "助手", "会计", "水手长", "水手"];
export const RANK_NAMES = ["无爵位", "士爵", "准爵士", "爵士", "准男爵", "男爵", "子爵", "伯爵", "侯爵", "公爵"];
export const PIRATE_RANK_NAMES: readonly string[] = UI_STR.pirateRanks;
export const DISC_KIND_NAMES = ["遗迹/历史", "村落/部族", "生物", "植物", "地质奇观", "海兽/传闻", "珍宝", "秘境"];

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

export function decText(_ctx: unknown, text: string): string {
  return cleanText(text);
}

export function getColonyEntry(ctx: any, id: number): { name: string; desc: string } {
  if (ctx?.portAssets?.colony) {
    const { name, description: desc } = colonyEntry(ctx, id);
    return { name: name || `地点 #${id}`, desc };
  }
  if (state.colonyFallback && state.colonyFallback[id]) {
    const entry = state.colonyFallback[id];
    return { name: entry.name || `地点 #${id}`, desc: entry.description };
  }
  return { name: `地点 #${id}`, desc: "" };
}

export function ensureColonyData(ctx: any): void {
  if (ctx?.portAssets?.colony || state.colonyFallback || state.loadingColony) return;
  state.loadingColony = true;
  const assets = ctx?.ASSETS || "./assets";
  fetch(`${assets}/text/colony.json`)
    .then(r => (r.ok ? r.json() : null))
    .then(arr => {
      if (Array.isArray(arr)) state.colonyFallback = arr;
      refreshExpeditionWindow();
    })
    .catch(() => {})
    .finally(() => {
      state.loadingColony = false;
    });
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

export function getBankTotal(m: any): number {
  const g = m.globals;
  return toS16(g.bankQuotient) * 10000 + toS16(g.bankRem);
}

export function setBankTotal(m: any, total: number): void {
  const clamped = Math.max(-10_000_000, Math.min(200_000_000, Math.trunc(total)));
  const q = Math.trunc(clamped / 10000);
  const r = clamped - q * 10000;
  m.globals.bankQuotient = q & 0xffff;
  m.globals.bankRem = r & 0xffff;
}

function isPersonInParty(m: any, pid: number): boolean {
  for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
    if (m.partyCrew(i) === pid) return true;
  }
  return false;
}

export function setPersonInParty(m: any, pid: number, wantInParty: boolean): boolean {
  if (pid === m.globals.hero) return false;
  const p = m.person(pid);
  if (wantInParty) {
    if (isPersonInParty(m, pid)) return true;
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === GameConst.EMPTY_SLOT) {
        m.setPartyCrew(i, pid);
        p.stayPort = GameConst.EMPTY_SLOT;
        p.fleet = m.heroPerson().fleet;
        if (p.role > 5) p.role = 5;
        return true;
      }
    }
    return false;
  } else {
    for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
      if (m.partyCrew(i) === pid) {
        for (let k = i; k < GameConst.PARTY_SLOTS - 1; k++) {
          m.setPartyCrew(k, m.partyCrew(k + 1));
        }
        m.setPartyCrew(GameConst.PARTY_SLOTS - 1, GameConst.EMPTY_SLOT);
        p.fleet = 0xfe;
        return true;
      }
    }
    return false;
  }
}

export function makeNumEditor(
  label: string,
  val: number,
  min: number,
  max: number,
  onCommit: (next: number) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className = "uw2-exp-field";
  const lb = document.createElement("label");
  lb.textContent = label;
  const inp = document.createElement("input");
  inp.type = "number";
  inp.className = "uw2-input uw2-num-inp";
  inp.min = String(min);
  inp.max = String(max);
  inp.value = String(val);
  inp.addEventListener("change", () => {
    const n = Math.max(min, Math.min(max, Math.trunc(Number(inp.value) || 0)));
    inp.value = String(n);
    onCommit(n);
  });
  row.append(lb, inp);
  return row;
}
