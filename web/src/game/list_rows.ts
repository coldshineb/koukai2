// game/list_rows.ts — 通用清单窗的行文字，以及发现物条目。
// 游戏里只有人物清单（种类 3 / 12）走通用清单窗；港口（5）和人物任命（9）用专门的选择窗。
import type { WorldModel } from "../model/schema_views.ts";
import type { MainColony } from "../text/main_text.ts";
import { cleanText, singleLine as oneLine } from "../text/text_util.ts";
import { warnOnce } from "../platform/warn_once.ts";

export interface ColonyContext {
  portAssets?: { colony?: MainColony[] };
}

/** 第 n 个发现物的名称、图标与说明 */
export function colonyEntry(c: ColonyContext, n: number): MainColony {
  const e = c.portAssets?.colony?.[n];
  if (!e) return { name: "", icon: 0, description: "" };
  return { name: oneLine(e.name), icon: e.icon, description: oneLine(e.description) };
}

export interface ListRowContext {
  state: { model: WorldModel };
}

export class ListRowFormatter {
  constructor(readonly c: ListRowContext) {}

  /** 清单种类 kind 中值 v 的一行文字 */
  text(kind: number, v: number): string {
    if (kind === 3 || kind === 6 || kind === 12) {
      const p = this.c.state.model.person(v);
      return cleanText(`${p.givenName}·${p.familyName}`);
    }
    warnOnce("未知的清单列格式 " + kind);
    return "";
  }
}
