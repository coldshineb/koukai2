// scenes/commands/items.ts — Commands: 随身物、使用道具与海上命令
// 这组方法由 commands.ts 的 mixinMethods 挂到 Commands.prototype 上； 方法里的 this 即 Commands（ThisType）。
import type { Commands } from "../commands.ts";
import { MessageId } from "../../text/message_ids.ts";
import { GameConst, ItemFlag, SeaFlag2, SkillFlag } from "../../model/flags.ts";
import type { ItemView } from "../../model/schema_views.ts";
import { fleetByRef, getWorkState, setSeaCooldown } from "../../model/world_helpers.ts";

export const itemsMethods = {

  // 0fea:32a6 = 13146 随身物 (DS:2e57, 20 格, FF = 空) → [0538], 返回个数
  itemList(): number {
    const m = this.m;
    const P = this.c.persons!;
    let n = 0;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const v = m.inventory(i);
      if (v !== GameConst.EMPTY_SLOT) P[n++] = v;
    }
    return n;
  },

  // 29a4c 随身物
  async belongings(): Promise<void> {
    await this.ui.workbenches.runBelongings?.(this);
  },

  toggleEquipDirect(it: number) {
    const m = this.m;
    const S = this.S;
    const item = m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    if (t >= 7) return { changed: false, text: this.dec(S.noEquip) };
    if (item.kindFlags & ItemFlag.EQUIPPED) {
      item.kindFlags &= ~ItemFlag.EQUIPPED;
      return { changed: true, equipped: false, text: this.dec(S.unequip) };
    }
    const cat = (k: number): number => (k <= 3 ? 0 : k <= 5 ? 1 : k === 6 ? 2 : -1);
    const slot = [0xff, 0xff, 0xff];
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const x = m.inventory(i);
      if (x === GameConst.EMPTY_SLOT) continue;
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
    for (const x of slot) if (x !== 0xff) m.item(x).kindFlags |= ItemFlag.EQUIPPED;
    return { changed: true, equipped: true, text: this.dec(S.equipped) };
  },

  findBestSurveyItem(): { itemId: number; name: string } | null {
    const m = this.m;
    let best: { itemId: number; power: number; name: string } | null = null;
    for (let i = 0; i < GameConst.INV_SLOTS; i++) {
      const id = m.inventory(i);
      if (id === GameConst.EMPTY_SLOT) continue;
      const item = m.item(id);
      if ((item.kindFlags & ItemFlag.KIND_MASK) !== 7) continue;
      if (!best || item.power < best.power) {
        best = { itemId: id, power: item.power, name: this.dec(item.name) };
      }
    }
    return best ? { itemId: best.itemId, name: best.name } : null;
  },

  activeSeaDisasters() {
    const m = this.m;
    const g = m.globals;
    if (g.port !== GameConst.EMPTY_SLOT) return [];
    const hasItem = (id: number): boolean => {
      for (let i = 0; i < GameConst.INV_SLOTS; i++) if (m.inventory(i) === id) return true;
      return false;
    };
    const itemName = (id: number): string => this.dec(m.item(id).name);
    const list: Array<{ kind: "storm" | "rats" | "scurvy"; label: string; itemId: number; hasItem: boolean; itemName: string }> = [];
    if ((g.weather & 0x0f) === 1) list.push({ kind: "storm", label: "暴风雨", itemId: 0x2a, hasItem: hasItem(0x2a), itemName: itemName(0x2a) });
    if (g.weather & 0x10) list.push({ kind: "rats", label: "鼠患", itemId: 0x29, hasItem: hasItem(0x29), itemName: itemName(0x29) });
    if (g.weather & 0x20) list.push({ kind: "scurvy", label: "坏血病", itemId: 0x2b, hasItem: hasItem(0x2b), itemName: itemName(0x2b) });
    return list;
  },

  async runAction(action: string | { type: string; tab?: number; slotKey?: number | "auto"; itemId?: number }): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const atSea = g.port === GameConst.EMPTY_SLOT;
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
        this.c.rt!.time = this.c.rt!.day = this.c.rt!.month = 0xf0;
        this.c.palette!.ending = 0x89;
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
        if (atSea && (g.seaFlags2 & 0x80)) {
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

  // 294d5 佩戴
  async use(it: number): Promise<void> {
    const item = this.m.item(it);
    const t = item.kindFlags & ItemFlag.KIND_MASK;
    switch (t) {
      case 7: return this.useNavi(item);
      case 8: return this.useTool(it);
      case 9: return this.useMedicine(it);
      case 0x0c: return this.p.mapItem?.(it);                                       // 0fea:ded6 = 1dd76 (scenes/sea.js)
      default: return this.cantUse(t);
    }
  },

  // 2962f 用不了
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

  // 298a5 种类 7 (测量用具)
  async useNavi(item: ItemView): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { message, sys } = this.c;
    if (g.port !== GameConst.EMPTY_SLOT) {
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
        this.b.talkPerson(g.hero);                                     // seg0:7f06
        if (H.face & 0x10) {
          message!(MessageId.InexperiencedSurveyor);
          message!(MessageId.SurveyResultConfident);
        } else {
          message!(MessageId.HeroInexperiencedSurveyor);
          message!(MessageId.SurveyResultUncertain);
        }
        await this.waitClose();
        err = (sys.rng.random(100) + 1) & 0xffff;
      }
    }
    const F = fleetByRef(m, this.p.fleet!);
    const s16 = (v: number): number => (v << 16) >> 16;
    const prec = item.power;
    let si = s16(F.x + 0x7bd) % 0x870;
    let di = 0x80;
    const lat = s16(0x280 - F.y);
    if (si > 0x438) {
      di = 0x81;
      si = 0x870 - si;
    }
    const lon = Math.imul(Math.trunc(si / s16(prec * 6)), prec);
    const latv = Math.imul(Math.trunc(s16(Math.abs(lat) << 3) / s16(prec * 0x39)), prec);
    this.smallWin();
    message!(lat >= 0 ? 0x7e : 0x7f, s16(err + latv));
    message!(di, s16(err + lon));
    await this.waitClose();
  },

  // 29852 选测量者
  async pickSurveyor(): Promise<0 | 1> {
    const m = this.m;
    const P = this.c.persons!;
    for (;;) {
      const n = this.b.crewCount();
      const si = await this.b.listSel().select(0x89, n, "指派测量航海者");
      if (si === -1) return 0;
      if (m.person(P[si] & 0xff).skills & SkillFlag.SURVEY) return 1;
      this.smallWin();
      this.c.message!(MessageId.CompanionCannotSurvey);
      await this.waitClose();
    }
  },

  // 29710 种类 8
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

  // 29808 种类 9
  async useMedicine(it: number): Promise<void> {
    const m = this.m;
    const g = m.globals;
    const { textOut } = this.c;
    const S = this.S;
    if (it === 0x29) {
      this.smallWin();
      if ((g.weather & 0x10) === 0x10) {
        g.weather &= 0xef;
        textOut!.puts(S.ratGone);
      } else {
        textOut!.puts(S.noTrouble);
      }
      await this.waitClose();
    } else if (it === 0x2a) {
      this.smallWin();
      if ((g.weather & 0x0f) === 1) {
        g.weather &= 0xf0;
        this.c.palette!.selectTimePalette(this.rt.time, g.port === GameConst.EMPTY_SLOT, g.weather);     // 0fea:98ce = 1976e
        textOut!.puts(this.rt.time >= 0x0c && this.rt.time < 0x3c ? S.stormDay : S.stormNight);
        this.c.sfx?.off();                                             // 297b4: 9888
      } else {
        textOut!.puts(S.noTrouble2);
      }
      setSeaCooldown(m, this.c.sys.rng.random(6) + 0x0a);
      await this.waitClose();
    } else if (it === 0x2b) {
      this.smallWin();
      if ((g.weather & 0x20) === 0x20) {
        g.weather &= 0xdf;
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
        m.setInventory(i, GameConst.EMPTY_SLOT);
        break;
      }
    }
  },
} satisfies ThisType<Commands>;

export type ItemsMethods = typeof itemsMethods;
