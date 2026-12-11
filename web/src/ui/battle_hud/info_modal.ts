// ui/battle_hud/info_modal.ts — 战场情报弹窗
import { CANNON_WEIGHTS } from "../../data/port_rules.ts";
import { createDomModal } from "../modal_base/modal.ts";
import { createScrollMemory, getPersonPortraitSrc } from "../modal_base/stack.ts";
import type { NavalBattle } from "../../scenes/battle.ts";
import { renderPersonDetailsCard, renderPersonIdentityHead, renderPersonListItem, renderPersonStatGrid, type PersonInfoMeta } from "../info_cards.ts";
import { cleanText } from "../../text/text_util.ts";
import { GameConst, ShipSlotFlag, PersonFace, SkillFlag } from "../../model/flags.ts";
import { fleetByRef, fleetShipSlot, getPartySalaryUnit, personByRef, personPortrait, shipSlotByRef } from "../../model/world_helpers.ts";
import type { PersonView, ShipSlotView, WorldModel } from "../../model/schema_views.ts";
import { isFortressCoreProtected } from "../../domain/gaiden_fortress.ts";
import { type BattleInfoTab, type BattleInfoData, type BattleInfoFleet, infoEl, makePill, makeBadge, makeKvRow, makeBarRow, makeSectionHeader, type FactionFilter } from "./widgets.ts";
import { hideBattleHoverCard } from "./root.ts";
import { ShipOrder, Affiliation } from "../../model/battle_state.ts";

/** 宽屏海战情报。切换页签和条目时共用一个弹窗及输入锁。 */
export function runDomBattleInfoModal(
  battle: NavalBattle,
  entry: { tab: BattleInfoTab; fleetRef?: number; other?: boolean; shipPtr?: number },
  data: BattleInfoData,
): Promise<void> {
  hideBattleHoverCard();
  const m: WorldModel = battle.m;
  const { art } = battle.c;
  const cmdObj = battle.sea?.commandsObj?.();
  const bObj = battle.sea?.b;
  const { cannons = [], skills = [] } = (cmdObj?.T ?? {}) as {
    cannons?: string[];
    skills?: string[];
  };
  const statLabels = [0, 1, 2, 3, 4, 5, 6]
    .map(i => (bObj?.T?.stats?.[i] ? cleanText(bObj.T.stats[i]) : ["统率力", "航海术", "知识", "直觉", "勇气", "剑术", "魅力"][i]))
    .concat("运气");
  const crewRoles = (bObj?.T?.crewRoles ?? []) as string[];
  const nations = (bObj?.BG?.nations ?? []) as string[];
  const dec = (text: string) => cleanText(text);
  const personName = (p: PersonView) => [dec(p.givenName), dec(p.familyName)].filter(Boolean).join("·");
  const shipSlot = (B: number) => shipSlotByRef(m, battle.combat.ship(B).slotRef);
  const shipName = (slot: ShipSlotView) => dec(m.ship(slot.ship).name);

  const isFleetAlly = (fleet: BattleInfoFleet) => fleet.own || fleet.role === "盟友";
  const fleetFactionShort = (fleet: BattleInfoFleet) =>
    fleet.own ? "我方" : fleet.role === "盟友" ? "盟友" : fleet.role === "敌方援军" ? "敌援" : "敌方";

  const fleetByShipPtr = new Map<number, BattleInfoFleet>();
  for (const fleet of data.fleets) {
    for (const ptr of fleet.ships) fleetByShipPtr.set(ptr, fleet);
  }
  const ownFleet = data.fleets.find(fleet => fleet.own);
  const otherFleet = data.fleets.find(fleet => !fleet.own);
  const heroSlotIndexByRef = new Map<number, number>();
  if (ownFleet) {
    const hf = fleetByRef(m, ownFleet.ref);
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const s = fleetShipSlot(hf, i);
      if ((s.flags & ShipSlotFlag.STATE_MASK) === ShipSlotFlag.ACTIVE) {
        heroSlotIndexByRef.set(s.ref, i);
      }
    }
  }

  const isShipAlly = (B?: number, fleet?: BattleInfoFleet) => {
    if (fleet) return isFleetAlly(fleet);
    if (!B) return false;
    const owner = fleetByShipPtr.get(B);
    if (owner) return isFleetAlly(owner);
    return Boolean(battle.combat.ship(B).affiliation & Affiliation.PLAYER_SIDE);
  };
  const isFlagshipPtr = (B?: number, fleet?: BattleInfoFleet) => {
    if (!B) return false;
    const owner = fleet ?? fleetByShipPtr.get(B);
    return owner ? owner.ships[0] === B : Boolean(battle.combat.ship(B).orders & ShipOrder.FLAGSHIP);
  };

  const shipStatusMeta = (slot: ShipSlotView, B?: number): { text: string; badge: "ok" | "warn" | "muted" | "dim"; pill: "" | "ok" | "err" } => {
    if (!slot.durability) return { text: "已击沉", badge: "dim", pill: "err" };
    if (B && (battle.combat.ship(B).orders & ShipOrder.OUT)) return { text: "已离场", badge: "muted", pill: "" };
    if (!slot.crew) return { text: "无人船", badge: "warn", pill: "" };
    if (B && isFortressCoreProtected(battle, B)) return { text: "炮台保护中", badge: "warn", pill: "" };
    if (B) return { text: "在战场", badge: "ok", pill: "ok" };
    return { text: "未参战", badge: "dim", pill: "" };
  };

  const portraitSrcFor = (p: PersonView, personId: number) =>
    getPersonPortraitSrc(art, personPortrait(p), { isGaiden: m.isGaiden, personId });

  const renderShipCard = (slot: ShipSlotView, B?: number, fleetCtx?: BattleInfoFleet) => {
    const ownerFleet = fleetCtx ?? (B ? fleetByShipPtr.get(B) : undefined);
    const ally = isShipAlly(B, ownerFleet);
    const flagship = isFlagshipPtr(B, ownerFleet);
    const ship = m.ship(slot.ship);
    const type = m.shipType(ship.typeId);
    const typeName = dec(m.ship(ship.typeId + 40).name);
    const st = shipStatusMeta(slot, B);
    const heroSlotIdx = heroSlotIndexByRef.get(slot.ref);
    const isHeroShip = heroSlotIdx !== undefined;
    const cannonIdx = slot.flags & ShipSlotFlag.CANNON_MASK;
    const cannonName = cannons[cannonIdx] ? dec(cannons[cannonIdx]) : "无";
    const gunWeight = cannonIdx ? ((CANNON_WEIGHTS[cannonIdx] * slot.guns) << 16) >> 16 : 0;

    const fragment = document.createDocumentFragment();

    // 顶部舰船图 + 4 格核心战况指标（与情报中心舰船页保持同等紧凑比例）
    const heroBox = infoEl("div", "uw2-action-box uw2-ship-hero-row");
    const shipUrl = art?.shipUrl?.(ship.typeId);
    if (shipUrl) {
      const img = document.createElement("img");
      img.src = shipUrl;
      img.alt = typeName;
      img.className = "uw2-ship-art-lg";
      heroBox.appendChild(img);
    }
    if (isHeroShip) {
      const fhId = m.crewSlot(heroSlotIdx).figurehead;
      const fhUrl = fhId ? art?.figureheadUrl?.(fhId) : null;
      if (fhUrl) {
        const fImg = document.createElement("img");
        fImg.src = fhUrl;
        fImg.alt = "";
        fImg.className = "uw2-figurehead-art";
        heroBox.appendChild(fImg);
      }
    }

    if (B) {
      const kpiStrip = infoEl("div", "uw2-ship-supply-grid");
      const ammo = battle.combat.ship(B).ammo;
      const power = battle.combat.ship(B).power;
      const morale = battle.combat.ship(B).morale;
      const range = battle.combat.ship(B).range;
      const speedVal = isHeroShip && (battle.combat.ship(B).affiliation & Affiliation.PLAYER_SIDE) && typeof bObj?.shipSpeed === "function"
        ? `${(bObj.shipSpeed(heroSlotIdx) + 1) >> 1} 节`
        : null;
      const miniCells: Array<[string, string | number]> = [
        ["弹药", ammo],
        ["战力", power],
        ["士气", morale],
        speedVal ? ["航速", speedVal] : ["射程", range],
      ];
      for (const [lb, val] of miniCells) {
        const cell = infoEl("div", "uw2-slot-card uw2-sup-mini-card");
        cell.append(infoEl("span", "uw2-slot-sub", lb), infoEl("strong", "uw2-kv-val", String(val)));
        kpiStrip.appendChild(cell);
      }
      heroBox.appendChild(kpiStrip);
    }
    fragment.appendChild(heroBox);

    // 双栏详情：左栏编成武装 + 右栏耐久/水手/机动进度条
    const bodySplit = infoEl("div", "uw2-split");
    const leftBox = infoEl("div", "uw2-action-box");
    const leftHead = infoEl("div", "uw2-info-head-row");
    const titleEl = infoEl("div", "uw2-detail-title", shipName(slot));
    const tags = infoEl("div", "uw2-meta-tags");
    tags.appendChild(makePill(ownerFleet ? fleetFactionShort(ownerFleet) : ally ? "我方" : "敌方", ally ? "ok" : "err"));
    if (flagship) tags.appendChild(makePill("旗舰", "is-gold"));
    tags.appendChild(makePill(typeName));
    if (st.text !== "在战场") tags.appendChild(makeBadge(st.text, st.badge));
    leftHead.append(titleEl, tags);
    leftBox.appendChild(leftHead);

    const kvList = infoEl("div", "uw2-kv-list");
    if (ownerFleet) {
      const adm = m.person(ownerFleet.admiral);
      kvList.appendChild(makeKvRow("所属舰队", `${personName(adm)}`));
    }
    if (B) {
      const captain = personByRef(m, battle.combat.ship(B).captainRef);
      kvList.appendChild(makeKvRow("船长", personName(captain) || "—"));
    } else if (isHeroShip) {
      const cap = m.person(m.crewSlot(heroSlotIdx).captain);
      kvList.appendChild(makeKvRow("船长", personName(cap) || "—"));
    }
    kvList.appendChild(
      makeKvRow(
        "火炮",
        cannonIdx ? `${cannonName} · ${slot.guns}/${ship.maxGuns} 门${gunWeight ? `（重 ${gunWeight}）` : ""}` : cannonName,
      ),
    );
    if (B) {
      kvList.appendChild(makeKvRow("射程", `${battle.combat.ship(B).range}`));
    }
    kvList.appendChild(makeKvRow("必要水手", `${type.minCrew} 名`, slot.crew < type.minCrew));
    if (isHeroShip) {
      const cs = m.crewSlot(heroSlotIdx);
      const total = slot.crew;
      const watch = Math.trunc(((cs.lookRatio * total) >>> 0) / 100);
      const drive = Math.trunc(((cs.navRatio * total) >>> 0) / 100);
      const deck = Math.max(0, total - watch - drive);
      kvList.appendChild(makeKvRow("水手分工", `驾驶 ${drive} · 瞭望 ${watch} · 甲板 ${deck}`));
    }
    leftBox.appendChild(kvList);

    const rightBox = infoEl("div", "uw2-action-box");
    rightBox.appendChild(infoEl("div", "uw2-pane-title", "船体性能"));
    rightBox.appendChild(makeBarRow("耐久", slot.durability, slot.maxDurability || 1, "auto", `${slot.durability} / ${slot.maxDurability}`));
    rightBox.appendChild(
      makeBarRow(
        "水手",
        slot.crew,
        ship.maxCrew || 1,
        slot.crew < type.minCrew || (ship.maxCrew > 0 && slot.crew * 100 < ship.maxCrew * 35) ? "red" : "green",
        `${slot.crew} / ${ship.maxCrew}`,
      ),
    );
    rightBox.appendChild(makeBarRow("转向", slot.turn, type.turn || 1, "gold", `${slot.turn} / ${type.turn}`));
    rightBox.appendChild(makeBarRow("推进", slot.propulsion, type.propulsion || 1, "gold", `${slot.propulsion} / ${type.propulsion}`));
    if (B) {
      const morale = battle.combat.ship(B).morale;
      rightBox.appendChild(makeBarRow("士气", morale, 100, morale < 35 ? "red" : "green", `${morale} / 100`));
    }

    bodySplit.append(leftBox, rightBox);
    fragment.appendChild(bodySplit);
    return fragment;
  };

  const personIdByRef = new Map<number, number>();
  for (const id of data.crew) personIdByRef.set(m.person(id).ref, id);
  for (const fleet of data.fleets) personIdByRef.set(m.person(fleet.admiral).ref, fleet.admiral);

  const ownCommandShips = new Map<number, string[]>();
  for (const B of data.ownShips) {
    const capId = personIdByRef.get(battle.combat.ship(B).captainRef);
    if (capId === undefined) continue;
    const list = ownCommandShips.get(capId) ?? [];
    list.push(`${isFlagshipPtr(B, ownFleet) ? "旗舰·" : ""}${shipName(shipSlot(B))}`);
    ownCommandShips.set(capId, list);
  }

  type BattlePersonEntry = {
    id: number;
    isAlly: boolean;
    isOwnCrew: boolean;
    isAdmiral: boolean;
    factionShort: string;
    roleLabel: string;
    fleetLabel: string;
    shipTitle: string;
  };

  const personMap = new Map<number, BattlePersonEntry>();
  for (const id of data.crew) {
    const p = m.person(id);
    const isHero = id === m.globals.hero;
    const baseRole = crewRoles[p.role] ? dec(crewRoles[p.role]) : "";
    const cmdShips = ownCommandShips.get(id) ?? [];
    const roleLabel = isHero ? "提督" : cmdShips.length ? (baseRole ? `${baseRole}·舰长` : "舰长") : (baseRole || "航海士");
    personMap.set(id, {
      id,
      isAlly: true,
      isOwnCrew: true,
      isAdmiral: isHero,
      factionShort: "我方",
      roleLabel,
      fleetLabel: ownFleet ? `${personName(m.person(ownFleet.admiral))} 舰队` : "我方舰队",
      shipTitle: cmdShips.join("、"),
    });
  }
  for (const fleet of data.fleets) {
    const ally = isFleetAlly(fleet);
    const flagB = fleet.ships[0];
    const flagTitle = flagB ? `旗舰·${shipName(shipSlot(flagB))}` : "";
    const existing = personMap.get(fleet.admiral);
    if (existing) {
      existing.isAdmiral = true;
      existing.roleLabel = "提督";
      if (!existing.shipTitle && flagTitle) existing.shipTitle = flagTitle;
      continue;
    }
    personMap.set(fleet.admiral, {
      id: fleet.admiral,
      isAlly: ally,
      isOwnCrew: false,
      isAdmiral: true,
      factionShort: fleetFactionShort(fleet),
      roleLabel: "提督",
      fleetLabel: `${personName(m.person(fleet.admiral))} 舰队`,
      shipTitle: flagTitle,
    });
  }
  const peopleList = Array.from(personMap.values()).sort((a, b) => Number(b.isAlly) - Number(a.isAlly));

  const renderBattlePersonCard = (entryInfo: BattlePersonEntry) => {
    const id = entryInfo.id;
    const p = m.person(id);
    const isHero = id === m.globals.hero;

    let titleLabel = "";
    let titleValue = "";
    let salary: number | null = null;
    if (isHero) {
      const H = m.heroInfo();
      const ti = H.rank;
      if (m.isGaiden && m.globals.hero === 1) {
        const prNames = ["见习海盗", "战士", "猛士", "英雄"];
        titleLabel = "海盗等级";
        titleValue = prNames[Math.max(0, Math.min(3, ti))];
      } else {
        titleLabel = "爵位";
        const titleTable = m.globals.hero === 5 ? bObj?.T?.ottomanTitles : bObj?.T?.titles;
        titleValue = ti && titleTable?.[ti] ? dec(titleTable[ti]) : "无";
      }
    } else if (entryInfo.isOwnCrew) {
      for (let i = 0; i < GameConst.PARTY_SLOTS; i++) {
        if (m.partyCrew(i) === id) {
          salary = 10 * getPartySalaryUnit(m, i);
          break;
        }
      }
    }

    const meta: PersonInfoMeta = {
      isHero,
      mode: entryInfo.isOwnCrew,
      fullName: personName(p),
      age: p.age,
      shipName: entryInfo.shipTitle,
      roleLabel: entryInfo.roleLabel,
      titleLabel,
      titleValue,
      salary,
      loyalty: p.loyalty,
      navLevel: p.navLevel,
      navExp: p.navExp,
      battleLevel: p.battleLevel,
      battleExp: p.battleExp,
      nation: nations[p.face & PersonFace.NATION_MASK] ? dec(nations[p.face & PersonFace.NATION_MASK]) : "—",
      skills: skills.map((sk, i) => ({ label: dec(sk), owned: Boolean(p.skills & (SkillFlag.SURVEY >> i)) })),
    };

    const card = infoEl("div", "uw2-split uw2-talk-card");
    const leftCard = infoEl("div", "uw2-action-box");
    const head = renderPersonIdentityHead(portraitSrcFor(p, id), meta, undefined, 17);
    const tagsEl = head.querySelector(".uw2-meta-tags");
    if (tagsEl) {
      tagsEl.prepend(makePill(entryInfo.factionShort, entryInfo.isAlly ? "ok" : "err"));
    }
    leftCard.appendChild(head);

    const extraKv = infoEl("div", "uw2-kv-list");
    extraKv.appendChild(makeKvRow("所属舰队", entryInfo.fleetLabel));
    if (entryInfo.isOwnCrew && !isHero) {
      extraKv.appendChild(makeKvRow("忠诚", `${p.loyalty}`, p.loyalty < 30));
    }
    leftCard.appendChild(extraKv);
    renderPersonDetailsCard(leftCard, meta);

    const rightCard = infoEl("div", "uw2-action-box");
    const stats = statLabels.map((label, i) => ({ label, val: p.getStats(i) }));
    rightCard.appendChild(renderPersonStatGrid(stats));

    card.append(leftCard, rightCard);
    return card;
  };

  let jumpToShip: ((ptr: number, ally: boolean) => void) | null = null;
  const jumpableShipPtrs = new Set<number>([
    ...data.ownShips,
    ...((data.disabled & 0x20) ? [] : data.otherShips),
  ]);

  const renderBattleFleetCard = (fleetInfo: BattleInfoFleet) => {
    const { ref, admiral, ships: chain } = fleetInfo;
    const ally = isFleetAlly(fleetInfo);
    const fleet = fleetByRef(m, ref);
    const p = m.person(admiral);
    const bySlot = new Map(chain.map(B => [shipSlot(B).ref, B]));
    const ships: ShipSlotView[] = [];
    let aliveCount = 0, totalCrew = 0, totalCannons = 0, minDur = 100, minTurn = 100, minProp = 100;
    for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
      const slot = fleetShipSlot(fleet, i);
      if ((slot.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
      ships.push(slot);
      const B = bySlot.get(slot.ref);
      if (slot.durability > 0 && !(B && (battle.combat.ship(B).orders & ShipOrder.OUT))) aliveCount++;
      totalCrew += slot.crew;
      totalCannons += slot.guns;
      minDur = Math.min(minDur, slot.durability);
      minTurn = Math.min(minTurn, slot.turn);
      minProp = Math.min(minProp, slot.propulsion);
    }

    const fragment = document.createDocumentFragment();
    const summary = infoEl("div", "uw2-action-box uw2-fleet-summary");
    const pImg = document.createElement("img");
    pImg.className = "uw2-portrait-img";
    pImg.alt = personName(p);
    void portraitSrcFor(p, admiral).then(src => { if (src && pImg.isConnected) pImg.src = src; });

    const admBox = infoEl("div", "uw2-fleet-admiral");
    admBox.appendChild(infoEl("div", "uw2-fleet-admiral-name", `${personName(p)} 舰队`));
    const admTags = infoEl("div", "uw2-meta-tags");
    admTags.append(
      makePill(fleetFactionShort(fleetInfo), ally ? "ok" : "err"),
      makePill(`航海 Lv.${p.navLevel}`),
      makePill(`战斗 Lv.${p.battleLevel}`),
    );
    admBox.appendChild(admTags);

    const kpiGrid = infoEl("div", "uw2-fleet-kpi-grid");
    const kpis: Array<{ label: string; val: string; danger?: boolean }> = [
      { label: "存活", val: `${aliveCount}/${ships.length} 艘`, danger: aliveCount === 0 },
      { label: "水手", val: `${totalCrew} 名` },
      { label: "火炮", val: `${totalCannons} 门` },
      { label: "最低耐久", val: String(ships.length ? minDur : 0), danger: ships.length > 0 && minDur < 40 },
      { label: "转向/推进", val: `${ships.length ? minTurn : 0} / ${ships.length ? minProp : 0}` },
      { label: "战力", val: String(fleet.strength) },
    ];
    for (const kpi of kpis) {
      const cell = infoEl("div", "uw2-fleet-kpi");
      cell.append(
        infoEl("span", "uw2-fleet-kpi-label", kpi.label),
        infoEl("span", kpi.danger ? "uw2-fleet-kpi-val is-danger" : "uw2-fleet-kpi-val", kpi.val),
      );
      kpiGrid.appendChild(cell);
    }
    summary.append(pImg, admBox, kpiGrid);
    fragment.appendChild(summary);

    fragment.appendChild(makeSectionHeader("舰队舰船", ships.length, ally ? "ok" : "err"));

    const flagship = chain[0];
    ships.forEach(slot => {
      const B = bySlot.get(slot.ref);
      const ship = m.ship(slot.ship);
      const typeName = dec(m.ship(ship.typeId + 40).name);
      const st = shipStatusMeta(slot, B);
      const row = document.createElement("button");
      row.type = "button";
      row.className = "uw2-row-card";

      const textWrap = infoEl("div", "uw2-row-card-text");
      const titleRow = infoEl("div", "uw2-row-card-main");
      titleRow.appendChild(infoEl("span", "uw2-slot-title", shipName(slot)));
      if (B && B === flagship) titleRow.appendChild(makePill("旗舰", "is-gold"));
      if (st.text !== "在战场") titleRow.appendChild(makeBadge(st.text, st.badge));
      const subLine = infoEl(
        "div",
        "uw2-slot-sub",
        `${typeName} · 耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}/${ship.maxCrew} · 炮 ${slot.guns}`,
      );
      textWrap.append(titleRow, subLine);

      const metaRight = infoEl("div", "uw2-row-card-meta");
      metaRight.append(
        infoEl("div", "uw2-fleet-row-cap", `转${slot.turn} · 推${slot.propulsion}`),
        infoEl("div", "uw2-slot-sub", B ? `弹药 ${battle.combat.ship(B).ammo}` : "未出战"),
      );
      row.append(textWrap, metaRight);
      if (B && jumpToShip && jumpableShipPtrs.has(B)) {
        row.addEventListener("click", () => jumpToShip?.(B, ally));
      } else {
        row.disabled = true;
      }
      fragment.appendChild(row);
    });
    return fragment;
  };

  const renderOrdersPane = () => {
    const fragment = document.createDocumentFragment();
    const flag = battle.combat.fleet(battle.combat.activeFleetId).flagshipId;
    const cards: HTMLElement[] = [];
    for (let B = flag; B; B = battle.combat.ship(B).nextShipId) {
      if (!battle.alive(B)) continue;
      const slot = shipSlot(B);
      const ship = m.ship(slot.ship);
      const f = battle.combat.ship(B).orders;
      const num = (battle.combat.ship(B).affiliation & Affiliation.INDEX_MASK) + 1;

      const card = infoEl("div", "uw2-action-box");
      const topRow = infoEl("div", "uw2-info-head-row");
      const titleGrp = infoEl("div", "uw2-row-card-main");
      titleGrp.appendChild(infoEl("span", "uw2-slot-title", `${num}号 ${shipName(slot)}`));
      if (B === flag) titleGrp.appendChild(makePill("旗舰", "is-gold"));

      const tags = infoEl("div", "uw2-meta-tags");
      if (B === flag) {
        tags.appendChild(makePill("提督指挥", "is-gold"));
      } else {
        const form = (f & ShipOrder.RETREAT) ? "撤离" : (f & ShipOrder.CONCENTRATE) ? "集结" : "分散";
        const stance = (f & ShipOrder.OFFENSIVE) ? "攻势" : "守势";
        const strat = (f & ShipOrder.ATTACK) ? "攻击" : "退避";
        const tactic = (f & ShipOrder.GUNNERY) ? "炮击" : "肉搏";
        tags.append(
          makeBadge(form, (f & ShipOrder.RETREAT) ? "warn" : "muted"),
          makePill(stance, (f & ShipOrder.OFFENSIVE) ? "err" : "ok"),
          makeBadge(strat, (f & ShipOrder.ATTACK) ? "ok" : "warn"),
          makeBadge(tactic, "muted"),
        );
        if (f & ShipOrder.HAS_TARGET) {
          const T = battle.combat.ship(B).targetId;
          const sideTag = (battle.combat.ship(T).affiliation & Affiliation.REINFORCEMENT_SLOT) ? "敌援" : "敌";
          const targetName = `${sideTag}·${dec(battle.shipName(battle.combat.ship(T).affiliation & Affiliation.INDEX_MASK))}`;
          tags.appendChild(makePill(`目标：${targetName}`, "err"));
        } else {
          tags.appendChild(makeBadge("委任", "dim"));
        }
      }
      topRow.append(titleGrp, tags);
      card.appendChild(topRow);
      card.appendChild(
        infoEl(
          "div",
          "uw2-slot-sub",
          `耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}/${ship.maxCrew} · 弹药 ${battle.combat.ship(B).ammo} · 战力 ${battle.combat.ship(B).power}`,
        ),
      );
      cards.push(card);
    }

    if (cards.length) fragment.append(...cards);
    else fragment.appendChild(infoEl("div", "uw2-empty", "当前无存活船只"));
    return fragment;
  };

  const fleets = data.fleets.slice().sort((a, b) => Number(isFleetAlly(b)) - Number(isFleetAlly(a)) || Number(b.own) - Number(a.own));
  const fleetStart = fleets.findIndex(fleet => fleet.ref === (entry.fleetRef ?? (entry.other ? otherFleet : ownFleet)?.ref));
  const crewStart = entry.other ? peopleList.findIndex(p => p.id === otherFleet?.admiral) : 0;

  const detail = infoEl("div", "uw2-pane uw2-battle-info-detail");
  detail.dataset.uw2Scroll = "1";

  type ListEntry = {
    ptr?: number;
    isAlly: boolean;
    makeRow: (selected: boolean, onClick: () => void) => HTMLButtonElement;
    render: () => void;
  };

  const makeShipEntries = (ships: number[]): ListEntry[] => {
    const sorted = ships.slice().sort((a, b) => Number(isShipAlly(b)) - Number(isShipAlly(a)));
    return sorted.map(B => {
      const slot = shipSlot(B);
      const ship = m.ship(slot.ship);
      const typeName = dec(m.ship(ship.typeId + 40).name);
      const ownerFleet = fleetByShipPtr.get(B);
      const ally = isShipAlly(B, ownerFleet);
      const flagship = isFlagshipPtr(B, ownerFleet);
      const st = shipStatusMeta(slot, B);
      const factionLabel = ownerFleet ? fleetFactionShort(ownerFleet) : ally ? "我方" : "敌方";
      const showFactionBadge = ships === data.otherShips && sorted.some(ptr => isShipAlly(ptr));

      return {
        ptr: B,
        isAlly: ally,
        makeRow: (selected, onClick) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `uw2-row-card${selected ? " selected" : ""}`;
          const textWrap = infoEl("div", "uw2-row-card-text");
          const mainRow = infoEl("div", "uw2-row-card-main");
          mainRow.appendChild(infoEl("span", "uw2-slot-title", shipName(slot)));
          if (showFactionBadge) mainRow.appendChild(makePill(factionLabel, ally ? "ok" : "err"));
          if (flagship) mainRow.appendChild(makePill("旗舰", "is-gold"));
          if (st.text !== "在战场") mainRow.appendChild(makeBadge(st.text, st.badge));
          const subLine = infoEl(
            "div",
            "uw2-slot-sub",
            `${typeName} · 耐久 ${slot.durability}/${slot.maxDurability} · 水手 ${slot.crew}`,
          );
          textWrap.append(mainRow, subLine);
          const metaRight = infoEl("div", "uw2-row-card-meta");
          metaRight.append(
            infoEl("div", "uw2-fleet-row-cap", `炮 ${slot.guns}`),
            infoEl("div", "uw2-slot-sub", `战力 ${battle.combat.ship(B).power}`),
          );
          btn.append(textWrap, metaRight);
          btn.addEventListener("click", onClick);
          return btn;
        },
        render: () => detail.replaceChildren(renderShipCard(slot, B, ownerFleet)),
      };
    });
  };

  const makeCrewEntries = (): ListEntry[] =>
    peopleList.map(info => {
      const p = m.person(info.id);
      const subParts = [info.roleLabel, info.shipTitle || `航海Lv.${p.navLevel} · 战Lv.${p.battleLevel}`];
      return {
        isAlly: info.isAlly,
        makeRow: (selected, onClick) => {
          const { btn } = renderPersonListItem({
            name: personName(p),
            sub: subParts.join(" · "),
            portrait: portraitSrcFor(p, info.id),
            selected,
            onClick,
          });
          const textCol = btn.querySelector(".uw2-row-card-text");
          const nameEl = textCol?.querySelector(".uw2-item-name");
          if (textCol && nameEl) {
            const headRow = infoEl("div", "uw2-person-row-head");
            nameEl.replaceWith(headRow);
            headRow.append(nameEl, makePill(info.factionShort, info.isAlly ? "ok" : "err"));
          }
          return btn;
        },
        render: () => detail.replaceChildren(renderBattlePersonCard(info)),
      };
    });

  const makeFleetEntries = (): ListEntry[] =>
    fleets.map(fleetInfo => {
      const ally = isFleetAlly(fleetInfo);
      const p = m.person(fleetInfo.admiral);
      const fleet = fleetByRef(m, fleetInfo.ref);
      const bySlot = new Map(fleetInfo.ships.map(B => [shipSlot(B).ref, B]));
      let totalShips = 0, aliveShips = 0, totalCrew = 0, totalGuns = 0;
      for (let i = 0; i < GameConst.FLEET_SHIPS; i++) {
        const s = fleetShipSlot(fleet, i);
        if ((s.flags & ShipSlotFlag.STATE_MASK) !== ShipSlotFlag.ACTIVE) continue;
        totalShips++;
        const B = bySlot.get(s.ref);
        if (s.durability > 0 && !(B && (battle.combat.ship(B).orders & ShipOrder.OUT))) aliveShips++;
        totalCrew += s.crew;
        totalGuns += s.guns;
      }
      return {
        isAlly: ally,
        makeRow: (selected, onClick) => {
          const { btn } = renderPersonListItem({
            name: `${personName(p)} 舰队`,
            sub: `${aliveShips}/${totalShips}艘 · 水手 ${totalCrew} · 炮 ${totalGuns}`,
            portrait: portraitSrcFor(p, fleetInfo.admiral),
            selected,
            onClick,
          });
          const textCol = btn.querySelector(".uw2-row-card-text");
          const nameEl = textCol?.querySelector(".uw2-item-name");
          if (textCol && nameEl) {
            const headRow = infoEl("div", "uw2-person-row-head");
            nameEl.replaceWith(headRow);
            headRow.append(nameEl, makePill(fleetFactionShort(fleetInfo), ally ? "ok" : "err"));
          }
          return btn;
        },
        render: () => detail.replaceChildren(renderBattleFleetCard(fleetInfo)),
      };
    });

  const entries: Record<BattleInfoTab, ListEntry[]> = {
    ships: makeShipEntries(data.ownShips),
    crew: makeCrewEntries(),
    fleets: makeFleetEntries(),
    otherShips: makeShipEntries(data.otherShips),
    orders: [],
  };

  const selected: Record<BattleInfoTab, number> = {
    ships: 0,
    crew: Math.max(0, crewStart),
    fleets: Math.max(0, fleetStart),
    otherShips: 0,
    orders: 0,
  };
  const filters: Record<BattleInfoTab, FactionFilter> = {
    ships: "all",
    crew: "all",
    fleets: "all",
    otherShips: "all",
    orders: "all",
  };

  let allyAliveTotal = 0;
  let enemyAliveTotal = 0;
  for (const fleet of data.fleets) {
    const ally = isFleetAlly(fleet);
    for (const B of fleet.ships) {
      const slot = shipSlot(B);
      if (slot.durability > 0 && !(battle.combat.ship(B).orders & ShipOrder.OUT)) {
        if (ally) allyAliveTotal++;
        else enemyAliveTotal++;
      }
    }
  }

  const otherHasAllies = entries.otherShips.some(e => e.isAlly);
  const tabs: [BattleInfoTab, string, number][] = [
    ["fleets", `参战舰队 (${entries.fleets.length})`, 0],
    ["ships", `我方舰船 (${entries.ships.length})`, 0],
    ["otherShips", `${otherHasAllies ? "他方舰船" : "敌方舰船"} (${entries.otherShips.length})`, 0x20],
    ["crew", `航海士 / 提督 (${entries.crew.length})`, 0],
    ["orders", "作战一览", 0x40],
  ];

  return new Promise(resolve => {
    const h = createDomModal({ title: "海战情报", size: "wide", onCancel: () => resolve() });
    h.modal.classList.add("uw2-info-hub", "uw2-battle-info");
    h.headerRight.prepend(
      makePill(`我方 ${allyAliveTotal} 艘`, "ok"),
      makePill(`敌方 ${enemyAliveTotal} 艘`, "err"),
    );

    const tabBar = infoEl("div", "uw2-modal-toolbar");
    h.modal.insertBefore(tabBar, h.body);
    const split = infoEl("div", "uw2-split narrow-left uw2-battle-info-split");
    const leftPane = infoEl("div", "uw2-pane");
    const leftTop = infoEl("div", "");
    leftTop.style.cssText = "display:flex;flex-direction:column;gap:6px;";
    const list = infoEl("div", "uw2-list-col");
    leftPane.append(leftTop, list);
    split.append(leftPane, detail);
    h.body.append(split);

    const tabButtons = new Map<BattleInfoTab, HTMLButtonElement>();
    const scrollMem = createScrollMemory(h.body);
    const visitedTabs = new Set<BattleInfoTab>();
    let activeTab: BattleInfoTab | undefined;

    const renderListForTab = (tab: BattleInfoTab, scrollSelectedIntoView: boolean) => {
      const allItems = entries[tab];
      const allyCount = allItems.filter(it => it.isAlly).length;
      const enemyCount = allItems.length - allyCount;
      const hasBothSides = allyCount > 0 && enemyCount > 0;
      if (!hasBothSides) filters[tab] = "all";
      const curFilter = filters[tab];

      leftTop.replaceChildren();
      if (hasBothSides) {
        const chipBar = infoEl("div", "uw2-cargo-chips-bar");
        const filterSpecs: Array<[FactionFilter, string]> = [
          ["all", `全部 ${allItems.length}`],
          ["ally", `我方 ${allyCount}`],
          ["enemy", `敌方 ${enemyCount}`],
        ];
        for (const [fKey, fLabel] of filterSpecs) {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.className = `uw2-cargo-chip${curFilter === fKey ? " selected" : ""}`;
          chip.textContent = fLabel;
          chip.addEventListener("click", () => {
            if (filters[tab] === fKey) return;
            filters[tab] = fKey;
            renderListForTab(tab, true);
          });
          chipBar.appendChild(chip);
        }
        leftTop.appendChild(chipBar);
      }

      const indexed = allItems
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => curFilter === "all" || (curFilter === "ally" ? item.isAlly : !item.isAlly));

      list.replaceChildren();
      if (!indexed.length) {
        detail.replaceChildren(infoEl("div", "uw2-empty", "无对应条目"));
        return;
      }

      if (!indexed.some(it => it.index === selected[tab])) {
        selected[tab] = indexed[0].index;
      }

      const rowByIndex = new Map<number, HTMLButtonElement>();
      const select = (index: number, resetDetailScroll = false) => {
        selected[tab] = index;
        rowByIndex.forEach((row, idx) => {
          row.classList.toggle("selected", idx === index);
          row.setAttribute("aria-pressed", String(idx === index));
        });
        allItems[index]?.render();
        if (resetDetailScroll) detail.scrollTop = 0;
      };

      const appendGroup = (headerTitle: string, groupItems: typeof indexed, pillVariant: "ok" | "err") => {
        if (!groupItems.length) return;
        if (hasBothSides && curFilter === "all") {
          list.appendChild(makeSectionHeader(headerTitle, groupItems.length, pillVariant));
        }
        for (const { item, index } of groupItems) {
          const row = item.makeRow(index === selected[tab], () => select(index, true));
          row.setAttribute("aria-pressed", String(index === selected[tab]));
          rowByIndex.set(index, row);
          list.appendChild(row);
        }
      };

      const allyGroup = indexed.filter(x => x.item.isAlly);
      const enemyGroup = indexed.filter(x => !x.item.isAlly);
      const allyGroupTitle = tab === "fleets" ? "我方舰队" : tab === "crew" ? "我方" : "我方盟友舰船";
      const enemyGroupTitle = tab === "fleets" ? "敌方舰队" : tab === "crew" ? "敌方" : "敌方舰船";
      appendGroup(allyGroupTitle, allyGroup, "ok");
      appendGroup(enemyGroupTitle, enemyGroup, "err");

      select(selected[tab], false);
      if (scrollSelectedIntoView) {
        rowByIndex.get(selected[tab])?.scrollIntoView({ block: "nearest" });
      }
    };

    const showTab = (tab: BattleInfoTab) => {
      if (tab === activeTab || tabButtons.get(tab)?.disabled) return;
      const isFirstVisit = !visitedTabs.has(tab);
      visitedTabs.add(tab);
      activeTab = tab;
      tabButtons.forEach((button, key) => {
        button.classList.toggle("active", tab === key);
        button.setAttribute("aria-pressed", String(tab === key));
      });
      const isOrders = tab === "orders";
      split.classList.toggle("uw2-battle-info-orders", isOrders);
      leftPane.style.display = isOrders ? "none" : "";
      scrollMem.run(`tab:${tab}`, () => {
        list.replaceChildren();
        if (isOrders) {
          detail.replaceChildren(renderOrdersPane());
          return;
        }
        renderListForTab(tab, isFirstVisit);
      });
    };

    jumpToShip = (ptr: number, ally: boolean) => {
      const ownIdx = entries.ships.findIndex(e => e.ptr === ptr);
      if (ownIdx >= 0) {
        selected.ships = ownIdx;
        showTab("ships");
        return;
      }
      const otherIdx = entries.otherShips.findIndex(e => e.ptr === ptr);
      if (otherIdx >= 0 && !tabButtons.get("otherShips")?.disabled) {
        filters.otherShips = ally ? "ally" : "enemy";
        selected.otherShips = otherIdx;
        showTab("otherShips");
      }
    };

    tabs.forEach(([tab, label, mask]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "uw2-tab-btn";
      button.textContent = label;
      button.disabled = !!(data.disabled & mask);
      button.addEventListener("click", () => showTab(tab));
      tabButtons.set(tab, button);
      tabBar.appendChild(button);
    });
    if (entry.shipPtr) {
      const ownIdx = entries.ships.findIndex(e => e.ptr === entry.shipPtr);
      if (ownIdx >= 0) {
        selected.ships = ownIdx;
        showTab("ships");
      } else {
        const otherIdx = entries.otherShips.findIndex(e => e.ptr === entry.shipPtr);
        if (otherIdx >= 0 && !tabButtons.get("otherShips")?.disabled) {
          filters.otherShips = "all";
          selected.otherShips = otherIdx;
          showTab("otherShips");
        } else {
          showTab(tabButtons.get(entry.tab)?.disabled ? "fleets" : entry.tab);
        }
      }
    } else {
      showTab(tabButtons.get(entry.tab)?.disabled ? "fleets" : entry.tab);
    }
  });
}
