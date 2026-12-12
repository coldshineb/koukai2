// game/story/resource.ts — 载入剧本 JSON 时的结构检查。完整校验（字段名、进度名）在 tools/emu/story_doc_tests.mjs。
import { STORY_FORMAT_VERSION, type StoryDoc, type StoryOp, type StoryStep } from "./schema.ts";

export const STORY_OPS: ReadonlySet<StoryOp> = new Set<StoryOp>([
  "assign","configure_fleet_ship","set_person_portrait_id","apply_world_change","observe_story_world","assign_ship_record_for_type","rename","assess_commission_battle_target","if","loop","break","continue","block","exit","say",
  "win_open","win_close","win_close_all","win_select","face","portrait","msg","msg_expand",
  "wait_key","menu","music","picture","yes_no","random","seed_set","seed_get",
  "money_set","money_add","money_sub","money_div10000","cargo_free","cargo_load","cargo_unload",
  "find_item_discovery","ship_new","ship_name","crew_join","barmaid_love","resume_fleet","duel","sleep","screen_op",
  "discard_item","record_journal","choose_regional_trade_good","read_regional_sell_price","guild_job_prompt",
  "settle_pirate_tribute","voyage_to_algiers","sea_fortress_battle","refresh_port_building","check_harbor_on_exit",
  "ending","next_section","next_chapter","return0","stop",
]);

export const STORY_STEP_CHILDREN = ["then", "else", "body"] as const;

function checkSteps(steps: unknown, where: string): void {
  if (!Array.isArray(steps)) throw new Error("剧情指令应为数组：" + where);
  steps.forEach((step, i) => {
    const op = (step as { op?: unknown })?.op;
    if (typeof op !== "string" || !STORY_OPS.has(op as StoryOp)) throw new Error(`未知的剧情指令 ${String(op)}：${where}[${i}]`);
    for (const key of STORY_STEP_CHILDREN) {
      if (key in (step as object)) checkSteps((step as Record<string, unknown>)[key], `${where}[${i}].${key}`);
    }
  });
}

/** 检查格式与指令名后原样返回；触发器必须指向本节存在的 handler。 */
export function parseStoryDoc(raw: unknown): StoryDoc {
  const doc = raw as StoryDoc;
  if (doc?.format !== STORY_FORMAT_VERSION || !Array.isArray(doc.chapters)) throw new Error("无效的剧情文件格式");
  doc.chapters.forEach((ch, chapterIndex) => ch?.sections.forEach((sec, sectionIndex) => {
    if (!sec) return;
    for (const [key, h] of Object.entries(sec.handlers)) checkSteps((h as { steps?: StoryStep[] }).steps, `${doc.id}/${chapterIndex}/${sectionIndex}/${key}`);
    for (const t of sec.triggers) if (!Object.hasOwn(sec.handlers, t.handler)) throw new Error(`触发器指向不存在的 handler：${doc.id}/${chapterIndex}/${sectionIndex}/${t.handler}`);
  }));
  return doc;
}
