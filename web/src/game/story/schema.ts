// game/story/schema.ts — 剧本文件（web/assets/**/scenario/storyN.json）的格式。
// 剧本 JSON 就是源头：直接手改，由 tools/emu/story_doc_tests.mjs 校验结构、字段名和进度名。
import type { StoryJournalEntry } from "./journal.ts";
import type { StoryWorldChange } from "./world_changes.ts";

export const STORY_FORMAT_VERSION = "uw2-story-v3" as const;
export type StoryAluFn = "add"|"sub"|"mul"|"div"|"or"|"and"|"shr"|"shl";
/** 跨入口的剧情进度名（见 data/story/value_names_*.ts），或只在本次事件里有效的 local.xxx */
export type StoryVariable = string;
export type StorySystemValue = "worldCell"|"year"|"month"|"day"|"currentPort"|"duelHealth"|"hour";

/** 选中世界数据里的一个字段：表名 + 编号 + 字段路径（见 model/story/fields.ts） */
export interface StorySelection {
  readonly collection: string;
  readonly index: StoryExpression;
  readonly property: string;
  /** 数组成员的下标，替换 property 里的 [0] */
  readonly memberIndex?: StoryExpression;
}
export type StoryExpression =
  | number
  | { readonly variableValue: StoryVariable }
  | { readonly flag: string; readonly asMask?: true }
  | { readonly system: StorySystemValue }
  | { readonly property: StorySelection }
  | { readonly selection: StorySelection }
  | { readonly goodsName: StorySelection }
  | { readonly entityIndex: { readonly entity: StoryExpression; readonly collection: string } }
  | { readonly arrayMember: { readonly entity: StoryExpression; readonly collection: string; readonly property: string } }
  | { readonly arithmetic: StoryAluFn; readonly left: StoryExpression; readonly right: StoryExpression };
export type StoryPredicate =
  | { readonly compare: "eq"|"ne"|"ge"|"le"|"gt"|"lt"; readonly left: StoryExpression; readonly right: StoryExpression }
  | { readonly all: readonly StoryPredicate[] }
  | { readonly any: readonly StoryPredicate[] }
  | { readonly invert: StoryPredicate };
export type StoryAssignment =
  | { readonly variable: StoryVariable }
  | { readonly flag: string }
  | { readonly property: StorySelection };
export type StoryStep =
  | { readonly op: "assign"; readonly to: StoryAssignment; readonly expression: StoryExpression }
  | { readonly op: "configure_fleet_ship"; readonly fleet: number; readonly slot: StoryExpression; readonly crew: number; readonly shipType: number; readonly ship: number; readonly flags: number }
  | { readonly op: "observe_story_world"; readonly observation: "tradeRegion"|"opponentFleet"|"barmaidAffection"; readonly entity: StoryExpression; readonly contextBefore: StoryExpression; readonly contextResult: StoryVariable }
  | { readonly op: "assign_ship_record_for_type"; readonly shipType: StoryExpression; readonly result: StoryVariable }
  | { readonly op: "apply_world_change"; readonly change: StoryWorldChange; readonly contextBefore?: StoryExpression; readonly contextResult?: StoryVariable }
  | { readonly op: "set_person_portrait_id"; readonly person: StoryExpression; readonly portraitId: StoryExpression }
  /** 把最近一次展开的文本写进选中的名字字段 */
  | { readonly op: "rename"; readonly selection: StoryExpression }
  | { readonly op: "assess_commission_battle_target" }
  | { readonly op: "if"; readonly predicate: StoryPredicate; readonly then: StoryStep[]; readonly else?: StoryStep[] }
  | { readonly op: "loop"; readonly body: StoryStep[] }
  | { readonly op: "break" }
  | { readonly op: "continue" }
  | { readonly op: "block"; readonly label: string; readonly body: StoryStep[] }
  | { readonly op: "exit"; readonly target: string }
  /** 台词。说话人由头像和正文开头的〔〕决定 */
  | { readonly op: "say"; readonly win?: number; readonly face?: number; readonly portrait?: StoryExpression; readonly text: string; readonly wait?: boolean }
  | { readonly op: "win_open"; readonly win: number }
  | { readonly op: "win_close" }
  | { readonly op: "win_close_all" }
  | { readonly op: "win_select"; readonly win: number }
  | { readonly op: "face"; readonly face: number }
  | { readonly op: "portrait"; readonly expression: StoryExpression }
  | { readonly op: "msg"; readonly text: string }
  /** 只展开文本，不显示（给后面的 rename / ship_name 用） */
  | { readonly op: "msg_expand"; readonly text: string }
  | { readonly op: "wait_key" }
  | { readonly op: "menu"; readonly result: StoryVariable; readonly options: string[] }
  | { readonly op: "music"; readonly song: number }
  | { readonly op: "picture"; readonly pic: number }
  | { readonly op: "yes_no"; readonly result: string }
  | { readonly op: "random"; readonly result: StoryVariable; readonly range: number }
  | { readonly op: "seed_set"; readonly expression: StoryExpression }
  | { readonly op: "seed_get"; readonly result: StoryVariable }
  | { readonly op: "money_set"; readonly amount: StoryExpression }
  | { readonly op: "money_add"; readonly amount: StoryExpression }
  | { readonly op: "money_sub"; readonly amount: StoryExpression }
  | { readonly op: "money_div10000"; readonly result: StoryVariable }
  | { readonly op: "cargo_free"; readonly result: StoryVariable }
  | { readonly op: "cargo_load"; readonly goods: StoryExpression; readonly amount: StoryExpression }
  | { readonly op: "cargo_unload"; readonly goods: StoryExpression; readonly amount: StoryVariable }
  | { readonly op: "find_item_discovery"; readonly item: StoryExpression; readonly lastItem?: number; readonly foundOnly?: true; readonly result: StoryVariable }
  | { readonly op: "ship_new"; readonly type: number; readonly replaceSlot?: number }
  | { readonly op: "ship_name"; readonly text: string }
  | { readonly op: "crew_join"; readonly person: number; readonly personName?: string }
  | { readonly op: "barmaid_love"; readonly girl: number; readonly girlName?: string; readonly amount: number }
  | { readonly op: "resume_fleet"; readonly fleet: StoryExpression }
  | { readonly op: "duel"; readonly person: number; readonly personName?: string; readonly health?: StoryExpression }
  | { readonly op: "sleep"; readonly ticks: number }
  | { readonly op: "screen_op"; readonly mode: number }
  | { readonly op: "discard_item" }
  | { readonly op: "record_journal"; readonly entry: StoryJournalEntry<StoryExpression> }
  | { readonly op: "choose_regional_trade_good"; readonly region: StoryExpression; readonly selectionResult: StoryVariable; readonly goodsResult: StoryVariable }
  | { readonly op: "read_regional_sell_price"; readonly region: StoryExpression; readonly goods: StoryExpression; readonly result: StoryVariable }
  | { readonly op: "guild_job_prompt"; readonly prompt: "transportOffer"|"transportReminder"|"deliveryReminder"|"purchaseOffer"|"purchaseReminder"|"royalPurchaseOffer"|"royalPurchaseReminder"; readonly goods: StoryExpression; readonly quantity: StoryExpression; readonly months: StoryExpression; readonly destination?: StoryExpression; readonly portrait?: StoryExpression }
  | { readonly op: "settle_pirate_tribute"; readonly total: StoryVariable; readonly payment: StoryVariable; readonly remaining: StoryVariable }
  | { readonly op: "voyage_to_algiers" }
  | { readonly op: "sea_fortress_battle"; readonly result: StoryVariable }
  | { readonly op: "refresh_port_building"; readonly building: number }
  | { readonly op: "check_harbor_on_exit" }
  | { readonly op: "ending"; readonly code: number }
  | { readonly op: "next_section" }
  | { readonly op: "next_chapter" }
  | { readonly op: "return0" }
  | { readonly op: "stop" };

export type StoryOp = StoryStep["op"];

/** 主角在 port（0xa3 = 任意港口）进入 building（0xff = 任意建筑）时执行 handler。portLabel / buildingLabel 只是给人看的注释 */
export interface StoryTrigger {
  readonly port: number;
  readonly portLabel: string;
  readonly building: number;
  readonly buildingLabel: string;
  readonly handler: string;
}

export interface StoryHandler {
  readonly steps: StoryStep[];
}

export interface StorySection {
  readonly section: number;
  readonly triggers: StoryTrigger[];
  readonly handlers: Record<string, StoryHandler>;
}

export interface StoryChapter {
  readonly chapter: number;
  readonly sections: Array<StorySection | null>;
}

export interface StoryDoc {
  readonly format: typeof STORY_FORMAT_VERSION;
  readonly id: number;
  readonly title: string;
  readonly campaign: "uw2" | "gaiden";
  readonly chapters: Array<StoryChapter | null>;
}
