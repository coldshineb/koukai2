// renderer/stage_gl.ts — WebGL2 实时光影与材质引擎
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
}

interface TexEntry {
  tex: WebGLTexture;
  imgRef: StageImageSource | Uint8Array | null;
  url?: string;
  w?: number;
  h?: number;
  ver?: number;
}

const VS_QUAD = `#version 300 es
precision highp float;
out vec2 vUV;
void main() {
  vec2 pos = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUV = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}`;

// Pass 1A: 2.5D 微妙透视查表全屏片元渲染港口地形与建筑 (0 接缝，0 图集渗色)
const FS_TERRAIN_GBUF = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
in vec2 vUV;

uniform usampler2D uMapTex;
uniform usampler2D uGroundMapTex;
uniform sampler2D uAlbTex;
uniform sampler2D uNrmTex;
uniform sampler2D uMatTex;
uniform sampler2D uGroundAtlas;
uniform sampler2D uGroundNrmTex;
uniform vec2 uViewSize;
uniform vec2 uCamPx;
uniform vec2 uWorldOriginPx;
uniform vec2 uMapSize;
uniform vec2 uAtlasGrid;
uniform float uTilePx;
uniform float uTiltStrength;
uniform float uIsSea;
uniform float uUseLayoutGround;
uniform float uPortStyle;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNrmHeight;
layout(location = 2) out vec4 outMat;

bool isHazardTile(uint tid) {
  return tid >= 0x30u && tid <= 0x32u;
}

bool isSeaArchTile(uint tid) {
  return tid >= 0x71u && tid <= 0x7fu;
}

void sampleSeaCell(vec2 tc, vec2 ddx, vec2 ddy, out vec4 alb, out vec4 nrm, out vec4 mat, out uint tid) {
  ivec2 mc = clamp(ivec2(floor(tc)), ivec2(0), ivec2(uMapSize) - 1);
  tid = texelFetch(uMapTex, mc, 0).r;
  vec2 texTilePx = vec2(textureSize(uAlbTex, 0)) / uAtlasGrid;
  vec2 halfPx = 0.5 / max(texTilePx, vec2(1.0));
  vec2 padL = clamp(fract(tc), halfPx, 1.0 - halfPx);
  float col = float(tid % uint(uAtlasGrid.x));
  float row = float(tid / uint(uAtlasGrid.x));
  vec2 aUV = (vec2(col, row) + padL) / uAtlasGrid;
  alb = textureGrad(uAlbTex, aUV, ddx, ddy);
  nrm = textureGrad(uNrmTex, aUV, ddx, ddy);
  mat = textureGrad(uMatTex, aUV, ddx, ddy);
}

void evalProcHarborWater(vec2 tc, out vec4 alb, out vec4 nrm, out vec4 mat) {
  float d1 = sin(tc.x * 1.15 + cos(tc.y * 0.95) * 1.3) * 0.5 + 0.5;
  float d2 = cos(tc.x * 0.48 - tc.y * 0.62) * 0.5 + 0.5;
  vec3 wCol = mix(vec3(0.042, 0.195, 0.455), vec3(0.072, 0.275, 0.565), d1 * 0.55 + d2 * 0.45);
  alb = vec4(wCol, 1.0);
  nrm = vec4(0.5, 0.5, 1.0, 0.06);
  mat = vec4(1.0, 0.0, 0.08, 0.0);
}

void main() {
  // vUV.y = 0 在画面底部, 1 在画面顶部; 做柔和 2.5D 微距透视缩放，保持角色中心区域 1:1 比例
  float dyNorm = vUV.y - 0.5;
  float persp = 1.0 / (1.0 - dyNorm * uTiltStrength);
  vec2 centeredPx = (vec2(vUV.x, 1.0 - vUV.y) - 0.5) * uViewSize;
  vec2 warpedPx = vec2(centeredPx.x * persp, centeredPx.y * mix(1.0, persp, 0.72)) + uViewSize * 0.5;
  vec2 worldPx = warpedPx + uCamPx;
  vec2 tileCoord = worldPx / uTilePx;
  vec2 dUVdx = dFdx(tileCoord) / uAtlasGrid;
  vec2 dUVdy = dFdy(tileCoord) / uAtlasGrid;

  vec4 alb, nrm, mat;
  uint tileId;

  if (uUseLayoutGround > 0.5 && uIsSea < 0.5) {
    // 4×4 大尺度径向高斯采样 (半径 ±2 格 ~190px): 彻底圆滑海岸锯齿转角与生物群落边界，零直边方块!
    vec2 gp = tileCoord - 0.5;
    ivec2 gi0 = ivec2(floor(gp));
    vec2 gf = fract(gp);
    float wW = 0.0, wG = 0.0, wS = 0.0, wR = 0.0, wTot = 0.0;
    for (int dy = -1; dy <= 2; dy++) {
      for (int dx = -1; dx <= 2; dx++) {
        vec2 dv = vec2(float(dx), float(dy)) - gf;
        float gw = smoothstep(2.0, 0.0, abs(dv.x)) * smoothstep(2.0, 0.0, abs(dv.y));
        ivec2 mc = clamp(gi0 + ivec2(dx, dy), ivec2(0), ivec2(uMapSize) - 1);
        uint g = texelFetch(uGroundMapTex, mc, 0).r;
        wTot += gw;
        if (g == 0u) wW += gw;
        else if (g == 1u) wG += gw;
        else if (g == 2u) wS += gw;
        else wR += gw;
      }
    }
    wW /= wTot;
    if (wW < 0.992) {
      // 直接基于全周期无缝图集做双尺度旋转混合 (消除 mir1 蝴蝶对称镜像线)
      vec2 tcLand = tileCoord / 4.2;
      vec2 gdx = dFdx(tcLand) * 0.5;
      vec2 gdy = dFdy(tcLand) * 0.5;
      vec2 pLocal = clamp(fract(tcLand) * 0.5, vec2(0.004), vec2(0.496));

      vec2 tcLand2 = vec2(tileCoord.x * 0.8 + tileCoord.y * 0.6, -tileCoord.x * 0.6 + tileCoord.y * 0.8) / 5.7 + vec2(0.37, 0.71);
      vec2 gdx2 = dFdx(tcLand2) * 0.5;
      vec2 gdy2 = dFdy(tcLand2) * 0.5;
      vec2 pLocal2 = clamp(fract(tcLand2) * 0.5, vec2(0.004), vec2(0.496));

      vec2 tcCobble = tileCoord / 2.35;
      vec2 gcdx = dFdx(tcCobble) * 0.5;
      vec2 gcdy = dFdy(tcCobble) * 0.5;
      vec2 pCobble = clamp(fract(tcCobble) * 0.5, vec2(0.004), vec2(0.496));

      vec2 tcMacro = tileCoord * 0.11 + vec2(0.31, 0.67);
      vec2 pMacro = clamp(fract(tcMacro) * 0.5, vec2(0.004), vec2(0.496));

      vec2 qGrass = (uPortStyle < 1.5) ? vec2(0.0, 0.0) : vec2(0.5, 0.0);
      vec2 qCobble = vec2(0.0, 0.5);
      vec2 qSand = vec2(0.5, 0.5);

      vec3 cGrass = mix(
        textureGrad(uGroundAtlas, qGrass + pLocal, gdx, gdy).rgb,
        textureGrad(uGroundAtlas, qGrass + pLocal2, gdx2, gdy2).rgb,
        0.42
      );
      float macroWave = sin(tileCoord.x * 0.55 + tileCoord.y * 0.42) * cos(tileCoord.x * 0.27 - tileCoord.y * 0.61);
      cGrass *= (1.0 + macroWave * 0.045);

      vec3 cCobble = textureGrad(uGroundAtlas, qCobble + pCobble, gcdx, gcdy).rgb;
      vec3 cCobbleM = textureGrad(uGroundAtlas, qCobble + pMacro, gdx * 0.4, gdy * 0.4).rgb;
      cCobble *= (0.94 + 0.12 * dot(cCobbleM, vec3(0.333)));
      if (abs(uPortStyle - 1.0) < 0.4 || abs(uPortStyle - 4.0) < 0.4 || abs(uPortStyle - 5.0) < 0.4) {
        cCobble *= vec3(0.84, 0.87, 0.93);
      }

      vec3 cSand = mix(
        textureGrad(uGroundAtlas, qSand + pLocal, gdx, gdy).rgb,
        textureGrad(uGroundAtlas, qSand + pLocal2, gdx2, gdy2).rgb,
        0.38
      );

      vec3 nGrass = textureGrad(uGroundNrmTex, qGrass + pLocal, gdx, gdy).rgb;
      vec3 nCobble = textureGrad(uGroundNrmTex, qCobble + pCobble, gcdx, gcdy).rgb;
      vec3 nSand = textureGrad(uGroundNrmTex, qSand + pLocal, gdx, gdy).rgb;

      float landSum = max(0.001, (wG + wS + wR));
      float nG = wG / landSum;
      float nS = wS / landSum;
      float nR = wR / landSum;

      float edgeNoise = sin(tileCoord.x * 6.5 + cos(tileCoord.y * 5.9) * 1.6) * 0.09
                      + sin(tileCoord.x * 16.3 - tileCoord.y * 14.9) * 0.05;
      // 道路保持清晰路缘，草坪与沙地超宽柔顺过渡
      float rSharpen = smoothstep(0.34, 0.64, nR + edgeNoise * 0.35);
      float gsSum = max(0.001, nG + nS);
      float gVsS = smoothstep(0.18, 0.82, (nG / gsSum) + edgeNoise * 1.15);

      vec3 baseGS = mix(cSand, cGrass, gVsS);
      vec3 nrmGS = mix(nSand, nGrass, gVsS);
      float roadCrease = 1.0 - smoothstep(0.0, 0.25, abs(rSharpen - 0.5)) * 0.12 * step(0.02, rSharpen) * step(rSharpen, 0.98);
      vec3 landCol = mix(baseGS, cCobble, rSharpen) * roadCrease;
      vec3 landNrm = normalize(mix(nrmGS, nCobble, rSharpen) * 2.0 - 1.0) * 0.5 + 0.5;
      vec4 landMat = vec4(0.0, 0.04, 0.90, 0.0);

      if (wW > 0.008) {
        evalProcHarborWater(tileCoord, alb, nrm, mat);
        // 宽距柔和海岸过渡 + 浅海渐变浪边
        float coastNoise = sin(tileCoord.x * 3.1 + cos(tileCoord.y * 2.7)) * 0.08
                         + cos(tileCoord.x * 7.3 - tileCoord.y * 6.9) * 0.04;
        bool isQuayWall = (rSharpen > 0.58);
        float shoreMix = isQuayWall
          ? smoothstep(0.42, 0.58, wW + coastNoise * 0.25)
          : smoothstep(0.18, 0.82, wW + coastNoise);
        float wallLip = isQuayWall ? (1.0 - smoothstep(0.0, 0.14, abs(wW - 0.50)) * 0.24) : 1.0;
        outColor = vec4(mix(landCol * wallLip, alb.rgb, shoreMix), 1.0);
        outNrmHeight = mix(vec4(landNrm, isQuayWall ? 0.10 : 0.04), nrm, shoreMix);
        outMat = mix(landMat, mat, shoreMix);
      } else {
        outColor = vec4(landCol, 1.0);
        outNrmHeight = vec4(landNrm, 0.04);
        outMat = landMat;
      }
      return;
    }
    evalProcHarborWater(tileCoord, alb, nrm, mat);
    outColor = vec4(alb.rgb, 1.0);
    outNrmHeight = nrm;
    outMat = mat;
    return;
  }

  sampleSeaCell(tileCoord, dUVdx, dUVdy, alb, nrm, mat, tileId);

  // 航行与港内海岸跨图块平滑轮廓重构（保护暗礁/冰山/漩涡及港口与聚落建筑实体本身不糊化；消除 4 采样死区导致的河口/海岸直角错位）
  bool selfProtected = isHazardTile(tileId) || (isSeaArchTile(tileId) && mat.b > 0.85);
  bool allowPortGround = (uIsSea < 0.5) && (nrm.a < 0.12) && ((mat.b < 0.26) || (mat.r > 0.5));
  if ((uIsSea > 0.5 && !selfProtected) || allowPortGround) {
    vec2 wTile = (uIsSea > 0.5) ? (warpedPx + uWorldOriginPx) / uTilePx : tileCoord;
    // 海上使用世界连续格坐标与 2160 格全球周长整数周期频率，消除跨整格/跨零经度线时的海岸线边缘微跳
    float wobble = (uIsSea > 0.5)
      ? (sin(wTile.x * (6.28318530718 * 1478.0 / 2160.0) + wTile.y * 2.9) * 0.024
         + cos(wTile.x * (6.28318530718 * 722.0 / 2160.0) - wTile.y * 4.7) * 0.020)
      : (sin(tileCoord.x * 4.3 + tileCoord.y * 2.9) * 0.024 + cos(tileCoord.x * 2.1 - tileCoord.y * 4.7) * 0.020);
    float r = (uIsSea > 0.5 ? 0.14 : 0.135) + wobble;
    float rd = r * 0.7071;
    vec2 offs[8];
    float ws[8];
    offs[0] = vec2(-r, 0.0);  ws[0] = 0.90;
    offs[1] = vec2( r, 0.0);  ws[1] = 0.90;
    offs[2] = vec2(0.0, -r);  ws[2] = 0.90;
    offs[3] = vec2(0.0,  r);  ws[3] = 0.90;
    offs[4] = vec2(-rd, -rd); ws[4] = 0.65;
    offs[5] = vec2( rd, -rd); ws[5] = 0.65;
    offs[6] = vec2(-rd,  rd); ws[6] = 0.65;
    offs[7] = vec2( rd,  rd); ws[7] = 0.65;

    float wSelf = 0.95;
    float wSum = wSelf;
    float wWater = mat.r * wSelf;
    vec3 watAlbAcc = (mat.r > 0.5) ? alb.rgb * wSelf : vec3(0.0);
    float watCnt = (mat.r > 0.5) ? wSelf : 0.0;
    vec3 lndAlbAcc = (mat.r <= 0.5) ? alb.rgb * wSelf : vec3(0.0);
    float biomeAcc = (mat.r <= 0.5) ? mat.b * wSelf : 0.0;
    float elevAcc = (mat.r <= 0.5) ? nrm.a * wSelf : 0.0;
    float lndCnt = (mat.r <= 0.5) ? wSelf : 0.0;

    for (int i = 0; i < 8; i++) {
      vec4 na, nn, nm;
      uint ntid;
      sampleSeaCell(tileCoord + offs[i], dUVdx, dUVdy, na, nn, nm, ntid);
      if (uIsSea > 0.5 && isHazardTile(ntid)) continue;
      bool nArchStruct = (uIsSea > 0.5) && isSeaArchTile(ntid) && (nm.b > 0.85);
      if (uIsSea < 0.5 && (nn.a >= 0.12 || (nm.b >= 0.26 && nm.r <= 0.5))) continue;
      float wt = ws[i];
      if (nArchStruct) {
        // 海港/村落建筑底座计为绿地陆块权重，避免小岛边缘渗水，同时不将屋顶高光颜色混入周边岸线
        wSum += wt;
        lndAlbAcc += vec3(0.173, 0.447, 0.243) * wt;
        biomeAcc += 0.25 * wt;
        elevAcc += 0.14 * wt;
        lndCnt += wt;
      } else {
        wSum += wt;
        wWater += nm.r * wt;
        if (nm.r > 0.5) {
          watAlbAcc += na.rgb * wt;
          watCnt += wt;
        } else {
          lndAlbAcc += na.rgb * wt;
          biomeAcc += nm.b * wt;
          elevAcc += nn.a * wt;
          lndCnt += wt;
        }
      }
    }
    if (wSum > 0.0) {
      float sw = wWater / wSum;
      if (watCnt > 0.001 && lndCnt > 0.001) {
        float waterBlend = uIsSea > 0.5 ? smoothstep(0.22, 0.58, sw) : smoothstep(0.28, 0.72, sw);
        alb.rgb = mix(lndAlbAcc / lndCnt, watAlbAcc / watCnt, waterBlend);
        mat.b = mix(biomeAcc / lndCnt, 0.08, waterBlend);
        nrm.a = mix(elevAcc / lndCnt, 0.06, waterBlend);
        mat.r = uIsSea > 0.5 ? smoothstep(0.18, 0.68, sw) : smoothstep(0.16, 0.84, sw);
      } else {
        if (mat.r < 0.35 && lndCnt > 0.0) {
          float nbBiome = biomeAcc / lndCnt;
          if (abs(nbBiome - mat.b) > 0.06) {
            alb.rgb = mix(alb.rgb, lndAlbAcc / lndCnt, 0.45);
            mat.b = mix(mat.b, nbBiome, 0.45);
          }
        }
        mat.r = sw;
      }
    }
  }

  outColor = vec4(alb.rgb, 1.0);
  outNrmHeight = nrm;
  outMat = mat;
}`;

// Pass 1B: 角色阴影与直立 2.5D 公告板绘制
const VS_SPRITE = `#version 300 es
precision highp float;
in vec2 aQuad;
uniform vec2 uViewSize;
uniform vec4 uRect; // x, y, w, h (top-left origin pixels)
uniform vec4 uUvRect;
uniform float uTiltStrength;
uniform float uIsShadow;
uniform vec2 uShadowShear;

out vec2 vTexUV;

void main() {
  // 精确反解 2.5D 透视变换，确保角色脚底与阴影严格贴合所在格子
  float footX = uRect.x + uRect.z * 0.5;
  float footY = uRect.y + uRect.w - 3.0;
  float ys = footY;
  for (int it = 0; it < 3; it++) {
    float dy = 0.5 - ys / uViewSize.y;
    float p = 1.0 / (1.0 - dy * uTiltStrength);
    float sy = mix(1.0, p, 0.72);
    ys = uViewSize.y * 0.5 + (footY - uViewSize.y * 0.5) / sy;
  }
  float dyF = 0.5 - ys / uViewSize.y;
  float perspF = 1.0 / (1.0 - dyF * uTiltStrength);
  float xs = uViewSize.x * 0.5 + (footX - uViewSize.x * 0.5) / perspF;
  vec2 projFoot = vec2(xs, ys);

  float invPersp = 1.0 / perspF;
  float uniScale = mix(1.0, invPersp, 0.36);
  float scaleW = uniScale;
  float scaleH = uniScale;

  vec2 localOffset;
  if (uIsShadow > 0.5) {
    float up = 1.0 - aQuad.y;
    localOffset = vec2(
      (aQuad.x - 0.5) * uRect.z * scaleW * 0.56 + up * uShadowShear.x * uRect.z,
      up * uShadowShear.y * uRect.w * 0.18
    );
  } else {
    localOffset = vec2(
      (aQuad.x - 0.5) * uRect.z * scaleW,
      (aQuad.y - 1.0) * uRect.w * scaleH
    );
  }

  vec2 px = projFoot + localOffset;
  vec2 ndc = vec2(px.x / uViewSize.x * 2.0 - 1.0, 1.0 - px.y / uViewSize.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vTexUV = mix(uUvRect.xy, uUvRect.zw, aQuad);
}`;

const FS_SPRITE = `#version 300 es
precision highp float;
in vec2 vTexUV;
uniform sampler2D uCharsAlb;
uniform sampler2D uCharsNrm;
uniform float uIsShadow;
uniform float uIsSea;
uniform float uAlphaCut;

layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNrmHeight;
layout(location = 2) out vec4 outMat;

void main() {
  vec4 alb = texture(uCharsAlb, vTexUV);
  if (alb.a < uAlphaCut) discard;
  if (uIsShadow > 0.5) {
    // 软接地阴影写入暗化与极弱遮蔽 (贴紧脚底与水线，避免向下拉伸出倒影鬼影)
    outColor = vec4(0.06, 0.08, 0.14, alb.a * mix(0.28, 0.20, uIsSea));
    outNrmHeight = vec4(0.5, 0.5, 1.0, 0.0);
    outMat = vec4(0.0, 0.0, 0.0, 0.0);
    return;
  }
  vec4 nrm = texture(uCharsNrm, vTexUV);
  outColor = vec4(alb.rgb, alb.a);
  outNrmHeight = vec4(nrm.rgb, 0.78);
  // 统一写入 0.94 (>0.88) 使航行战船与港内角色均免受地面植被纹理覆盖，保持纯正手绘材质色彩
  outMat = vec4(0.0, 0.0, 0.94, 1.0);
}`;

const VS_BLD = `#version 300 es
precision highp float;
in vec2 aQuad;
uniform vec2 uViewSize;
uniform vec4 uRect; // x, y, w, h (top-left origin pixels)
uniform vec4 uUvRect;
out vec2 vTexUV;
void main() {
  vec2 px = uRect.xy + aQuad * uRect.zw;
  vec2 ndc = vec2(px.x / uViewSize.x * 2.0 - 1.0, 1.0 - px.y / uViewSize.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
  vTexUV = mix(uUvRect.xy, uUvRect.zw, aQuad);
}`;

const FS_BLD = `#version 300 es
precision highp float;
in vec2 vTexUV;
uniform sampler2D uBldAlb;
uniform sampler2D uBldNrm;
uniform sampler2D uBldMat;
uniform float uEntityMode;
uniform float uAlphaCut;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNrmHeight;
layout(location = 2) out vec4 outMat;
void main() {
  vec4 alb = texture(uBldAlb, vTexUV);
  if (alb.a < uAlphaCut) discard;
  vec4 nrm = texture(uBldNrm, vTexUV);
  outColor = vec4(alb.rgb, alb.a);
  if (uEntityMode > 3.5) {
    // 港湾固定停泊帆船：与远海战船一致的 0.78 高度与零自发光，自动产生水面投影与波光倒影
    outNrmHeight = vec4(nrm.rgb, 0.78);
    outMat = vec4(0.0, 0.0, 0.92, 1.0);
  } else if (uEntityMode > 2.5) {
    // 草地立面树木与灌木：零自发光，按法线图 alpha 保留灌木(0.52)到乔木(0.88)的柔和层次投影
    outNrmHeight = vec4(nrm.rgb, clamp(nrm.a, 0.50, 0.90));
    outMat = vec4(0.0, 0.0, 0.92, 1.0);
  } else if (uEntityMode > 1.5) {
    // 贴地野草/蕨类/花丛：低高程 0.06 且零自发光，绝不遮挡或向人物投射硬影
    outNrmHeight = vec4(nrm.rgb, 0.06);
    outMat = vec4(0.0, 0.0, 0.90, 1.0);
  } else if (uEntityMode > 0.5) {
    // 门前入口箭头不写 emissive (0.0)，避免向周围地砖溢光拓印；通过 specStr=0.96 标记维持夜间柔和清晰可见
    outNrmHeight = vec4(nrm.rgb, 0.06);
    outMat = vec4(0.0, 0.0, 0.96, 1.0);
  } else {
    vec4 mat = texture(uBldMat, vTexUV);
    outNrmHeight = vec4(nrm.rgb, max(nrm.a, 0.52));
    outMat = vec4(0.0, mat.g, 0.92, 1.0);
  }
}`;

// Pass 2: 核心实时光影、太阳斜射投影、Contact AO、动态波光水面反射、灯火溢光、体积光束与微尘粒子
const FS_SCENE_LIGHT = `#version 300 es
precision highp float;
in vec2 vUV;

uniform sampler2D uColorTex;
uniform sampler2D uNrmTex;
uniform sampler2D uMatTex;
uniform vec2 uViewSize;
uniform vec2 uCamPx;
uniform vec2 uWorldOriginPx;
uniform float uTimeSec;
uniform float uGameTime; // 0..71
uniform float uNightMix;
uniform float uDawnMix;
uniform float uDuskMix;
uniform float uOvercastMix;
uniform float uIsSea;
uniform float uStormMix;
uniform vec2 uHeroUv;
uniform vec2 uHeroMoveDir;
uniform float uLitDither;

out vec4 fragColor;

const float TAU = 6.28318530718;
const float INV_TAU = 0.15915494309;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float wrapSin(float cyc) {
  return sin(fract(cyc) * TAU);
}

float wrapCos(float cyc) {
  return cos(fract(cyc) * TAU);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// 全球无缝周期噪声：水平晶格严格按 periodX 取模，跨 180° 经线零接缝
float worldNoise(vec2 p, float periodX) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float ix0 = mod(i.x, periodX);
  float ix1 = mod(i.x + 1.0, periodX);
  float a = hash21(vec2(ix0, i.y));
  float b = hash21(vec2(ix1, i.y));
  float c = hash21(vec2(ix0, i.y + 1.0));
  float d = hash21(vec2(ix1, i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float worldFbm2(vec2 p, float periodX) {
  return worldNoise(p, periodX) * 0.65 + worldNoise(p * 2.0, periodX * 2.0) * 0.35;
}

// 高速无网格重复有机树林高度场（全周期平滑域扭曲多频噪点，无需 3×3 嵌套循环，GPU 开销降 5 倍）
float foliageField(vec2 worldPx) {
  vec2 warp = vec2(
    worldNoise(worldPx / 30.0, 2304.0),
    worldNoise(worldPx / 30.0 + vec2(7.4, 3.9), 2304.0)
  ) * 18.0;
  vec2 p = worldPx + warp;
  float macro = worldNoise(p / 24.0, 2880.0);
  float mid   = worldNoise(p / 10.0, 6912.0);
  float fine  = worldNoise(worldPx / 4.0, 17280.0);
  return macro * 0.52 + mid * 0.34 + fine * 0.14;
}

// 港内各向同性有机水波：多角度交叉波 + 域扭曲噪波，彻底消除单向正弦竖条纹与极小 eps 精度噪点
float portWaveHeight(vec2 worldPx, float t) {
  float warp = 0.25 * worldNoise(worldPx / 26.0 + vec2(t * 0.08, -t * 0.06), 2048.0);
  float n1 = worldNoise(worldPx / 14.0 + vec2(t * 0.22 + warp * 0.6, t * 0.14), 4096.0);
  float n2 = worldNoise(worldPx / 7.5 + vec2(-t * 0.26, t * 0.31 - warp * 0.5), 4096.0);
  float s = wrapSin(worldPx.x * (0.060 * INV_TAU) + worldPx.y * (0.020 * INV_TAU) + fract(t * 0.16) + warp * 0.30) * 0.28
          + wrapCos(worldPx.x * (0.036 * INV_TAU) + worldPx.y * (0.052 * INV_TAU) - fract(t * 0.19) - warp * 0.25) * 0.26
          + wrapSin(worldPx.x * (-0.022 * INV_TAU) + worldPx.y * (0.064 * INV_TAU) + fract(t * 0.21)) * 0.24
          + wrapCos(worldPx.x * (-0.058 * INV_TAU) + worldPx.y * (0.032 * INV_TAU) - fract(t * 0.24)) * 0.24
          + wrapSin(worldPx.x * (-0.072 * INV_TAU) - worldPx.y * (0.026 * INV_TAU) + fract(t * 0.27)) * 0.20;
  return n1 * 0.75 + n2 * 0.45 + s * 0.55;
}

vec3 evalWaveNormal(vec2 worldPx, float t) {
  float eps = 1.2;
  float h0 = portWaveHeight(worldPx, t);
  float hx = portWaveHeight(worldPx + vec2(eps, 0.0), t);
  float hy = portWaveHeight(worldPx + vec2(0.0, eps), t);
  vec2 grad = vec2(hx - h0, hy - h0) / eps;
  return normalize(vec3(-grad.x * 0.90, -grad.y * 0.90, 1.0));
}

// 大航海全球洋面连续周期涌浪：全角度各向同性域扭曲，相位严格归约至 [0, 2π) 防止移动端 GPU 精度拍频，并与 69120px 周长严格整数周期无缝对齐
float seaWaveHeight(vec2 worldPx, float t, float amp) {
  float ux = fract(worldPx.x / 69120.0);
  float n1 = worldNoise(worldPx / 45.0 + vec2(t * 0.14, t * 0.08), 1536.0);
  float n2 = worldNoise(worldPx / 20.0 + vec2(-t * 0.19, t * 0.23), 3456.0);
  float s = wrapSin(ux * 310.0 + worldPx.y * (0.011 * INV_TAU) + fract(t * 0.13) + n1 * 0.35) * 0.32
          + wrapCos(ux * 190.0 + worldPx.y * (0.030 * INV_TAU) - fract(t * 0.16) - n1 * 0.30) * 0.28
          + wrapSin(ux * -230.0 + worldPx.y * (0.033 * INV_TAU) + fract(t * 0.18) + n1 * 0.25) * 0.26
          + wrapCos(ux * -480.0 + worldPx.y * (0.018 * INV_TAU) - fract(t * 0.21)) * 0.24
          + wrapSin(ux * 720.0 - worldPx.y * (0.042 * INV_TAU) + fract(t * 0.26)) * 0.16;
  return (n1 * 0.85 + n2 * 0.45 + s * 0.72) * amp;
}

vec3 evalSeaWaveNormal(vec2 worldPx, float t, float amp) {
  float eps = 1.5;
  float h0 = seaWaveHeight(worldPx, t, amp);
  float hx = seaWaveHeight(worldPx + vec2(eps, 0.0), t, amp);
  float hy = seaWaveHeight(worldPx + vec2(0.0, eps), t, amp);
  vec2 grad = vec2(hx - h0, hy - h0) / eps;
  return normalize(vec3(-grad.x * 0.95, -grad.y * 0.95, 1.0));
}

void main() {
  vec4 baseCol = texture(uColorTex, vUV);
  vec4 nrmH = texture(uNrmTex, vUV);
  vec4 mat = texture(uMatTex, vUV);

  vec3 N = normalize(nrmH.rgb * 2.0 - 1.0);
  float elev = nrmH.a;
  float isWater = mat.r;
  float emissive = mat.g;
  float specStr = mat.b;

  // 计算太阳 / 月亮方位与光色（vUV.y 朝上：+y 光从右上方斜照，投出经典左/左下清晰街区与船体阴影）
  vec3 sunDirDay = normalize(vec3(0.76, 0.34, 0.56));
  vec3 sunDirDawn = normalize(vec3(0.84, 0.34, 0.42));
  vec3 sunDirDusk = normalize(vec3(-0.86, 0.32, 0.38));
  vec3 sunDirNight = normalize(vec3(-0.48, 0.52, 0.70));
  vec3 sunDir = normalize(
    sunDirDay * max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix)
    + sunDirDawn * uDawnMix
    + sunDirDusk * uDuskMix
    + sunDirNight * uNightMix
  );

  vec3 sunCol = mix(vec3(1.06, 1.00, 0.90), vec3(1.12, 0.70, 0.50), uDawnMix);
  sunCol = mix(sunCol, vec3(1.24, 0.66, 0.30), uDuskMix);
  sunCol = mix(sunCol, vec3(0.26, 0.36, 0.56), uNightMix);
  sunCol = mix(sunCol, vec3(0.68, 0.74, 0.84), uOvercastMix * 0.70);

  vec3 skyAmb = mix(vec3(0.32, 0.36, 0.43), vec3(0.26, 0.24, 0.39), uDawnMix);
  skyAmb = mix(skyAmb, vec3(0.23, 0.18, 0.34), uDuskMix);
  skyAmb = mix(skyAmb, vec3(0.11, 0.15, 0.25), uNightMix);
  skyAmb = mix(skyAmb, vec3(0.28, 0.33, 0.42), uOvercastMix * 0.65);

  vec2 texel = 1.0 / uViewSize;

  // 1. 连续细腻太阳斜向阴影光线步进（港口 22 步约 34px 利落单层投影；海上短步长表现山林浮雕）
  float sunShadow = 1.0;
  if (elev < 0.36 && uOvercastMix < 0.85) {
    float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec2 rayStep = vec2(sunDir.x, sunDir.y) * texel * mix(1.55, 0.62, uIsSea);
    float maxHit = 0.0;
    for (int s = 1; s <= 22; s++) {
      float fs = float(s) - 0.5 + ign * 0.85;
      vec2 suv = clamp(vUV + rayStep * fs, vec2(0.002), vec2(0.998));
      float sh = texture(uNrmTex, suv).a;
      float needed = elev + fs * mix(0.020, 0.036, uIsSea);
      float occ = smoothstep(needed, needed + 0.13, sh);
      float atten = smoothstep(23.0, 9.0, fs);
      maxHit = max(maxHit, occ * atten * 0.92);
    }
    float shadowFloor = mix(0.32, 0.54, uIsSea);
    shadowFloor = mix(shadowFloor, 0.52, uNightMix * (1.0 - uIsSea));
    sunShadow = clamp(1.0 - maxHit * mix(1.0, 0.40, uOvercastMix), shadowFloor, 1.0);
  }

  // 2. 接触环境光遮蔽 (Contact AO)
  float ao = 1.0;
  if (elev < 0.30) {
    float occ = 0.0;
    for (int k = 0; k < 8; k++) {
      float ang = float(k) * 0.785398;
      vec2 off = vec2(cos(ang), sin(ang)) * texel * mix(7.5, 4.5, uIsSea);
      float nh = texture(uNrmTex, clamp(vUV + off, vec2(0.002), vec2(0.998))).a;
      occ += max(0.0, nh - elev) * 0.13;
    }
    ao = clamp(1.0 - occ, mix(0.56, 0.72, uIsSea), 1.0);
  }

  vec3 viewDir = normalize(vec3(0.0, -0.25, 1.0));
  vec3 albedo = pow(max(baseCol.rgb, vec3(0.001)), vec3(specStr > 0.88 ? 1.04 : 1.18));

  // 海上全球世界像素坐标（严格按 69120px 周长对齐）
  vec2 screenWorldOffset = uIsSea > 0.5 ? uWorldOriginPx : uCamPx;
  vec2 screenPx = vec2(vUV.x * uViewSize.x, (1.0 - vUV.y) * uViewSize.y);
  vec2 worldPx = screenPx + screenWorldOffset;

  // 飘浮积云淡影（让昼间广阔洋面与大陆拥有鲜活天气层次）
  if (uIsSea > 0.5 && uOvercastMix < 0.78 && uNightMix < 0.85) {
    float cNoise = worldFbm2(worldPx / 240.0 + vec2(uTimeSec * 0.022, uTimeSec * 0.009), 288.0);
    float cloudShadow = smoothstep(0.54, 0.82, cNoise) * 0.28 * (1.0 - uOvercastMix) * (1.0 - uNightMix);
    sunShadow *= (1.0 - cloudShadow);
  }

  // 港内低矮地表世界坐标高清重绘：大块错缝石板广场 / 港湾条石码头 / 风成细沙 / 自然草甸集群（彻底告别 32px 重复马赛克砖感）
  if (uIsSea < 0.5 && isWater < 0.30 && elev < 0.16 && specStr < 0.27) {
    if (specStr >= 0.135) {
      bool isQuayPier = specStr >= 0.21;
      vec2 slabSize = isQuayPier ? vec2(32.0, 18.0) : vec2(22.0, 14.0);
      float rowId = floor(worldPx.y / slabSize.y);
      vec2 cellUv = vec2(mod(worldPx.x + mod(rowId, 2.0) * slabSize.x * 0.5, slabSize.x) / slabSize.x, mod(worldPx.y, slabSize.y) / slabSize.y);
      float colId = floor((worldPx.x + mod(rowId, 2.0) * slabSize.x * 0.5) / slabSize.x);
      float slabRnd = hash21(vec2(colId, rowId));
      float dEdge = min(min(cellUv.x, 1.0 - cellUv.x) * slabSize.x, min(cellUv.y, 1.0 - cellUv.y) * slabSize.y);
      float mortar = 1.0 - smoothstep(0.6, 2.1, dEdge);
      vec2 bevelDir = vec2(
        cellUv.x < 0.12 ? -1.0 : (cellUv.x > 0.88 ? 1.0 : 0.0),
        cellUv.y < 0.16 ? 1.0 : (cellUv.y > 0.84 ? -1.0 : 0.0)
      );
      N = normalize(N + vec3(bevelDir * (1.0 - mortar) * 0.12, 0.0));
      float stoneGrain = worldFbm2(worldPx / 7.0, 4096.0);
      vec3 toneVar = mix(vec3(0.93, 0.92, 0.90), vec3(1.06, 1.04, 1.01), slabRnd) * (0.94 + 0.12 * stoneGrain);
      vec3 stoneCol = albedo * toneVar;
      stoneCol = mix(stoneCol, stoneCol * 0.62, mortar * (isQuayPier ? 0.65 : 0.55));
      albedo = mix(albedo, stoneCol, isQuayPier ? 0.85 : 0.82);
    } else if (specStr < 0.065) {
      float isGreenLawn = smoothstep(0.015, 0.085, baseCol.g - baseCol.r * 0.96);
      if (isGreenLawn > 0.02) {
        float f0 = foliageField(worldPx * 0.42);
        float tuft = worldFbm2(worldPx / 18.0, 1440.0);
        float glade = smoothstep(0.28, 0.72, worldFbm2(worldPx / 88.0, 576.0));
        float grassShade = mix(0.84, 1.12, clamp(f0 * 0.52 + tuft * 0.32 + glade * 0.28, 0.0, 1.0));
        vec3 warmMeadow = albedo * grassShade * vec3(0.95, 1.02, 0.90);
        albedo = mix(albedo, warmMeadow, isGreenLawn * 0.78);
      }
    } else {
      // 自然细腻沙漠/沙滩矿物细纹
      float ripple = worldFbm2(worldPx * vec2(0.045, 0.11), 2048.0);
      float grit = worldNoise(worldPx / 4.0, 13824.0);
      vec3 sandVar = albedo * mix(0.94, 1.05, ripple * 0.68 + grit * 0.32);
      albedo = mix(albedo, sandVar, 0.45);
    }
  } else if (uIsSea < 0.5 && isWater < 0.30 && elev >= 0.35 && specStr < 0.88) {
    // 港内实体建筑/城墙世界坐标手绘风化质感：打破 64px 重复砖瓦克隆感，增加墙面钙化/暖冷矿物色变与凿石微法线
    float bMacro = worldFbm2(worldPx / 46.0, 2048.0);
    float bGrain = worldNoise(worldPx / 3.5, 13824.0);
    float gX = worldNoise((worldPx + vec2(2.0, 0.0)) / 3.5, 13824.0) - bGrain;
    float gY = worldNoise((worldPx - vec2(0.0, 2.0)) / 3.5, 13824.0) - bGrain;
    N = normalize(N + vec3(-gX, -gY, 0.0) * 0.14);
    vec3 mineralTint = mix(vec3(0.93, 0.94, 0.97), vec3(1.06, 1.02, 0.96), bMacro) * (0.95 + 0.10 * bGrain);
    albedo = mix(albedo, albedo * mineralTint, 0.68);
  }

  // 海上无重复世界坐标自然生态重绘：森林立体圆冠、林间阳光草甸、金色流动沙丘（全程平滑权重过渡，绝无跳变切线）
  if (uIsSea > 0.5 && isWater < 0.45 && specStr > 0.14 && specStr < 0.88) {
    float forestW = 1.0 - smoothstep(0.28, 0.50, specStr);
    float duneW = smoothstep(0.38, 0.58, specStr) * (1.0 - smoothstep(0.66, 0.76, specStr));
    if (forestW > 0.02) {
      float f0 = foliageField(worldPx);
      float fx = foliageField(worldPx + vec2(2.0, 0.0));
      float fy = foliageField(worldPx - vec2(0.0, 2.0));
      float glade = smoothstep(0.45, 0.75, worldFbm2(worldPx / 120.0, 576.0));
      float canopyH = clamp(f0 - glade * 0.42, 0.0, 1.0);
      vec2 gradT = vec2(fx - f0, fy - f0) * (1.15 * mix(1.0, 0.22, glade)) * forestW;
      N = normalize(N + vec3(-gradT.x, -gradT.y, 0.0));

      float macroTint = worldFbm2(worldPx / 48.0, 1440.0);
      vec3 deepWood = vec3(0.11, 0.27, 0.13);
      vec3 lushCanopy = mix(vec3(0.17, 0.40, 0.16), vec3(0.26, 0.49, 0.20), macroTint);
      vec3 sunlitCrown = vec3(0.35, 0.58, 0.23);
      vec3 meadow = mix(vec3(0.24, 0.46, 0.19), vec3(0.35, 0.55, 0.24), macroTint);

      vec3 treeCol = mix(deepWood, lushCanopy, smoothstep(0.20, 0.62, canopyH));
      treeCol = mix(treeCol, sunlitCrown, smoothstep(0.62, 0.90, canopyH));
      vec3 procForest = mix(treeCol, meadow, glade * 0.75);
      float isGreenish = smoothstep(-0.02, 0.05, baseCol.g - baseCol.r * 0.88);
      albedo = mix(albedo, procForest, isGreenish * 0.82 * forestW * (1.0 - isWater));
    }
    if (duneW > 0.02) {
      // 有机扭曲的撒哈拉错落风成沙丘与砾漠细节（取代单调斜向正弦条纹）
      float warpA = worldFbm2(worldPx / 80.0, 864.0) * 3.8;
      float warpB = worldFbm2(worldPx / 24.0 + vec2(5.1, 2.7), 2880.0) * 1.4;
      float wx = worldPx.x * (6.28318530718 / 69120.0);
      float ridgeA = 1.0 - abs(sin(wx * 540.0 + worldPx.y * 0.038 + warpA));
      float ridgeB = 1.0 - abs(cos(wx * 1080.0 - worldPx.y * 0.028 + warpB));
      float d0 = ridgeA * 0.62 + ridgeB * 0.38;
      float dx = (1.0 - abs(sin((worldPx.x + 2.0) * (6.28318530718 / 69120.0) * 540.0 + worldPx.y * 0.038 + warpA))) * 0.62
               + (1.0 - abs(cos((worldPx.x + 2.0) * (6.28318530718 / 69120.0) * 1080.0 - worldPx.y * 0.028 + warpB))) * 0.38;
      float dy = (1.0 - abs(sin(wx * 540.0 + (worldPx.y - 2.0) * 0.038 + warpA))) * 0.62
               + (1.0 - abs(cos(wx * 1080.0 - (worldPx.y - 2.0) * 0.028 + warpB))) * 0.38;
      float sandGrit = worldNoise(worldPx / 5.0, 13824.0);
      N = normalize(N + vec3(-(dx - d0) * 0.65, -(dy - d0) * 0.65, 0.0) * duneW);
      vec3 duneShadow = vec3(0.56, 0.42, 0.25);
      vec3 duneCrest = mix(vec3(0.74, 0.60, 0.38), vec3(0.80, 0.66, 0.43), sandGrit);
      vec3 warmSand = mix(duneShadow, duneCrest, smoothstep(0.28, 0.85, d0));
      albedo = mix(albedo, warmSand, 0.56 * duneW * (1.0 - isWater));
    }
  }

  vec3 lit = vec3(0.0);
  if (isWater < 0.96) {
    // 4. 固体地形与建筑：立体凹凸法线漫反射 + 微光泽高光 + 半球环境光 + 阴影
    float ndotlS = max(dot(N, sunDir), 0.0);
    float rimS = pow(1.0 - max(dot(N, viewDir), 0.0), 2.2) * (0.14 + 0.18 * uDuskMix + 0.12 * uDawnMix);
    vec3 halfVecS = normalize(sunDir + viewDir);
    float matSpec = specStr > 0.88 ? mix(0.03, 0.10, uIsSea) : specStr;
    float specPow = mix(12.0, 44.0, matSpec);
    float spec = pow(max(dot(N, halfVecS), 0.0), specPow) * matSpec * 0.45;
    vec3 direct = sunCol * (ndotlS * 0.95 + spec) * sunShadow;
    float ambShadow = mix(0.66, 1.0, sunShadow);
    vec3 groundBounce = vec3(0.08, 0.06, 0.04) * (1.0 - uNightMix * 0.88);
    vec3 ambient = skyAmb * (0.78 + 0.22 * N.z) * ao * ambShadow + groundBounce * max(0.0, -N.y) * ao * ambShadow;
    lit = albedo * (ambient + direct) + sunCol * rimS * sunShadow;
    if (specStr > 0.955) {
      // 门前入口箭头夜间保持柔和清晰的原本金色，零外溢光晕与拓印
      lit = mix(lit, albedo * 0.88, uNightMix * 0.52 + uDuskMix * 0.20);
    }
  }
  if (isWater > 0.04) {
    // 3. 动态高清海水：港口微波 vs 远海长涌 + 动态岸浪 + 船只V字白浪尾迹 (与陆地海岸平滑混溶，绝无硬切线)
    vec3 wN = uIsSea > 0.5
      ? evalSeaWaveNormal(worldPx, uTimeSec * (1.0 + uStormMix * 0.9), 1.0 + uStormMix * 0.85)
      : evalWaveNormal(worldPx, uTimeSec);
    vec3 surfN = normalize(mix(N, wN, 0.92));

    float deepMask = smoothstep(0.45, 0.95, isWater);
    vec3 pureOcean = uIsSea > 0.5 ? vec3(0.052, 0.24, 0.55) : vec3(0.032, 0.165, 0.42);
    if (uIsSea > 0.5) {
      float depthVar = worldFbm2(worldPx / 120.0, 576.0);
      pureOcean = mix(vec3(0.032, 0.17, 0.45), vec3(0.068, 0.28, 0.60), depthVar);
      pureOcean = mix(pureOcean, vec3(0.028, 0.11, 0.26), uStormMix * 0.72);
    }
    vec3 oceanAlbedo = mix(albedo, pureOcean, deepMask * mix(0.62, 0.56, uIsSea));
    float surfFoam = 0.0;
    if (uIsSea > 0.5) {
      float crestShade = clamp((wN.x + wN.y) * 0.30, -0.14, 0.24);
      oceanAlbedo *= 1.0 + crestShade * deepMask;

      // 近岸呼吸式动态拍岸白浪动画 + 透亮翡翠浅滩
      if (isWater < 0.78) {
        float wJitter = worldFbm2(worldPx / 24.0, 2880.0);
        float surfWave = sin(isWater * 26.0 + uTimeSec * 2.3 + wJitter * 3.0);
        float shoreEnv = smoothstep(0.05, 0.22, isWater) * (1.0 - smoothstep(0.34, 0.76, isWater));
        surfFoam = smoothstep(0.32, 0.90, surfWave) * shoreEnv * 0.72;
        float shelfTint = smoothstep(0.04, 0.35, isWater) * (1.0 - smoothstep(0.35, 0.78, isWater));
        oceanAlbedo = mix(oceanAlbedo, vec3(0.11, 0.46, 0.62), shelfTint * 0.45);
      }

      // 旗舰航行实时 V 字船尾散沫浪迹（用高频噪点打碎直线条，形成真实海面泡沫波纹）
      if (length(uHeroMoveDir) > 0.1) {
        vec2 heroPx = vec2(uHeroUv.x * uViewSize.x, (1.0 - uHeroUv.y) * uViewSize.y) + vec2(0.0, 6.0);
        vec2 rel = screenPx - heroPx;
        vec2 back = -normalize(uHeroMoveDir);
        vec2 side = vec2(-back.y, back.x);
        float b = dot(rel, back);
        float s = dot(rel, side);
        if (b > 4.0 && b < 88.0) {
          float wNoise1 = worldNoise(worldPx / 5.0 - uHeroMoveDir * uTimeSec * 2.2, 13824.0);
          float wNoise2 = worldNoise(worldPx / 10.0 - uHeroMoveDir * uTimeSec * 1.4, 6912.0);
          float froth = smoothstep(0.28, 0.78, wNoise1 * 0.65 + wNoise2 * 0.45);
          float armWidth = mix(3.2, 8.5, clamp(b / 80.0, 0.0, 1.0));
          float arm = abs(abs(s) - (5.0 + b * 0.34 + (wNoise2 - 0.5) * 4.5));
          float vArm = smoothstep(armWidth, 0.5, arm) * smoothstep(4.0, 14.0, b) * (1.0 - smoothstep(18.0, 86.0, b));
          float centerWake = smoothstep(6.5, 0.8, abs(s)) * (1.0 - smoothstep(8.0, 58.0, b)) * 0.60;
          float ripple = 0.55 + 0.45 * sin(b * 0.42 - uTimeSec * 6.0 + wNoise2 * 4.0);
          surfFoam = max(surfFoam, clamp((vArm + centerWake) * froth * ripple * 0.92, 0.0, 0.78));
        }
      }

      // 暴风雨白沫浪峰
      if (uStormMix > 0.1) {
        float foam = smoothstep(0.20, 0.48, wN.y - abs(wN.x) * 0.4) * uStormMix * deepMask;
        surfFoam = max(surfFoam, foam * 0.52);
      }
      oceanAlbedo = mix(oceanAlbedo, vec3(0.76, 0.88, 0.94), surfFoam * (1.0 - uNightMix * 0.45));
    } else if (isWater < 0.86) {
      // 港内浅水：柔顺翡翠近岸透色与轻柔防波堤拍岸白浪（告别生硬锯齿白花）
      float wJitter = worldFbm2(worldPx / 18.0, 2880.0);
      float surfWave = sin(isWater * 20.0 + uTimeSec * 2.0 + wJitter * 2.6);
      float shoreEnv = smoothstep(0.04, 0.24, isWater) * (1.0 - smoothstep(0.38, 0.80, isWater));
      surfFoam = smoothstep(0.38, 0.92, surfWave) * shoreEnv * 0.48;
      float shelfTint = smoothstep(0.04, 0.36, isWater) * (1.0 - smoothstep(0.38, 0.82, isWater));
      oceanAlbedo = mix(oceanAlbedo, vec3(0.10, 0.44, 0.60), shelfTint * 0.52);
      oceanAlbedo = mix(oceanAlbedo, vec3(0.84, 0.94, 0.98), surfFoam * (1.0 - uNightMix * 0.45));
    }

    // 平面反射采样上方岸堤/船只/灯火
    vec2 reflOffset = vec2(surfN.x * 0.016, 0.048 + surfN.y * 0.012);
    vec2 reflUV = clamp(vUV + reflOffset, vec2(0.004), vec2(0.996));
    vec3 reflCol = texture(uColorTex, reflUV).rgb;
    float reflMatWater = texture(uMatTex, reflUV).r;
    float reflEm = texture(uMatTex, reflUV).g;

    vec3 skyRefl = mix(vec3(0.26, 0.56, 0.90), vec3(0.92, 0.52, 0.34), uDuskMix);
    skyRefl = mix(skyRefl, vec3(0.84, 0.62, 0.70), uDawnMix);
    skyRefl = mix(skyRefl, vec3(0.045, 0.085, 0.19), uNightMix);
    skyRefl = mix(skyRefl, vec3(0.22, 0.28, 0.36), uOvercastMix * 0.75);
    vec3 envRefl = mix(reflCol * mix(0.68, 0.36, uNightMix), skyRefl, clamp(reflMatWater * 0.85 + 0.38, 0.34, 0.90));
    envRefl += vec3(1.15, 0.66, 0.22) * reflEm * (uNightMix * 1.1 + uDuskMix * 0.55);

    vec3 waterLightDir = normalize(vec3(sunDir.x * 0.75, 0.72, 0.42));
    vec3 waterHalf = normalize(waterLightDir + vec3(0.0, -0.35, 1.0));
    float specBase = max(dot(wN, waterHalf), 0.0);
    float sparkle = pow(specBase, mix(220.0, 260.0, uIsSea)) * mix(3.2, 1.85, uIsSea);
    float waveCrest = smoothstep(mix(0.92, 0.90, uIsSea), 0.995, specBase) * mix(0.45, 0.34, uIsSea);
    float glintScale = mix(0.85, 0.42, uNightMix) * (1.0 - 0.75 * uOvercastMix);

    float ndotl = max(dot(surfN, sunDir), 0.0);
    float fresnel = pow(1.0 - max(dot(surfN, viewDir), 0.0), 2.6) * 0.42 + 0.14;
    float waterAmbOcc = mix(0.62, 1.0, sunShadow);
    vec3 waterBase = oceanAlbedo * (skyAmb * mix(1.25, 1.50, uIsSea) * waterAmbOcc + sunCol * ndotl * mix(0.68, 0.88, uIsSea) * sunShadow) * ao;
    vec3 waterLit = mix(waterBase, envRefl * mix(0.72, 1.0, sunShadow), fresnel * (1.0 - surfFoam * 0.7)) + sunCol * (sparkle + waveCrest) * glintScale * sunShadow;
    float waterMix = smoothstep(0.06, 0.68, isWater);
    lit = mix(lit, waterLit, waterMix);
  }

  // 5. 黄昏与夜晚：暖色发光铭牌/窗灯 + 平滑紧致高斯近距柔光（彻底摒弃旧版 ±22px 稀疏 3×3 拓印采样）+ 主角提灯照明
  float lanternPhase = uNightMix * 1.0 + uDuskMix * 0.52 + uDawnMix * 0.25;
  if (lanternPhase > 0.02) {
    float flicker = 0.95 + 0.05 * sin(uTimeSec * 4.5 + vUV.x * 40.0 + vUV.y * 30.0);
    vec3 emTint = mix(vec3(1.18, 0.78, 0.36), albedo * 1.15 + vec3(0.10, 0.08, 0.04), 0.62);
    lit += emTint * emissive * lanternPhase * 0.78 * flicker;

    // 12-tap 黄金角旋转高斯近距溢光（半径 2..8.5px，零离散拓印影）
    float spillIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float baseAng = spillIgn * TAU;
    float spillSum = 0.0;
    float spillW = 0.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 12.0) * 8.5;
      float ang = baseAng + fi * 2.39996323;
      vec2 suv = clamp(vUV + vec2(cos(ang), sin(ang)) * texel * r, vec2(0.002), vec2(0.998));
      float w = exp(-(r * r) / 22.0);
      spillSum += texture(uMatTex, suv).g * w;
      spillW += w;
    }
    float spillDamp = 1.0 - smoothstep(0.08, 0.42, emissive);
    lit += albedo * vec3(1.05, 0.66, 0.30) * (spillSum / max(spillW, 0.001)) * lanternPhase * 0.42 * flicker * spillDamp;

    // 玩家身边提灯暖光圈（海上仅微弱照亮船身附近避免深海刺眼探照光斑）
    vec2 dHero = (vUV - uHeroUv) * vec2(uViewSize.x / uViewSize.y, 1.0);
    float glowRadius = mix(32.0, 240.0, uIsSea);
    float glowAmt = mix(uNightMix * 0.92 + uDuskMix * 0.25, uNightMix * 0.42 + uDuskMix * 0.14, uIsSea);
    float heroGlow = exp(-dot(dHero, dHero) * glowRadius) * glowAmt;
    lit += albedo * vec3(1.25, 0.84, 0.44) * heroGlow;
  }

  // 6. 大气斜向体积阳光束 (God Rays) & 稀疏柔光浮尘粒子
  if (uNightMix < 0.85 && uOvercastMix < 0.8) {
    float rayCoord = (vUV.x * 0.72 + (1.0 - vUV.y) * 0.55) * 9.0 - uTimeSec * 0.14;
    float shafts = pow(max(0.0, sin(rayCoord) * 0.5 + 0.5), 3.0) * vnoise(vec2(rayCoord * 1.3, uTimeSec * 0.18));
    float cornerMask = smoothstep(0.0, 0.85, vUV.y) * smoothstep(1.0, 0.1, vUV.x);
    vec3 rayCol = mix(vec3(0.42, 0.36, 0.24), vec3(0.65, 0.36, 0.16), uDuskMix);
    lit += rayCol * shafts * cornerMask * (0.06 - 0.04 * uNightMix);
  }

  // 稀疏微光浮尘 / 夜晚萤火 (仅港内近景开启，远海大地图保持清晰视野)
  if (uIsSea < 0.5) {
    vec2 pCoord = vUV * vec2(12.0, 7.0) + vec2(uTimeSec * 0.10, -uTimeSec * 0.06);
    vec2 cell = floor(pCoord);
    vec2 fcell = fract(pCoord);
    float rnd = hash21(cell);
    if (rnd > 0.89) {
      vec2 center = vec2(0.5) + 0.26 * vec2(sin(uTimeSec * 0.85 + rnd * 25.0), cos(uTimeSec * 0.65 + rnd * 19.0));
      float dist = length(fcell - center);
      float mote = smoothstep(0.075, 0.0, dist) * (0.35 + 0.65 * sin(uTimeSec * 2.0 + rnd * 30.0));
      vec3 moteCol = mix(vec3(1.10, 0.92, 0.58), vec3(1.30, 0.76, 0.26), uNightMix + uDuskMix * 0.5);
      lit += moteCol * mote * (0.12 + 0.30 * (uNightMix + uDuskMix));
    }
  }

  // 远海北部地平线柔和空气透视薄雾（提升微缩大地图纵向空间感）
  if (uIsSea > 0.5) {
    float horizonFog = smoothstep(0.76, 1.0, vUV.y) * 0.08 * (1.0 - uNightMix * 0.55);
    vec3 fogCol = mix(vec3(0.42, 0.64, 0.86), vec3(0.76, 0.46, 0.36), uDuskMix);
    fogCol = mix(fogCol, vec3(0.74, 0.58, 0.66), uDawnMix);
    lit = mix(lit, fogCol, horizonFog);
  }

  // 半档 HDR 打包到渲染目标（支持 RGBA16F 时零量化；RGBA8 回退时叠加蓝噪点微抖动消除暗海面横向色阶条纹）
  float litIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 outLit = clamp(lit * 0.5 + (litIgn - 0.5) * uLitDither, 0.0, 1.0);
  fragColor = vec4(outLit, 1.0);
}`;

// Pass 3: HDR 高光阈值抽取 & 双向高斯模糊 (Bloom)
const FS_BLOOM_EXTRACT = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uLitTex;
out vec4 fragColor;
void main() {
  vec3 c = texture(uLitTex, vUV).rgb * 2.0; // 解包 [0..2] HDR
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = smoothstep(1.06, 1.65, lum);
  fragColor = vec4(c * soft * 0.5, 1.0);
}`;

const FS_BLOOM_BLUR = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uDir; // texel * dir
out vec4 fragColor;
void main() {
  vec3 acc = texture(uTex, vUV).rgb * 0.227027;
  acc += texture(uTex, vUV + uDir * 1.384615).rgb * 0.316216;
  acc += texture(uTex, vUV - uDir * 1.384615).rgb * 0.316216;
  acc += texture(uTex, vUV + uDir * 3.230769).rgb * 0.070270;
  acc += texture(uTex, vUV - uDir * 3.230769).rgb * 0.070270;
  fragColor = vec4(acc, 1.0);
}`;

// Pass 4: 最终合成 (移轴微距 Tilt-Shift DoF + HDR Bloom 叠加 + ACES Filmic 胶片曲线 + 渐隐淡出 + 暗角)
const FS_FINAL = `#version 300 es
precision highp float;
in vec2 vUV;
uniform sampler2D uLitTex;
uniform sampler2D uBloomTex;
uniform vec2 uViewSize;
uniform float uFade;
uniform float uDofStrength;

out vec4 fragColor;

vec3 acesFilm(vec3 x) {
  float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  // 移轴景深：上下边缘柔化如微缩沙盘，中景焦点区 100% 锐利！
  float focusDist = max(0.0, abs(vUV.y - 0.50) - 0.22) / 0.28;
  float coc = smoothstep(0.0, 1.0, focusDist) * uDofStrength;

  vec3 hdr;
  if (coc > 0.02) {
    vec2 rad = (coc * 1.35) / uViewSize;
    vec3 sum = texture(uLitTex, vUV).rgb;
    sum += texture(uLitTex, vUV + vec2(rad.x, 0.0)).rgb;
    sum += texture(uLitTex, vUV - vec2(rad.x, 0.0)).rgb;
    sum += texture(uLitTex, vUV + vec2(0.0, rad.y)).rgb;
    sum += texture(uLitTex, vUV - vec2(0.0, rad.y)).rgb;
    sum += texture(uLitTex, vUV + vec2(rad.x, rad.y) * 0.7).rgb;
    sum += texture(uLitTex, vUV + vec2(-rad.x, rad.y) * 0.7).rgb;
    sum += texture(uLitTex, vUV + vec2(rad.x, -rad.y) * 0.7).rgb;
    sum += texture(uLitTex, vUV + vec2(-rad.x, -rad.y) * 0.7).rgb;
    hdr = (sum / 9.0) * 2.0;
  } else {
    hdr = texture(uLitTex, vUV).rgb * 2.0;
  }

  vec3 bloom = texture(uBloomTex, vUV).rgb * 2.0;
  hdr += bloom * 0.38;

  // ACES Filmic 色调映射 + 电影级微暗角
  vec3 mapped = acesFilm(hdr * 0.95);
  // 微弱 S 型质感对比与暖高光微润色
  mapped = mix(mapped, mapped * mapped * (3.0 - 2.0 * mapped), 0.18);

  vec2 vig = vUV - 0.5;
  float vigMul = 1.0 - dot(vig, vig) * 0.42;
  mapped *= clamp(vigMul, 0.65, 1.0) * uFade;

  float finalIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  mapped = clamp(mapped + (finalIgn - 0.5) / 255.0, 0.0, 1.0);
  fragColor = vec4(mapped, 1.0);
}`;

interface PendingProgram {
  prog: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
}

function startProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): PendingProgram {
  const vs = gl.createShader(gl.VERTEX_SHADER)!;
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);

  const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);

  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  return { prog, vs, fs };
}

function finalizeProgram(gl: WebGL2RenderingContext, item: PendingProgram): void {
  const { prog, vs, fs } = item;
  const linked = gl.getProgramParameter(prog, gl.LINK_STATUS);
  if (!linked) {
    const vsOk = gl.getShaderParameter(vs, gl.COMPILE_STATUS);
    const fsOk = gl.getShaderParameter(fs, gl.COMPILE_STATUS);
    const errMsg = !vsOk
      ? `GL VS compile error: ${gl.getShaderInfoLog(vs)}`
      : !fsOk
        ? `GL FS compile error: ${gl.getShaderInfoLog(fs)}`
        : `GL Program link error: ${gl.getProgramInfoLog(prog)}`;
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    gl.deleteProgram(prog);
    throw new Error(errMsg);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
}

function createRgbaTex(gl: WebGL2RenderingContext, w: number, h: number, linear: boolean): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function createLitTarget(gl: WebGL2RenderingContext, w: number, h: number): { tex: WebGLTexture; fbo: WebGLFramebuffer; isFloat: boolean } {
  gl.getExtension("EXT_color_buffer_half_float");
  gl.getExtension("EXT_color_buffer_float");
  for (const useFloat of [true, false]) {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      useFloat ? gl.RGBA16F : gl.RGBA8,
      w,
      h,
      0,
      gl.RGBA,
      useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      return { tex, fbo, isFloat: useFloat };
    }
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
  }
  throw new Error("GL failed to allocate lit framebuffer");
}

export class StagePortRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly gl: WebGL2RenderingContext;
  private vw = 0;
  private vh = 0;
  private vao!: WebGLVertexArrayObject;
  private spriteVao!: WebGLVertexArrayObject;
  private spriteVbo: WebGLBuffer | null = null;

  private progTerrain!: WebGLProgram;
  private progSprite!: WebGLProgram;
  private progBld!: WebGLProgram;
  private progLight!: WebGLProgram;
  private progBloomExt!: WebGLProgram;
  private progBloomBlur!: WebGLProgram;
  private progFinal!: WebGLProgram;

  private fboGbuf: WebGLFramebuffer | null = null;
  private texGCol: WebGLTexture | null = null;
  private texGNrm: WebGLTexture | null = null;
  private texGMat: WebGLTexture | null = null;

  private fboLit: WebGLFramebuffer | null = null;
  private texLit: WebGLTexture | null = null;
  private litIsFloat = false;

  private fboBloomA: WebGLFramebuffer | null = null;
  private texBloomA: WebGLTexture | null = null;
  private fboBloomB: WebGLFramebuffer | null = null;
  private texBloomB: WebGLTexture | null = null;

  private texMap!: WebGLTexture;
  private texGroundMap!: WebGLTexture;
  private texDummy: WebGLTexture | null = null;
  private mapHash = 0;
  private groundHash = 0;
  private imgTexCache = new Map<string, TexEntry>();
  private uCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private pendingPrograms: PendingProgram[] = [];
  private totalPrograms = 0;
  private parallelCompileExt: { COMPLETION_STATUS_KHR: number } | null = null;
  private contextLost = false;
  private permanentlyBroken = false;
  private lostSinceForegroundMs = 0;
  private pipelineWarmed = false;
  private readonly onContextLostBound: (e: Event) => void;
  private readonly onContextRestoredBound: () => void;

  constructor() {
    this.canvas = document.createElement("canvas");
    const gl = this.canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.parallelCompileExt = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;

    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.handleContextLost();
    };
    this.onContextRestoredBound = () => {
      this.handleContextRestored();
    };
    this.canvas.addEventListener("webglcontextlost", this.onContextLostBound, false);
    this.canvas.addEventListener("webglcontextrestored", this.onContextRestoredBound, false);

    this.initGlResources();
  }

  private initGlResources(): void {
    const gl = this.gl;
    this.uCache.clear();
    this.imgTexCache.clear();
    this.fboGbuf = null;
    this.texGCol = null;
    this.texGNrm = null;
    this.texGMat = null;
    this.fboLit = null;
    this.texLit = null;
    this.fboBloomA = null;
    this.texBloomA = null;
    this.fboBloomB = null;
    this.texBloomB = null;
    this.texDummy = null;
    this.vw = 0;
    this.vh = 0;
    this.mapHash = 0;
    this.groundHash = 0;
    this.pipelineWarmed = false;

    const vao = gl.createVertexArray();
    const spriteVao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !spriteVao || !vbo) throw new Error("WebGL2 VAO/VBO allocation failed");
    this.vao = vao;
    this.spriteVao = spriteVao;
    this.spriteVbo = vbo;
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.pendingPrograms = [
      startProgram(gl, VS_QUAD, FS_TERRAIN_GBUF),
      startProgram(gl, VS_SPRITE, FS_SPRITE),
      startProgram(gl, VS_BLD, FS_BLD),
      startProgram(gl, VS_QUAD, FS_SCENE_LIGHT),
      startProgram(gl, VS_QUAD, FS_BLOOM_EXTRACT),
      startProgram(gl, VS_QUAD, FS_BLOOM_BLUR),
      startProgram(gl, VS_QUAD, FS_FINAL),
    ];
    this.totalPrograms = this.pendingPrograms.length;
    this.progTerrain = this.pendingPrograms[0].prog;
    this.progSprite = this.pendingPrograms[1].prog;
    this.progBld = this.pendingPrograms[2].prog;
    this.progLight = this.pendingPrograms[3].prog;
    this.progBloomExt = this.pendingPrograms[4].prog;
    this.progBloomBlur = this.pendingPrograms[5].prog;
    this.progFinal = this.pendingPrograms[6].prog;

    const texMap = gl.createTexture();
    const texGroundMap = gl.createTexture();
    if (!texMap || !texGroundMap) throw new Error("WebGL2 map texture allocation failed");
    this.texMap = texMap;
    gl.bindTexture(gl.TEXTURE_2D, this.texMap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.texGroundMap = texGroundMap;
    gl.bindTexture(gl.TEXTURE_2D, this.texGroundMap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 立即派发着色器编译命令到 GPU 进程，真正触发 KHR_parallel_shader_compile 后台并行编译
    gl.flush();
  }

  private handleContextLost(): void {
    this.contextLost = true;
    this.lostSinceForegroundMs = (typeof document === "undefined" || !document.hidden) ? performance.now() : 0;
    this.pendingPrograms = [];
    this.imgTexCache.clear();
    this.uCache.clear();
    this.fboGbuf = null;
    this.texGCol = null;
    this.texGNrm = null;
    this.texGMat = null;
    this.fboLit = null;
    this.texLit = null;
    this.fboBloomA = null;
    this.texBloomA = null;
    this.fboBloomB = null;
    this.texBloomB = null;
    this.texDummy = null;
    this.vw = 0;
    this.vh = 0;
    this.mapHash = 0;
    this.groundHash = 0;
    this.pipelineWarmed = false;
  }

  private handleContextRestored(): void {
    try {
      if (this.gl.isContextLost()) return;
      this.initGlResources();
      this.contextLost = false;
      this.lostSinceForegroundMs = 0;
    } catch (e) {
      console.warn("WebGL2 上下文恢复失败，将重建渲染实例:", e);
      this.permanentlyBroken = true;
    }
  }

  isReady(): boolean {
    if (this.permanentlyBroken || this.contextLost) return false;
    if (this.gl.isContextLost()) {
      this.handleContextLost();
      return false;
    }
    return true;
  }

  isLost(): boolean {
    return !this.isReady();
  }

  isPermanentlyBroken(): boolean {
    return this.permanentlyBroken;
  }

  markForegroundResume(): void {
    if (this.isLost() && !this.lostSinceForegroundMs) {
      this.lostSinceForegroundMs = performance.now();
    }
  }

  getForegroundLostMs(): number {
    if (!this.isLost()) return 0;
    if (!this.lostSinceForegroundMs) {
      this.lostSinceForegroundMs = performance.now();
      return 0;
    }
    return performance.now() - this.lostSinceForegroundMs;
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextlost", this.onContextLostBound, false);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestoredBound, false);
    if (!this.gl.isContextLost()) {
      try {
        this.releaseAllTextures();
        const gl = this.gl;
        if (this.texGCol) gl.deleteTexture(this.texGCol);
        if (this.texGNrm) gl.deleteTexture(this.texGNrm);
        if (this.texGMat) gl.deleteTexture(this.texGMat);
        if (this.fboGbuf) gl.deleteFramebuffer(this.fboGbuf);
        if (this.texLit) gl.deleteTexture(this.texLit);
        if (this.fboLit) gl.deleteFramebuffer(this.fboLit);
        if (this.texBloomA) gl.deleteTexture(this.texBloomA);
        if (this.fboBloomA) gl.deleteFramebuffer(this.fboBloomA);
        if (this.texBloomB) gl.deleteTexture(this.texBloomB);
        if (this.fboBloomB) gl.deleteFramebuffer(this.fboBloomB);
        if (this.texMap) gl.deleteTexture(this.texMap);
        if (this.texGroundMap) gl.deleteTexture(this.texGroundMap);
        if (this.texDummy) { gl.deleteTexture(this.texDummy); this.texDummy = null; }
        if (this.spriteVbo) gl.deleteBuffer(this.spriteVbo);
        if (this.vao) gl.deleteVertexArray(this.vao);
        if (this.spriteVao) gl.deleteVertexArray(this.spriteVao);
      } catch { /* ignore */ }
    }
    this.imgTexCache.clear();
    this.uCache.clear();
    this.canvas.width = 0;
    this.canvas.height = 0;
  }

  private ensureTargets(vw: number, vh: number) {
    if (this.vw === vw && this.vh === vh && this.fboGbuf) return;
    const gl = this.gl;
    this.vw = vw;
    this.vh = vh;
    this.canvas.width = vw;
    this.canvas.height = vh;

    const delTex = (t: WebGLTexture | null) => { if (t) gl.deleteTexture(t); };
    const delFbo = (f: WebGLFramebuffer | null) => { if (f) gl.deleteFramebuffer(f); };
    delTex(this.texGCol); delTex(this.texGNrm); delTex(this.texGMat); delFbo(this.fboGbuf);
    delTex(this.texLit); delFbo(this.fboLit);
    delTex(this.texBloomA); delFbo(this.fboBloomA);
    delTex(this.texBloomB); delFbo(this.fboBloomB);

    this.texGCol = createRgbaTex(gl, vw, vh, true);
    this.texGNrm = createRgbaTex(gl, vw, vh, true);
    this.texGMat = createRgbaTex(gl, vw, vh, true);
    this.fboGbuf = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboGbuf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texGCol, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.texGNrm, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.texGMat, 0);

    const litTarget = createLitTarget(gl, vw, vh);
    this.texLit = litTarget.tex;
    this.fboLit = litTarget.fbo;
    this.litIsFloat = litTarget.isFloat;

    const bw = Math.max(64, Math.floor(vw / 4));
    const bh = Math.max(64, Math.floor(vh / 4));
    this.texBloomA = createRgbaTex(gl, bw, bh, true);
    this.fboBloomA = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texBloomA, 0);

    this.texBloomB = createRgbaTex(gl, bw, bh, true);
    this.fboBloomB = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texBloomB, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private uLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.uCache.get(prog);
    if (!m) {
      m = new Map();
      this.uCache.set(prog, m);
    }
    let loc = m.get(name);
    if (loc === undefined) {
      loc = this.gl.getUniformLocation(prog, name);
      m.set(name, loc);
    }
    return loc;
  }

  hasImageTex(key: string, url: string | null | undefined): boolean {
    if (!url || !this.isReady()) return false;
    const ent = this.imgTexCache.get(key);
    return Boolean(ent && ent.url === url && ent.tex);
  }

  releasePortTextures(): void {
    const gl = this.gl;
    for (const key of [
      "alb", "nrm", "mat", "chAlb", "chNrm",
      "ground_alb", "ground_nrm",
      "bld_alb", "bld_nrm", "bld_mat",
      "door_arrow_alb", "door_arrow_nrm",
      "port_props_alb", "port_props_nrm",
      "port_ships_alb", "port_ships_nrm",
    ]) {
      const ent = this.imgTexCache.get(key);
      if (ent) {
        gl.deleteTexture(ent.tex);
        this.imgTexCache.delete(key);
      }
    }
  }

  releaseSeaTextures(): void {
    const gl = this.gl;
    for (const key of ["sea_alb", "sea_nrm", "sea_mat", "sea_chAlb", "sea_chNrm"]) {
      const ent = this.imgTexCache.get(key);
      if (ent) {
        gl.deleteTexture(ent.tex);
        this.imgTexCache.delete(key);
      }
    }
  }

  releaseAllTextures(): void {
    const gl = this.gl;
    for (const ent of this.imgTexCache.values()) {
      gl.deleteTexture(ent.tex);
    }
    this.imgTexCache.clear();
    this.mapHash = 0;
    this.groundHash = 0;
  }

  warmUpImageTex(key: string, src: StageImageSource | null | undefined, linear: boolean, url?: string | null): boolean {
    if (!this.isReady() || !src) return false;
    const sw = "naturalWidth" in src ? (src.naturalWidth || src.width) : src.width;
    const sh = "naturalHeight" in src ? (src.naturalHeight || src.height) : src.height;
    if (sw <= 0 || sh <= 0) return false;
    if (url && this.hasImageTex(key, url)) return true;
    try {
      this.getImageTex(key, src, linear, url);
      return true;
    } catch {
      return false;
    }
  }

  private getDummyTex(): WebGLTexture {
    if (this.texDummy) return this.texDummy;
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error("WebGL2 dummy texture allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.texDummy = tex;
    return tex;
  }

  private getImageTex(key: string, img: StageImageSource | null | undefined, linear: boolean, url?: string | null): WebGLTexture {
    if (!this.isReady()) throw new Error(`GL context lost while binding ${key}`);
    const gl = this.gl;
    let ent = this.imgTexCache.get(key);
    if (ent && ent.tex && url && ent.url === url) {
      return ent.tex;
    }
    if (!img) throw new Error(`GL missing texture image for ${key}`);
    const iw = "naturalWidth" in img ? (img.naturalWidth || img.width) : img.width;
    const ih = "naturalHeight" in img ? (img.naturalHeight || img.height) : img.height;
    if (iw <= 0 || ih <= 0) {
      throw new Error(`GL detached/empty image for ${key}`);
    }
    if (!ent || !ent.tex || ent.imgRef !== img || (url && ent.url !== url)) {
      const tex = ent?.tex ?? gl.createTexture();
      if (!tex) {
        this.handleContextLost();
        throw new Error(`GL createTexture failed for ${key}`);
      }
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (gl.isContextLost()) {
        this.handleContextLost();
        throw new Error(`GL context lost during texImage2D for ${key}`);
      }
      ent = {
        tex,
        imgRef: url ? null : img,
        url: url || undefined,
        w: iw,
        h: ih,
      };
      this.imgTexCache.set(key, ent);
    }
    return ent.tex;
  }

  private syncMapTexture(mapBytes: Uint8Array, mapW: number, mapH: number) {
    const gl = this.gl;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < mapBytes.length; i++) {
      h = Math.imul(h ^ mapBytes[i], 16777619);
    }
    if (h === this.mapHash) return;
    this.mapHash = h;
    gl.bindTexture(gl.TEXTURE_2D, this.texMap);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, mapW, mapH, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, mapBytes);
  }

  private syncGroundMapTexture(bytes: Uint8Array, w: number, hMap: number) {
    const gl = this.gl;
    let h = 2166136261 >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      h = Math.imul(h ^ bytes[i], 16777619);
    }
    if (h === this.groundHash) return;
    this.groundHash = h;
    gl.bindTexture(gl.TEXTURE_2D, this.texGroundMap);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, w, hMap, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, bytes);
  }

  private finalizePendingPrograms(): void {
    if (this.pendingPrograms.length === 0) return;
    for (const item of this.pendingPrograms) {
      finalizeProgram(this.gl, item);
    }
    this.pendingPrograms = [];
  }

  areProgramsCompiled(): boolean {
    if (this.pendingPrograms.length === 0) return true;
    if (this.parallelCompileExt) {
      for (const item of this.pendingPrograms) {
        if (!this.gl.getProgramParameter(item.prog, this.parallelCompileExt.COMPLETION_STATUS_KHR)) {
          return false;
        }
      }
    }
    this.finalizePendingPrograms();
    return true;
  }

  /** 非阻塞读取当前 7 套着色器的并行编译完成进度 */
  getCompileProgress(): { done: number; total: number } {
    const total = this.totalPrograms || 7;
    if (this.pendingPrograms.length === 0) return { done: total, total };
    if (this.parallelCompileExt) {
      let done = 0;
      for (const item of this.pendingPrograms) {
        if (this.gl.getProgramParameter(item.prog, this.parallelCompileExt.COMPLETION_STATUS_KHR)) {
          done++;
        }
      }
      return { done, total };
    }
    return { done: 0, total };
  }

  /** 在主标题空闲期分步完成着色器链接与渲染目标 FBO 预分配，避免首次进港时卡顿 */
  pollWarmup(vw = 1280, vh = 720): boolean {
    if (!this.isReady()) return true;
    if (!this.areProgramsCompiled()) return false;
    this.ensureTargets(vw, vh);
    this.gl.flush();
    return true;
  }

  flush(): void {
    if (this.isReady()) this.gl.flush();
  }

  isPipelineWarmed(): boolean {
    return this.pipelineWarmed;
  }

  /**
   * 离屏 16×16 像素最小化预热全部 7 套着色器与 FBO/MRT/Blend 管线状态（PSO），
   * 避免首次进港 drawArrays 时被显卡驱动同步编译硬件管线拖慢主线程。
   */
  warmUpPipeline(vw = 1280, vh = 720): boolean {
    if (!this.isReady()) return false;
    if (this.pipelineWarmed) return true;
    const gl = this.gl;
    let dummyTex: WebGLTexture | null = null;
    try {
      this.finalizePendingPrograms();
      this.ensureTargets(vw, vh);

      dummyTex = gl.createTexture();
      if (!dummyTex) return false;
      gl.bindTexture(gl.TEXTURE_2D, dummyTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      const oneByte = new Uint8Array([0]);
      gl.bindTexture(gl.TEXTURE_2D, this.texMap);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, oneByte);
      gl.bindTexture(gl.TEXTURE_2D, this.texGroundMap);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8UI, 1, 1, 0, gl.RED_INTEGER, gl.UNSIGNED_BYTE, oneByte);
      this.mapHash = 0;
      this.groundHash = 0;

      const pickTex = (key: string) => this.imgTexCache.get(key)?.tex ?? dummyTex!;

      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, 16, 16);

      // 1. Pass 1 Terrain G-Buffer (3 MRT, BLEND 关闭)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboGbuf);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
      gl.viewport(0, 0, vw, vh);
      gl.disable(gl.BLEND);
      gl.useProgram(this.progTerrain);
      gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texMap);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pickTex("alb"));
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, pickTex("nrm"));
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, pickTex("mat"));
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.texGroundMap);
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, pickTex("ground_alb"));
      gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, pickTex("ground_nrm"));
      gl.uniform1i(this.uLoc(this.progTerrain, "uMapTex"), 0);
      gl.uniform1i(this.uLoc(this.progTerrain, "uAlbTex"), 1);
      gl.uniform1i(this.uLoc(this.progTerrain, "uNrmTex"), 2);
      gl.uniform1i(this.uLoc(this.progTerrain, "uMatTex"), 3);
      gl.uniform1i(this.uLoc(this.progTerrain, "uGroundMapTex"), 4);
      gl.uniform1i(this.uLoc(this.progTerrain, "uGroundAtlas"), 5);
      gl.uniform1i(this.uLoc(this.progTerrain, "uGroundNrmTex"), 6);
      gl.uniform2f(this.uLoc(this.progTerrain, "uViewSize"), vw, vh);
      gl.uniform2f(this.uLoc(this.progTerrain, "uCamPx"), 0, 0);
      gl.uniform2f(this.uLoc(this.progTerrain, "uWorldOriginPx"), 0, 0);
      gl.uniform2f(this.uLoc(this.progTerrain, "uMapSize"), 1, 1);
      gl.uniform2f(this.uLoc(this.progTerrain, "uAtlasGrid"), 16, 15);
      gl.uniform1f(this.uLoc(this.progTerrain, "uTilePx"), 32);
      gl.uniform1f(this.uLoc(this.progTerrain, "uTiltStrength"), 0);
      gl.uniform1f(this.uLoc(this.progTerrain, "uIsSea"), 0);
      gl.uniform1f(this.uLoc(this.progTerrain, "uUseLayoutGround"), 0);
      gl.uniform1f(this.uLoc(this.progTerrain, "uPortStyle"), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Pass 1B Building + Sprite (透明通道与法线通道两种状态组合)
      gl.bindVertexArray(this.spriteVao);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const passIdx of [0, 1]) {
        if (passIdx === 0) {
          gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
          gl.enable(gl.BLEND);
        } else {
          gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
          gl.disable(gl.BLEND);
        }
        gl.useProgram(this.progBld);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pickTex("bld_alb"));
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pickTex("bld_nrm"));
        gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, pickTex("bld_mat"));
        gl.uniform1i(this.uLoc(this.progBld, "uBldAlb"), 0);
        gl.uniform1i(this.uLoc(this.progBld, "uBldNrm"), 1);
        gl.uniform1i(this.uLoc(this.progBld, "uBldMat"), 2);
        gl.uniform2f(this.uLoc(this.progBld, "uViewSize"), vw, vh);
        gl.uniform1f(this.uLoc(this.progBld, "uEntityMode"), 0.0);
        gl.uniform1f(this.uLoc(this.progBld, "uAlphaCut"), passIdx === 0 ? 0.04 : 0.45);
        gl.uniform4f(this.uLoc(this.progBld, "uRect"), 0, 0, 16, 16);
        gl.uniform4f(this.uLoc(this.progBld, "uUvRect"), 0, 0, 1, 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        gl.useProgram(this.progSprite);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pickTex("chAlb"));
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pickTex("chNrm"));
        gl.uniform1i(this.uLoc(this.progSprite, "uCharsAlb"), 0);
        gl.uniform1i(this.uLoc(this.progSprite, "uCharsNrm"), 1);
        gl.uniform2f(this.uLoc(this.progSprite, "uViewSize"), vw, vh);
        gl.uniform1f(this.uLoc(this.progSprite, "uTiltStrength"), 0);
        gl.uniform1f(this.uLoc(this.progSprite, "uIsSea"), 0);
        gl.uniform1f(this.uLoc(this.progSprite, "uIsShadow"), 0);
        gl.uniform1f(this.uLoc(this.progSprite, "uAlphaCut"), passIdx === 0 ? 0.04 : 0.45);
        gl.uniform4f(this.uLoc(this.progSprite, "uRect"), 0, 0, 16, 16);
        gl.uniform4f(this.uLoc(this.progSprite, "uUvRect"), 0, 0, 1, 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      // 3. Pass 2 Lighting
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLit);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.viewport(0, 0, vw, vh);
      gl.disable(gl.BLEND);
      gl.useProgram(this.progLight);
      gl.bindVertexArray(this.vao);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texGCol);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texGNrm);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texGMat);
      gl.uniform1i(this.uLoc(this.progLight, "uColorTex"), 0);
      gl.uniform1i(this.uLoc(this.progLight, "uNrmTex"), 1);
      gl.uniform1i(this.uLoc(this.progLight, "uMatTex"), 2);
      gl.uniform2f(this.uLoc(this.progLight, "uViewSize"), vw, vh);
      gl.uniform2f(this.uLoc(this.progLight, "uCamPx"), 0, 0);
      gl.uniform2f(this.uLoc(this.progLight, "uWorldOriginPx"), 0, 0);
      gl.uniform1f(this.uLoc(this.progLight, "uTimeSec"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uGameTime"), 30);
      gl.uniform1f(this.uLoc(this.progLight, "uNightMix"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uDawnMix"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uDuskMix"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uOvercastMix"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uIsSea"), 0);
      gl.uniform1f(this.uLoc(this.progLight, "uStormMix"), 0);
      gl.uniform2f(this.uLoc(this.progLight, "uHeroUv"), 0.5, 0.5);
      gl.uniform2f(this.uLoc(this.progLight, "uHeroMoveDir"), 0, 0);
      gl.uniform1f(this.uLoc(this.progLight, "uLitDither"), this.litIsFloat ? 0.0 : 1.0 / 255.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 4. Pass 3 Bloom Extract + Blur
      const bw = Math.max(64, Math.floor(vw / 4));
      const bh = Math.max(64, Math.floor(vh / 4));
      gl.viewport(0, 0, bw, bh);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
      gl.useProgram(this.progBloomExt);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
      gl.uniform1i(this.uLoc(this.progBloomExt, "uLitTex"), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.useProgram(this.progBloomBlur);
      const uTexLoc = this.uLoc(this.progBloomBlur, "uTex");
      const uDirLoc = this.uLoc(this.progBloomBlur, "uDir");
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomB);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texBloomA);
      gl.uniform1i(uTexLoc, 0);
      gl.uniform2f(uDirLoc, 1.4 / bw, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texBloomB);
      gl.uniform1i(uTexLoc, 0);
      gl.uniform2f(uDirLoc, 0, 1.4 / bh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 5. Pass 4 Final Composite
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, vw, vh);
      gl.useProgram(this.progFinal);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBloomA);
      gl.uniform1i(this.uLoc(this.progFinal, "uLitTex"), 0);
      gl.uniform1i(this.uLoc(this.progFinal, "uBloomTex"), 1);
      gl.uniform2f(this.uLoc(this.progFinal, "uViewSize"), vw, vh);
      gl.uniform1f(this.uLoc(this.progFinal, "uFade"), 1.0);
      gl.uniform1f(this.uLoc(this.progFinal, "uDofStrength"), 0.45);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.flush();
      if (gl.isContextLost()) {
        this.handleContextLost();
        return false;
      }
      this.pipelineWarmed = true;
      return true;
    } catch {
      if (gl.isContextLost() || this.contextLost) this.handleContextLost();
      return false;
    } finally {
      try {
        if (!gl.isContextLost()) {
          gl.disable(gl.SCISSOR_TEST);
          gl.disable(gl.BLEND);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          if (dummyTex) gl.deleteTexture(dummyTex);
        }
      } catch { /* ignore */ }
    }
  }

  render(p: StageRenderParams): HTMLCanvasElement | null {
    if (!this.isReady()) return null;
    try {
      this.finalizePendingPrograms();
      return this.renderInternal(p);
    } catch (e) {
      if (this.gl.isContextLost() || this.contextLost) {
        this.handleContextLost();
        return null;
      }
      throw e;
    }
  }

  private renderInternal(p: StageRenderParams): HTMLCanvasElement | null {
    const gl = this.gl;
    const isSea = p.sceneKind === "sea";
    const keyPfx = isSea ? "sea_" : "";
    this.ensureTargets(p.vw, p.vh);
    this.syncMapTexture(p.mapBytes, p.mapW, p.mapH);

    const urls = p.imgUrls;
    const chAlbTex = this.getImageTex(keyPfx + "chAlb", p.charsAlb, true, urls?.chAlb);
    const chNrmTex = this.getImageTex(keyPfx + "chNrm", p.charsNrm, true, urls?.chNrm);

    const tiltStrength = 0.0;

    const useLayoutGround = Boolean(
      !isSea &&
      p.groundBytes &&
      (p.groundAtlas || this.hasImageTex("ground_alb", urls?.ground_alb)) &&
      (p.groundNrm || this.hasImageTex("ground_nrm", urls?.ground_nrm)),
    );
    const needSheetTex = isSea || !useLayoutGround;
    const fallbackTex = needSheetTex ? null : this.getDummyTex();
    const albTex = needSheetTex ? this.getImageTex(keyPfx + "alb", p.albSheet, true, urls?.alb) : fallbackTex!;
    const nrmTex = needSheetTex ? this.getImageTex(keyPfx + "nrm", p.nrmSheet, true, urls?.nrm) : fallbackTex!;
    const matTex = needSheetTex ? this.getImageTex(keyPfx + "mat", p.matSheet, true, urls?.mat) : fallbackTex!;
    if (useLayoutGround && p.groundBytes) {
      this.syncGroundMapTexture(p.groundBytes, p.mapW, p.mapH);
    }

    // ---- Pass 1: MRT G-Buffer ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboGbuf);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    gl.viewport(0, 0, p.vw, p.vh);
    gl.disable(gl.BLEND);

    gl.useProgram(this.progTerrain);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texMap);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, albTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, nrmTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, matTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.texGroundMap);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, useLayoutGround ? this.getImageTex("ground_alb", p.groundAtlas, true, urls?.ground_alb) : albTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, useLayoutGround ? this.getImageTex("ground_nrm", p.groundNrm, true, urls?.ground_nrm) : nrmTex);
    gl.uniform1i(this.uLoc(this.progTerrain, "uMapTex"), 0);
    gl.uniform1i(this.uLoc(this.progTerrain, "uAlbTex"), 1);
    gl.uniform1i(this.uLoc(this.progTerrain, "uNrmTex"), 2);
    gl.uniform1i(this.uLoc(this.progTerrain, "uMatTex"), 3);
    gl.uniform1i(this.uLoc(this.progTerrain, "uGroundMapTex"), 4);
    gl.uniform1i(this.uLoc(this.progTerrain, "uGroundAtlas"), 5);
    gl.uniform1i(this.uLoc(this.progTerrain, "uGroundNrmTex"), 6);
    const wo = p.worldOriginPx ?? [p.camPxX, p.camPxY];
    gl.uniform2f(this.uLoc(this.progTerrain, "uViewSize"), p.vw, p.vh);
    gl.uniform2f(this.uLoc(this.progTerrain, "uCamPx"), p.camPxX, p.camPxY);
    gl.uniform2f(this.uLoc(this.progTerrain, "uWorldOriginPx"), wo[0], wo[1]);
    gl.uniform2f(this.uLoc(this.progTerrain, "uMapSize"), p.mapW, p.mapH);
    gl.uniform2f(this.uLoc(this.progTerrain, "uAtlasGrid"), p.sheetCols, p.sheetRows);
    gl.uniform1f(this.uLoc(this.progTerrain, "uTilePx"), p.tilePx);
    gl.uniform1f(this.uLoc(this.progTerrain, "uTiltStrength"), tiltStrength);
    gl.uniform1f(this.uLoc(this.progTerrain, "uIsSea"), isSea ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progTerrain, "uUseLayoutGround"), useLayoutGround ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progTerrain, "uPortStyle"), p.portStyle ?? 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- Pass 1B: 港内整栋高清建筑 + 角色地面阴影与直立角色精灵 (严格按 sortY 交错深度遮挡) ----
    const sortedSpr = [...p.sprites].sort((a, b) => a.sortY - b.sortY);
    const hasBlds = Boolean(
      p.buildings &&
      p.buildings.length > 0 &&
      (p.bldAlb || this.hasImageTex("bld_alb", urls?.bld_alb)) &&
      (p.bldNrm || this.hasImageTex("bld_nrm", urls?.bld_nrm)) &&
      (p.bldMat || this.hasImageTex("bld_mat", urls?.bld_mat)),
    );
    const bldList = hasBlds ? [...p.buildings!].sort((a, b) => a.sortY - b.sortY) : [];
    const hasArrows = Boolean(
      p.doorArrows &&
      p.doorArrows.length > 0 &&
      (p.doorArrowAlb || this.hasImageTex("door_arrow_alb", urls?.door_arrow_alb)) &&
      (p.doorArrowNrm || this.hasImageTex("door_arrow_nrm", urls?.door_arrow_nrm)),
    );
    const hasPortShips = Boolean(
      !isSea &&
      p.portShips &&
      p.portShips.length > 0 &&
      (p.portShipsAlb || this.hasImageTex("port_ships_alb", urls?.port_ships_alb)) &&
      (p.portShipsNrm || this.hasImageTex("port_ships_nrm", urls?.port_ships_nrm)),
    );
    const hasPropsTex = Boolean(
      !isSea &&
      (p.portPropsAlb || this.hasImageTex("port_props_alb", urls?.port_props_alb)) &&
      (p.portPropsNrm || this.hasImageTex("port_props_nrm", urls?.port_props_nrm)),
    );
    const hasGroundProps = Boolean(hasPropsTex && p.groundProps && p.groundProps.length > 0);
    const hasUprightProps = Boolean(hasPropsTex && p.uprightProps && p.uprightProps.length > 0);

    if (sortedSpr.length > 0 || bldList.length > 0 || hasArrows || hasPortShips || hasGroundProps || hasUprightProps) {
      gl.bindVertexArray(this.spriteVao);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      const uBldAlbL = this.uLoc(this.progBld, "uBldAlb");
      const uBldNrmL = this.uLoc(this.progBld, "uBldNrm");
      const uBldMatL = this.uLoc(this.progBld, "uBldMat");
      const uBldViewL = this.uLoc(this.progBld, "uViewSize");
      const uBldModeL = this.uLoc(this.progBld, "uEntityMode");
      const uBldCutL = this.uLoc(this.progBld, "uAlphaCut");
      const uBldRectL = this.uLoc(this.progBld, "uRect");
      const uBldUvL = this.uLoc(this.progBld, "uUvRect");

      const pPropsAlbTex = (hasGroundProps || hasUprightProps)
        ? this.getImageTex("port_props_alb", p.portPropsAlb, true, urls?.port_props_alb)
        : null;
      const pPropsNrmTex = (hasGroundProps || hasUprightProps)
        ? this.getImageTex("port_props_nrm", p.portPropsNrm, true, urls?.port_props_nrm)
        : null;

      // 0) 先绘制贴地草丛/蕨类/野花 (位于人物脚底阴影与全部实体下方，完全不影响行走观感)
      if (hasGroundProps && pPropsAlbTex && pPropsNrmTex) {
        const drawGroundProps = (alphaCut: number) => {
          gl.useProgram(this.progBld);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pPropsAlbTex);
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pPropsNrmTex);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, matTex);
          gl.uniform1i(uBldAlbL, 0);
          gl.uniform1i(uBldNrmL, 1);
          gl.uniform1i(uBldMatL, 2);
          gl.uniform2f(uBldViewL, p.vw, p.vh);
          gl.uniform1f(uBldModeL, 2.0);
          gl.uniform1f(uBldCutL, alphaCut);
          for (const g of p.groundProps!) {
            gl.uniform4f(uBldRectL, g.xPx, g.yPx, g.w, g.h);
            gl.uniform4f(uBldUvL, g.uvRect[0], g.uvRect[1], g.uvRect[2], g.uvRect[3]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        };
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        gl.enable(gl.BLEND);
        drawGroundProps(0.04);
        gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
        gl.disable(gl.BLEND);
        drawGroundProps(0.45);
        gl.enable(gl.BLEND);
      }

      const shadowShiftX = p.mode === "dusk" ? 0.42 : p.mode === "dawn" ? -0.34 : -0.18;
      const chAlbEnt = this.imgTexCache.get(keyPfx + "chAlb");
      const chW = p.charsAlb ? ("naturalWidth" in p.charsAlb ? p.charsAlb.naturalWidth || p.charsAlb.width : p.charsAlb.width) : 0;
      const chH = p.charsAlb ? ("naturalHeight" in p.charsAlb ? p.charsAlb.naturalHeight || p.charsAlb.height : p.charsAlb.height) : 0;
      const padU = 0.5 / Math.max(1, chW || chAlbEnt?.w || p.charsCols * 128);
      const padV = 0.5 / Math.max(1, chH || chAlbEnt?.h || p.charsRows * 128);

      // 1) 先把全部角色脚底软阴影贴于地面 (不写高程/法线)
      if (sortedSpr.length > 0) {
        gl.useProgram(this.progSprite);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, chAlbTex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, chNrmTex);
        gl.uniform1i(this.uLoc(this.progSprite, "uCharsAlb"), 0);
        gl.uniform1i(this.uLoc(this.progSprite, "uCharsNrm"), 1);
        gl.uniform2f(this.uLoc(this.progSprite, "uViewSize"), p.vw, p.vh);
        gl.uniform1f(this.uLoc(this.progSprite, "uTiltStrength"), tiltStrength);
        gl.uniform1f(this.uLoc(this.progSprite, "uIsSea"), isSea ? 1 : 0);
        gl.uniform2f(
          this.uLoc(this.progSprite, "uShadowShear"),
          isSea ? shadowShiftX * 0.60 : shadowShiftX,
          isSea ? 0.22 : 0.24,
        );
        const uRectS = this.uLoc(this.progSprite, "uRect");
        const uUvS = this.uLoc(this.progSprite, "uUvRect");
        const uShdS = this.uLoc(this.progSprite, "uIsShadow");
        const uCutS = this.uLoc(this.progSprite, "uAlphaCut");
        gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
        gl.uniform1f(uShdS, 1.0);
        gl.uniform1f(uCutS, 0.12);
        for (const sp of sortedSpr) {
          const col = sp.spriteIdx % p.charsCols;
          const row = Math.floor(sp.spriteIdx / p.charsCols);
          gl.uniform4f(uRectS, sp.xPx, sp.yPx, sp.w, sp.h);
          gl.uniform4f(uUvS, col / p.charsCols + padU, row / p.charsRows + padV, (col + 1) / p.charsCols - padU, (row + 1) / p.charsRows - padV);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
      }

      // 2) 交错合并建筑、门前箭头、草地树木/灌木、港湾停泊帆船与人物实体队列，按 sortY 精确纵深遮挡
      type DrawItem =
        | { sortY: number; kind: "bld"; b: StageBuilding }
        | { sortY: number; kind: "arr"; b: StageBuilding }
        | { sortY: number; kind: "prop"; b: StageBuilding }
        | { sortY: number; kind: "ship"; b: StageBuilding }
        | { sortY: number; kind: "spr"; s: StageSprite };
      const queue: DrawItem[] = [];
      for (const b of bldList) queue.push({ sortY: b.sortY, kind: "bld", b });
      if (hasArrows) {
        for (const a of p.doorArrows!) queue.push({ sortY: a.sortY, kind: "arr", b: a });
      }
      if (hasUprightProps) {
        for (const pr of p.uprightProps!) queue.push({ sortY: pr.sortY, kind: "prop", b: pr });
      }
      if (hasPortShips) {
        for (const sh of p.portShips!) queue.push({ sortY: sh.sortY, kind: "ship", b: sh });
      }
      for (const s of sortedSpr) queue.push({ sortY: s.sortY, kind: "spr", s });
      queue.sort((a, b) => a.sortY - b.sortY);

      const bAlbTex = hasBlds ? this.getImageTex("bld_alb", p.bldAlb, true, urls?.bld_alb) : null;
      const bNrmTex = hasBlds ? this.getImageTex("bld_nrm", p.bldNrm, true, urls?.bld_nrm) : null;
      const bMatTex = hasBlds ? this.getImageTex("bld_mat", p.bldMat, true, urls?.bld_mat) : null;
      const aAlbTex = hasArrows ? this.getImageTex("door_arrow_alb", p.doorArrowAlb, true, urls?.door_arrow_alb) : null;
      const aNrmTex = hasArrows ? this.getImageTex("door_arrow_nrm", p.doorArrowNrm, true, urls?.door_arrow_nrm) : null;
      const shAlbTex = hasPortShips ? this.getImageTex("port_ships_alb", p.portShipsAlb, true, urls?.port_ships_alb) : null;
      const shNrmTex = hasPortShips ? this.getImageTex("port_ships_nrm", p.portShipsNrm, true, urls?.port_ships_nrm) : null;

      const uSprAlbL = this.uLoc(this.progSprite, "uCharsAlb");
      const uSprNrmL = this.uLoc(this.progSprite, "uCharsNrm");
      const uSprViewL = this.uLoc(this.progSprite, "uViewSize");
      const uSprTiltL = this.uLoc(this.progSprite, "uTiltStrength");
      const uSprSeaL = this.uLoc(this.progSprite, "uIsSea");
      const uSprShdL = this.uLoc(this.progSprite, "uIsShadow");
      const uSprCutL = this.uLoc(this.progSprite, "uAlphaCut");
      const uSprRectL = this.uLoc(this.progSprite, "uRect");
      const uSprUvL = this.uLoc(this.progSprite, "uUvRect");

      const drawQueue = (alphaCut: number) => {
        let activeProg = -1;
        for (const it of queue) {
          if (it.kind === "bld") {
            if (activeProg !== 0) {
              activeProg = 0;
              gl.useProgram(this.progBld);
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, bAlbTex);
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, bNrmTex);
              gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, bMatTex);
              gl.uniform1i(uBldAlbL, 0);
              gl.uniform1i(uBldNrmL, 1);
              gl.uniform1i(uBldMatL, 2);
              gl.uniform2f(uBldViewL, p.vw, p.vh);
              gl.uniform1f(uBldModeL, 0.0);
              gl.uniform1f(uBldCutL, alphaCut);
            }
            const { b } = it;
            gl.uniform4f(uBldRectL, b.xPx, b.yPx, b.w, b.h);
            gl.uniform4f(uBldUvL, b.uvRect[0], b.uvRect[1], b.uvRect[2], b.uvRect[3]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          } else if (it.kind === "arr") {
            if (activeProg !== 2) {
              activeProg = 2;
              gl.useProgram(this.progBld);
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, aAlbTex);
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, aNrmTex);
              gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, matTex);
              gl.uniform1i(uBldAlbL, 0);
              gl.uniform1i(uBldNrmL, 1);
              gl.uniform1i(uBldMatL, 2);
              gl.uniform2f(uBldViewL, p.vw, p.vh);
              gl.uniform1f(uBldModeL, 1.0);
              gl.uniform1f(uBldCutL, alphaCut);
            }
            const { b } = it;
            gl.uniform4f(uBldRectL, b.xPx, b.yPx, b.w, b.h);
            gl.uniform4f(uBldUvL, b.uvRect[0], b.uvRect[1], b.uvRect[2], b.uvRect[3]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          } else if (it.kind === "prop") {
            if (activeProg !== 3) {
              activeProg = 3;
              gl.useProgram(this.progBld);
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pPropsAlbTex);
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pPropsNrmTex);
              gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, matTex);
              gl.uniform1i(uBldAlbL, 0);
              gl.uniform1i(uBldNrmL, 1);
              gl.uniform1i(uBldMatL, 2);
              gl.uniform2f(uBldViewL, p.vw, p.vh);
              gl.uniform1f(uBldModeL, 3.0);
              gl.uniform1f(uBldCutL, alphaCut);
            }
            const { b } = it;
            gl.uniform4f(uBldRectL, b.xPx, b.yPx, b.w, b.h);
            gl.uniform4f(uBldUvL, b.uvRect[0], b.uvRect[1], b.uvRect[2], b.uvRect[3]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          } else if (it.kind === "ship") {
            if (activeProg !== 4) {
              activeProg = 4;
              gl.useProgram(this.progBld);
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shAlbTex);
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, shNrmTex);
              gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, matTex);
              gl.uniform1i(uBldAlbL, 0);
              gl.uniform1i(uBldNrmL, 1);
              gl.uniform1i(uBldMatL, 2);
              gl.uniform2f(uBldViewL, p.vw, p.vh);
              gl.uniform1f(uBldModeL, 4.0);
              gl.uniform1f(uBldCutL, alphaCut);
            }
            const { b } = it;
            gl.uniform4f(uBldRectL, b.xPx, b.yPx, b.w, b.h);
            gl.uniform4f(uBldUvL, b.uvRect[0], b.uvRect[1], b.uvRect[2], b.uvRect[3]);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          } else {
            if (activeProg !== 1) {
              activeProg = 1;
              gl.useProgram(this.progSprite);
              gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, chAlbTex);
              gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, chNrmTex);
              gl.uniform1i(uSprAlbL, 0);
              gl.uniform1i(uSprNrmL, 1);
              gl.uniform2f(uSprViewL, p.vw, p.vh);
              gl.uniform1f(uSprTiltL, tiltStrength);
              gl.uniform1f(uSprSeaL, isSea ? 1 : 0);
              gl.uniform1f(uSprShdL, 0.0);
              gl.uniform1f(uSprCutL, alphaCut);
            }
            const sp = it.s;
            const col = sp.spriteIdx % p.charsCols;
            const row = Math.floor(sp.spriteIdx / p.charsCols);
            gl.uniform4f(uSprRectL, sp.xPx, sp.yPx, sp.w, sp.h);
            gl.uniform4f(uSprUvL, col / p.charsCols + padU, row / p.charsRows + padV, (col + 1) / p.charsCols - padU, (row + 1) / p.charsRows - padV);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          }
        }
      };

      // Pass 1B-i: 色彩通道开启透明混合，保留丝滑抗锯齿边缘
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.enable(gl.BLEND);
      drawQueue(0.04);

      // Pass 1B-ii: 法线/高度与材质通道关闭混合并精确 alpha-test 覆写，杜绝半透明边缘串高程及建筑/地面法线互混
      gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
      gl.disable(gl.BLEND);
      drawQueue(0.45);
    }

    // ---- Pass 2: 光影 + 投影 + 动态水面倒影 + 暖灯火 + 体积光 + 微尘 ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboLit);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.viewport(0, 0, p.vw, p.vh);
    gl.useProgram(this.progLight);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texGCol);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texGNrm);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texGMat);
    gl.uniform1i(this.uLoc(this.progLight, "uColorTex"), 0);
    gl.uniform1i(this.uLoc(this.progLight, "uNrmTex"), 1);
    gl.uniform1i(this.uLoc(this.progLight, "uMatTex"), 2);
    gl.uniform2f(this.uLoc(this.progLight, "uViewSize"), p.vw, p.vh);
    gl.uniform2f(this.uLoc(this.progLight, "uCamPx"), p.camPxX, p.camPxY);
    gl.uniform2f(this.uLoc(this.progLight, "uWorldOriginPx"), wo[0], wo[1]);
    gl.uniform1f(this.uLoc(this.progLight, "uTimeSec"), p.timeSec);
    gl.uniform1f(this.uLoc(this.progLight, "uGameTime"), p.gameTime);
    gl.uniform1f(this.uLoc(this.progLight, "uNightMix"), p.mode === "night" ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progLight, "uDawnMix"), p.mode === "dawn" ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progLight, "uDuskMix"), p.mode === "dusk" ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progLight, "uOvercastMix"), p.mode === "overcast" ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progLight, "uIsSea"), isSea ? 1 : 0);
    gl.uniform1f(this.uLoc(this.progLight, "uStormMix"), p.stormMix ?? 0);
    gl.uniform2f(this.uLoc(this.progLight, "uHeroUv"), p.heroScreenX / p.vw, 1.0 - p.heroScreenY / p.vh);
    const md = p.heroMoveDir ?? [0, 0];
    gl.uniform2f(this.uLoc(this.progLight, "uHeroMoveDir"), md[0], md[1]);
    gl.uniform1f(this.uLoc(this.progLight, "uLitDither"), this.litIsFloat ? 0.0 : 1.0 / 255.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- Pass 3: 1/4 分辨率 HDR Bloom ----
    const bw = Math.max(64, Math.floor(p.vw / 4));
    const bh = Math.max(64, Math.floor(p.vh / 4));
    gl.viewport(0, 0, bw, bh);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
    gl.useProgram(this.progBloomExt);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
    gl.uniform1i(this.uLoc(this.progBloomExt, "uLitTex"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(this.progBloomBlur);
    const uTexLoc = this.uLoc(this.progBloomBlur, "uTex");
    const uDirLoc = this.uLoc(this.progBloomBlur, "uDir");
    for (let pass = 0; pass < 2; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomB);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texBloomA);
      gl.uniform1i(uTexLoc, 0);
      gl.uniform2f(uDirLoc, (1.4 + pass * 1.1) / bw, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texBloomB);
      gl.uniform1i(uTexLoc, 0);
      gl.uniform2f(uDirLoc, 0, (1.4 + pass * 1.1) / bh);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ---- Pass 4: Tilt-Shift 微距景深 + Bloom + ACES 输出 ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, p.vw, p.vh);
    gl.useProgram(this.progFinal);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBloomA);
    gl.uniform1i(this.uLoc(this.progFinal, "uLitTex"), 0);
    gl.uniform1i(this.uLoc(this.progFinal, "uBloomTex"), 1);
    gl.uniform2f(this.uLoc(this.progFinal, "uViewSize"), p.vw, p.vh);
    gl.uniform1f(this.uLoc(this.progFinal, "uFade"), p.fade);
    gl.uniform1f(this.uLoc(this.progFinal, "uDofStrength"), isSea ? 0.08 : 0.45);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (gl.isContextLost()) {
      this.handleContextLost();
      return null;
    }
    return this.canvas;
  }
}

let sharedStage: StagePortRenderer | null = null;
let sharedFailed = false;
let recreateAttempts = 0;
let lastRecreateMs = 0;

function tryRebuildSharedStage(): StagePortRenderer | null {
  const now = performance.now();
  if (recreateAttempts >= 6 && now - lastRecreateMs < 5000) return sharedStage;
  if (now - lastRecreateMs >= 5000) recreateAttempts = 0;
  recreateAttempts++;
  lastRecreateMs = now;
  const prev = sharedStage;
  sharedStage = null;
  try {
    prev?.dispose();
  } catch { /* ignore */ }
  try {
    sharedStage = new StagePortRenderer();
    return sharedStage;
  } catch (e) {
    console.warn("WebGL2 重建失败，自动回退 2D 管线:", e);
    sharedFailed = true;
    return null;
  }
}

/** 切回前台时唤醒已丢失的 WebGL2 上下文（若 WebView 未自动触发 contextrestored 则在短延迟后重建实例） */
export function recoverSharedStageOnForeground(): void {
  if (typeof document === "undefined" || document.hidden) return;
  if (!sharedStage) return;
  if (sharedStage.isPermanentlyBroken()) {
    tryRebuildSharedStage();
    return;
  }
  if (sharedStage.isLost()) {
    sharedStage.markForegroundResume();
  }
}

export function getSharedStageRenderer(): StagePortRenderer | null {
  if (sharedFailed || typeof document === "undefined") return null;
  if (!sharedStage) {
    try {
      sharedStage = new StagePortRenderer();
    } catch (e) {
      console.warn("WebGL2 初始化失败，自动回退 2D 管线:", e);
      sharedFailed = true;
      return null;
    }
    return sharedStage;
  }
  if (sharedStage.isPermanentlyBroken()) {
    return tryRebuildSharedStage();
  }
  if (sharedStage.isLost() && !document.hidden && sharedStage.getForegroundLostMs() > 250) {
    return tryRebuildSharedStage();
  }
  return sharedStage;
}
