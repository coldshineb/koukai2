// StagePortRenderer 各方法组共用的类型


// renderer/stage_gl/types.ts — WebGL2 实时光影与材质引擎
// 管线结构：
//   Pass 1 (MRT G-Buffer): 2.5D 微距透视地形查表 + 无溢出 64x64 贴图采样 + 立体主角/NPC 公告板与脚底软影
//   Pass 2 (PBR 光照与水面): 切线空间凹凸法线、屏幕空间太阳方向投影、Contact AO、动态波纹/平面水面倒影/高光闪烁、黄昏/夜窗暖灯火溢光、体积光柱与飘浮微尘粒子
//   Pass 3 & 4 (Bloom + Tilt-Shift): 1/4 分辨率 HDR 泛光提取与双向高斯模糊 + 上下移轴景深微距虚化 + ACES 电影级色调映射

export type StageImageSource = HTMLImageElement | ImageBitmap;

export interface StageSprite {
  spriteIdx: number;
  xPx: number;
  yPx: number;
  w: number;
  h: number;
  sortY: number;
  isHero: boolean;
}

export interface StageBuilding {
  xPx: number;
  yPx: number;
  w: number;
  h: number;
  sortY: number;
  uvRect: [number, number, number, number];
}

export interface StageRenderParams {
  vw: number;
  vh: number;
  rw?: number;
  rh?: number;
  mapBytes: Uint8Array;
  mapW: number;
  mapH: number;
  camPxX: number;
  camPxY: number;
  tilePx: number;
  timeSec: number;
  gameTime: number;
  mode: string;
  fade: number;
  heroScreenX: number;
  heroScreenY: number;
  albSheet?: StageImageSource | null;
  nrmSheet?: StageImageSource | null;
  matSheet?: StageImageSource | null;
  charsAlb?: StageImageSource | null;
  charsNrm?: StageImageSource | null;
  sheetCols: number;
  sheetRows: number;
  charsCols: number;
  charsRows: number;
  sprites: StageSprite[];
  bldAlb?: StageImageSource | null;
  bldNrm?: StageImageSource | null;
  bldMat?: StageImageSource | null;
  buildings?: StageBuilding[];
  doorArrows?: StageBuilding[];
  doorArrowAlb?: StageImageSource | null;
  doorArrowNrm?: StageImageSource | null;
  portShips?: StageBuilding[];
  portShipsAlb?: StageImageSource | null;
  portShipsNrm?: StageImageSource | null;
  groundProps?: StageBuilding[];
  uprightProps?: StageBuilding[];
  portPropsAlb?: StageImageSource | null;
  portPropsNrm?: StageImageSource | null;
  groundBytes?: Uint8Array | null;
  groundAtlas?: StageImageSource | null;
  groundNrm?: StageImageSource | null;
  imgUrls?: Partial<Record<string, string | null>>;
  portStyle?: number;
  sceneKind?: "port" | "sea";
  worldOriginPx?: [number, number];
  stormMix?: number;
  heroMoveDir?: [number, number];
  oceanCurrent?: [number, number];
  oceanDrift?: [number, number];
}

export interface TexEntry {
  tex: WebGLTexture;
  imgRef: StageImageSource | Uint8Array | null;
  url?: string;
  w?: number;
  h?: number;
  ver?: number;
}
export type ProgramField =
  | "progTerrain"
  | "progSprite"
  | "progBld"
  | "progLight"
  | "progBloomExt"
  | "progBloomBlur"
  | "progFinal";

export interface ProgramSpec {
  field: ProgramField;
  vs: string;
  fs: string;
}

export interface PendingProgram {
  prog: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
}
