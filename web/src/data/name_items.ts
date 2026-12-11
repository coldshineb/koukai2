import { NAME_CATALOG } from "../text/name_catalog.ts";
export { NAME_CATALOG } from "../text/name_catalog.ts";
type NameGroup = "countries" | "goods" | "goodsCategories" | "liquors" | "cannons" | "crewRoles"
  | "skills" | "stats" | "shipSlots" | "hullMaterials" | "figureheads" | "discoveryCategories"
  | "itemCategories" | "titles" | "ottomanTitles";

export function nameItems(ctx: { names?: unknown }, kind: NameGroup): readonly string[] {
  const catalog = ctx.names as Partial<Record<NameGroup, readonly string[]>> | undefined;
  return catalog?.[kind] ?? NAME_CATALOG[kind];
}

// These original tables include a leading entry absent from the catalog.
export const crewRoleItems = (ctx: { names?: unknown }): string[] => ["", ...nameItems(ctx, "crewRoles")];
export const figureheadItems = (ctx: { names?: unknown }): string[] => ["", ...nameItems(ctx, "figureheads")];
// 船厂材料与船首像共享选择编号，保留现有编号顺序。
export const hullMaterialItems = (ctx: { names?: unknown }): string[] => [...nameItems(ctx, "hullMaterials"), ...figureheadItems(ctx)];
export const itemCategoryItems = (ctx: { names?: unknown }): string[] => ["剑", ...nameItems(ctx, "itemCategories")];

/** 剧本按编号引用的专用名称库，不是人物实体编号。 */
export interface GaidenScriptNameSource {
  format: "gaiden-script-names-v2";
  persons: readonly { given: string; family: string }[];
  goodsOverrides: readonly { goodsId: number; name: string }[];
}

export interface GaidenScriptNames {
  persons: readonly { given: string; family: string }[];
  goods: readonly string[];
}

export function expandGaidenScriptNames(source: GaidenScriptNameSource): GaidenScriptNames {
  if (source.format !== "gaiden-script-names-v2") throw new Error("外传剧本名称格式错误");
  const goods: string[] = [...NAME_CATALOG.goods];
  const seen = new Set<number>();
  for (const { goodsId, name } of source.goodsOverrides) {
    if (!Number.isInteger(goodsId) || goodsId < 0 || goodsId >= goods.length || seen.has(goodsId)) {
      throw new Error("外传商品编号无效");
    }
    seen.add(goodsId);
    goods[goodsId] = name;
  }
  return { persons: source.persons, goods };
}
