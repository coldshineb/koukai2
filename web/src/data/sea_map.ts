// data/sea_map.ts — 海上世界地图的尺寸与图块编号

/** 整张世界地图的格数（东西方向首尾相接） */
export const SEA_WORLD_W = 2160;
export const SEA_WORLD_H = 1080;
/** 地图按 24×24 格分块，发现网格、缓冲区都以块为单位 */
export const SEA_CELL = 24;
export const SEA_CELL_COLS = SEA_WORLD_W / SEA_CELL;   // 90
export const SEA_CELL_ROWS = SEA_WORLD_H / SEA_CELL;   // 45
/** WORLDMAP 一页宽 30 块，东西共 3 页 */
export const SEA_PAGE_W = 720;
export const SEA_PAGE_COLS = SEA_PAGE_W / SEA_CELL;    // 30
/** 海图缓冲区：4×4 块 = 96×96 格 */
export const SEA_BUF_W = 96;
export const SEA_BUF_SIZE = SEA_BUF_W * SEA_BUF_W;
/** 缓冲区里用来判定航行的范围（右下留 24 格） */
export const SEA_BUF_INNER = SEA_BUF_W - SEA_CELL;    // 72
/** 缓冲区左上角那一块的最大列 / 行 */
export const SEA_BUF_MAX_COL = SEA_PAGE_COLS - 3;     // 27
export const SEA_BUF_MAX_ROW = SEA_CELL_ROWS - 3;     // 42
/** 赤道所在的 y；格林尼治子午线所在的 x */
export const EQUATOR_Y = 640;
export const GREENWICH_X = 179;

/** 世界地图图块编号 */
export const SeaTile = {
  /** 海图上画成陆地的最小编号（含浅滩） */
  CHART_LAND_MIN: 0x29,
  /** 不小于它的都是陆地，船过不去 */
  LAND_MIN: 0x34,
  /** 可以登陆的平地：热带 / 温带 / 寒带 / 岸边 */
  PLAIN_TROPIC: 0x41,
  PLAIN_TEMPERATE: 0x49,
  PLAIN_POLAR: 0x51,
  PLAIN_SHORE: 0x59,
  /** 0x74..0x7b 港口；其中 0x74 / 0x78 是码头口 */
  PORT_MIN: 0x74,
  PORT_DOCK: 0x74,
  PORT_DOCK_ALT: 0x78,
  /** 0x7c..0x7f 发现物所在的地方 */
  SITE_MIN: 0x7c,
  SITE_END: 0x80,
} as const;

/** 能登陆的平地图块 */
export const isPlainTile = (t: number): boolean =>
  t === SeaTile.PLAIN_TROPIC || t === SeaTile.PLAIN_TEMPERATE || t === SeaTile.PLAIN_POLAR || t === SeaTile.PLAIN_SHORE;
/** 发现物所在的图块 */
export const isSiteTile = (t: number): boolean => t >= SeaTile.SITE_MIN && t < SeaTile.SITE_END;
/** 码头口图块 */
export const isDockTile = (t: number): boolean => t === SeaTile.PORT_DOCK || t === SeaTile.PORT_DOCK_ALT;
