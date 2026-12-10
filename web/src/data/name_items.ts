/** Shared terms from data/names.json, in their original numeric ID order. */
type NameGroup = "countries" | "goods" | "goodsCategories" | "liquors" | "cannons" | "crewRoles"
  | "skills" | "stats" | "shipSlots" | "hullMaterials" | "figureheads" | "discoveryCategories"
  | "itemCategories" | "titles" | "ottomanTitles";

export function nameItems(ctx: { names?: unknown }, kind: NameGroup): readonly string[] {
  const catalog = ctx.names as Partial<Record<NameGroup, readonly string[]>> | undefined;
  return catalog?.[kind] ?? [];
}

// These original tables include a leading entry absent from the catalog.
export const crewRoleItems = (ctx: { names?: unknown }): string[] => ["", ...nameItems(ctx, "crewRoles")];
export const figureheadItems = (ctx: { names?: unknown }): string[] => ["", ...nameItems(ctx, "figureheads")];
// DS:0930 runs directly into the figurehead table; the shipyard uses all 17 indices.
export const hullMaterialItems = (ctx: { names?: unknown }): string[] => [...nameItems(ctx, "hullMaterials"), ...figureheadItems(ctx)];
export const itemCategoryItems = (ctx: { names?: unknown }): string[] => ["劍", ...nameItems(ctx, "itemCategories")];

/** The entry position is the original save/script name-table index, not a person ID. */
export interface GaidenPersonNameRow {
  given: string;
  family: string;
  legacyGiven?: string;
  legacyFamily?: string;
}
export interface GaidenPersonNameTable {
  format: "gaiden-person-names-v2";
  entries: readonly GaidenPersonNameRow[];
}
export interface GaidenGoodsNameRow {
  name: string;
  legacyName?: string;
}
export interface GaidenGoodsNameTable {
  format: "gaiden-goods-names-v2";
  entries: readonly GaidenGoodsNameRow[];
}

/** DOS text byte buffers use the font-compatible spelling when it differs from the GBK original. */
export function legacyGaidenPersonName(table: GaidenPersonNameTable | undefined, index: number, part: "given" | "family"): string {
  const entry = table?.entries[index];
  return (part === "given" ? entry?.legacyGiven ?? entry?.given : entry?.legacyFamily ?? entry?.family) ?? "";
}
