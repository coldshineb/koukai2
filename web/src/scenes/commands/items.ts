// scenes/commands/items.ts — Commands: 随身物、使用道具与海上命令
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MessageId } from "../../text/message_ids.ts";
import { GameConst, ItemFlag, ItemKind, EndingCode, SeaFlag2, SkillFlag, Weather, PersonFace, ItemId } from "../../model/flags.ts";
import type { ItemView } from "../../model/schema_views.ts";
import { fleetByRef, partyMembers } from "../../model/world_helpers.ts";
import { getWorkState } from "../../model/story/business.ts";
import { SEA_WORLD_W, GREENWICH_X, EQUATOR_Y } from "../../data/sea_map.ts";

export const itemsMethods = {

  // 随身物
  async belongings(): Promise<void> {
    await this.ui.workbenches.runBelongings?.(this);
  },

  toggleEquipDirect(it: number) {
    const m = this.m;
    const S = this.S;
    const item = m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    if (t >= ItemKind.SURVEY) return { changed: false, text: this.dec(S.noEquip) };
    if (item.kindFlags & ItemFlag.EQUIPPED) {
      item.kindFlags &= ~ItemFlag.EQUIPPED;
      return { changed: true, equipped: false, text: this.dec(S.unequip) };
    }
    const cat = (k: number): number => (k <= 3 ? 0 : k <= 5 ? 1 : k === 6 ? 2 : -1);
    const slot: (number | null)[] = [null, null, null];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const x = m.inventory(i);
      if (x === null) continue;
      const Q = m.item(x);
      if (!(Q.kindFlags & ItemFlag.EQUIPPED)) continue;
      Q.kindFlags &= ~ItemFlag.EQUIPPED;
      const k = cat(Q.kindFlags & ItemFlag.KIND_MASK);
      if (k >= 0) slot[k] = x;
    }
    {
      const k = cat(t);
      if (k >= 0) slot[k] = it;
    }
    for (const x of slot) if (x !== null) m.item(x).kindFlags |= ItemFlag.EQUIPPED;
    return { changed: true, equipped: true, text: this.dec(S.equipped) };
  },

  findBestSurveyItem(): { itemId: number; name: string } | null {
    const m = this.m;
    let best: { itemId: number; power: number; name: string } | null = null;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === null) continue;
      const item = m.item(id);
      if ((item.kindFlags & ItemFlag.KIND_MASK) !== ItemKind.SURVEY) continue;
      if (!best || item.power < best.power) {
        best = { itemId: id, power: item.power, name: this.dec(item.name) };
      }
    }
    return best ? { itemId: best.itemId, name: best.name } : null;
  },

  activeSeaDisasters() {
    const m = this.m;
    const g = m.globals;
    if (g.port !== null) return [];
    const hasItem = (id: number): boolean => {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) if (m.inventory(i) === id) return true;
      return false;
    };
    const itemName = (id: number): string => this.dec(m.item(id).name);
    const list: Array<{ kind: "storm" | "rats" | "scurvy"; label: string; itemId: number; hasItem: boolean; itemName: string }> = [];
    if ((g.weather & Weather.KIND_MASK) === 1) list.push({ kind: "storm", label: "暴风雨", itemId: ItemId.STORM_CHARM, hasItem: hasItem(ItemId.STORM_CHARM), itemName: itemName(ItemId.STORM_CHARM) });
    if (g.weather & Weather.RATS) list.push({ kind: "rats", label: "鼠患", itemId: ItemId.RAT_POISON, hasItem: hasItem(ItemId.RAT_POISON), itemName: itemName(ItemId.RAT_POISON) });
    if (g.weather & Weather.SCURVY) list.push({ kind: "scurvy", label: "坏血病", itemId: ItemId.LIME_JUICE, hasItem: hasItem(ItemId.LIME_JUICE), itemName: itemName(ItemId.LIME_JUICE) });
    return list;
  },

  async runAction(action: string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number }): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const atSea = g.port === null;
    const landed = Boolean(g.seaFlags2 & SeaFlag2.LANDED_MASK);
    const kind = typeof action === "string" ? action : action?.type;
    switch (kind) {
      case "info": await this.info(); break;
      case "manage": await this.manage(typeof action === "object" ? (action.tab ?? 0) : 0); break;
      case "belongings": await this.belongings(); break;
      case "lord": await this.ui.workbenches.runLordModal?.(this); break;
      case "map":
        if (!getWorkState(m).exploreTotal) break;
        await this.ui.workbenches.runMapModal?.(this, {
          canDelegate: atSea && Boolean(this.p.canDelegate?.()),
          onDelegatePort: (pid: number) => {
            if (this.p.delegateToPort?.(pid)) {
              this.p.seaPanel?.();
              this.c.shell?.showToast?.(`已委任航行：${this.dec(m.port(pid).name)}`);
            }
          },
        });
        break;
      case "settings": await this.settings(); break;
      case "quit": await this.quit(); break;
      case "loadSlot": {
        this.c._pendingLoadSlot = typeof action === "object" ? action.slotKey : undefined;
        this.c.rt!.time = this.c.rt!.day = this.c.rt!.month = GameConst.TIME_ABORT;
        this.c.palette!.ending = EndingCode.RETIRE;
        break;
      }
      case "survey": {
        const best = atSea ? this.findBestSurveyItem() : null;
        if (best) await this.useNavi(m.item(best.itemId));
        break;
      }
      case "medicine": {
        const id = typeof action === "object" ? (action.itemId ?? 0) : 0;
        let found = false;
        for (let i = 0; i < GameConst.INV_SLOTS; i++) {
          if (m.inventory(i) === id) {
            found = true;
            break;
          }
        }
        if (atSea && found) {
          await this.useMedicine(id);
          this.p.seaPanel?.();
        }
        break;
      }
      case "stopToggle": if (atSea && !landed) await this.p.stopToggle?.(); break;
      case "cancelDelegate":
        if (atSea && (g.seaFlags2 & SeaFlag2.DELEGATED)) {
          this.p.cancelDelegate?.();
          this.c.shell?.showToast?.("已取消委任");
        }
        break;
      case "dock": if (atSea && !landed) await this.p.dock?.(); break;
      case "land": if (atSea) await this.p.land?.(); break;
      case "delegate": if (atSea && !landed) await this.p.delegate?.(); break;
      case "scout": if (atSea) await this.p.scout?.(); break;
      case "negotiate": if (atSea) await this.p.negotiate?.(); break;
      case "battle": if (atSea) await this.p.battle?.(); break;
      case "order": await this.order(); break;
      case "nav": await this.nav(); break;
    }
  },

  // 佩戴
  async use(it: number): Promise<void> {
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    switch (t) {
      case 7: return this.useNavi(item);
      case 8: return this.useTool(it);
      case 9: return this.useMedicine(it);
      case 0x0c: return this.p.mapItem?.(it);
      default: return this.cantUse(t);
    }
  },

  // 用不了
  async cantUse(t: number): Promise<void> {
    const { textOut } = this.c;
    const S = this.S;
    this.smallWin();
    if (t <= 3) textOut!.puts(S.kWeapon);
    else if (t === 4) textOut!.puts(S.kShield);
    else if (t === 5) {
      textOut!.puts(S.kDefense);
      textOut!.puts(S.kWeapon);
    } else if (t === 6) textOut!.puts(S.kArmor);
    else textOut!.puts(S.kThing);
    textOut!.puts(S.cantUse);
    await this.waitClose();
  },

  // 种类 7 (测量用具)
  async useNavi(item: ItemView): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { message, sys } = this.c;
    if (g.port !== null) {
      this.smallWin();
      message!(MessageId.SurveyRequiresShip);
      await this.waitClose();
      return;
    }
    let err = 0;
    const H = m.heroPerson();
    if (!(H.skills & SkillFlag.SURVEY)) {
      this.smallWin();
      message!(MessageId.ChooseSurveyor);
      await this.waitClose();
      if (!(await this.pickSurveyor())) {
        this.b.talkPerson(g.hero);
        if (H.face & PersonFace.FEMALE) {
          message!(MessageId.InexperiencedSurveyor);
          message!(MessageId.SurveyResultConfident);
        } else {
          message!(MessageId.HeroInexperiencedSurveyor);
          message!(MessageId.SurveyResultUncertain);
        }
        await this.waitClose();
        err = sys.rng.random(100) + 1;
      }
    }
    const F = fleetByRef(m, this.p.fleet!);
    const prec = item.power;
    let lonOffset = (F.x + (SEA_WORLD_W - GREENWICH_X)) % SEA_WORLD_W;
    let lonMsg = 0x80;
    const lat = EQUATOR_Y - F.y;
    if (lonOffset > SEA_WORLD_W / 2) {
      lonMsg = 0x81;
      lonOffset = SEA_WORLD_W - lonOffset;
    }
    const lon = Math.trunc(lonOffset / (prec * 6)) * prec;
    const latv = Math.trunc((Math.abs(lat) << 3) / (prec * 57)) * prec;
    this.smallWin();
    message!(lat >= 0 ? 0x7e : 0x7f, err + latv);
    message!(lonMsg, err + lon);
    await this.waitClose();
  },

  // 选测量者
  async pickSurveyor(): Promise<0 | 1> {
    const m = this.m;
    for (;;) {
      const crew = partyMembers(m);
      const pick = await this.b.listSel().select(0x89, crew, "指派测量航海者");
      if (pick === -1) return 0;
      if (m.person(crew[pick]).skills & SkillFlag.SURVEY) return 1;
      this.smallWin();
      this.c.message!(MessageId.CompanionCannotSurvey);
      await this.waitClose();
    }
  },

  // 种类 8
  async useTool(it: number): Promise<void> {
    const { textOut, printf } = this.c;
    const S = this.S;
    const k = it - 0x17;
    if (k < 0 || k > 5) return this.cantUse(8);
    this.smallWin();
    if (k === 0) {
      const t = this.rt.time;
      printf!(S.hour, Math.trunc(t / 3));
      if (t % 3) printf!(S.minute, (t % 3) * 2);
    } else {
      textOut!.puts(k === 2 ? S.meow : S.farSight);
    }
    await this.waitClose();
  },

  // 种类 9
  async useMedicine(it: number): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { textOut } = this.c;
    const S = this.S;
    if (it === ItemId.RAT_POISON) {
      this.smallWin();
      if ((g.weather & Weather.RATS) === Weather.RATS) {
        g.weather &= ~Weather.RATS;
        textOut!.puts(S.ratGone);
      } else {
        textOut!.puts(S.noTrouble);
      }
      await this.waitClose();
    } else if (it === ItemId.STORM_CHARM) {
      this.smallWin();
      if ((g.weather & Weather.KIND_MASK) === 1) {
        g.weather &= ~Weather.KIND_MASK;
        this.c.palette!.selectTimePalette(this.rt.time, g.port === null, g.weather);
        textOut!.puts(this.rt.time >= 12 && this.rt.time < 60 ? S.stormDay : S.stormNight);
        this.c.sfx?.off();
      } else {
        textOut!.puts(S.noTrouble2);
      }
      m.globals.stormCooldown = this.c.sys.rng.random(6) + 10;
      await this.waitClose();
    } else if (it === ItemId.LIME_JUICE) {
      this.smallWin();
      if ((g.weather & Weather.SCURVY) === Weather.SCURVY) {
        g.weather &= ~Weather.SCURVY;
        textOut!.puts(S.scurvyCured);
      } else {
        textOut!.puts(S.good);
      }
      await this.waitClose();
    } else {
      await this.cantUse(m.item(it).kindFlags & ItemFlag.KIND_MASK);
    }
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      if (m.inventory(i) === it) {
        m.setInventory(i, null);
        break;
      }
    }
  },
} satisfies ThisType<Commands>;

export type ItemsMethods = typeof itemsMethods;
