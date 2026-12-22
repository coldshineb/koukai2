// renderer/world/port.ts — 港口宽屏渲染
import { isMirandaOttomanDisguised } from "../../model/world_helpers.ts";
import { VIEW_W, VIEW_H } from "../../platform/view.ts";
import type { Screen } from "../screen.ts";
import type { PortScene } from "../../scenes/port.ts";
import { getSharedStageRenderer } from "../stage_gl.ts";
import type { StageBuilding, StageSprite } from "../stage_gl/types.ts";
import { TILE, nowMs, clamp, portModeFromTime, resolveGlTex, calcFadeFactor, evictUploadedGlImages, readyImg, drawSheetTileDirect, applyAtmosphereTint } from "./tiles.ts";
import { portSmoothBox, stepGridTween, evalGridTween, lastPortIdBox, lastPortWBox, lastPortHBox, portWaitStartMsBox, drawFloatingHud, getWideStageCtx, wideStageCanvasBox } from "./stage.ts";
import { P_MAP_W, PORT_NPC_HIDDEN } from "../../scenes/port/util.ts";

/** 16:9 全屏港口渲染器（60fps 平滑角色/NPC 移动与锁定居中镜头） */
export function renderWidePort(ctx: CanvasRenderingContext2D, scr: Screen, portScene: PortScene) {
  const art = portScene.c.art;
  const M = portScene.map;
  if (!M || !art) return;

  const vw = scr?.viewW || VIEW_W;
  const vh = scr?.viewH || VIEW_H;
  const heroWX = portScene.vx + portScene.hx;
  const heroWY = portScene.vy + portScene.hy;
  const viewCols = vw / TILE;
  const viewRows = vh / TILE;
  const maxCamX = Math.max(0, P_MAP_W - viewCols);
  const maxCamY = Math.max(0, P_MAP_W - viewRows);

  const sys = portScene.c?.sys;
  const tNow = sys?._frameDriverActive && typeof sys.lastFrameMs === "number" ? sys.lastFrameMs : nowMs();
  const portId = portScene.port ?? -1;
  const gapReset = !portSmoothBox.v || portSmoothBox.v.scene !== portScene || portSmoothBox.v.portId !== portId || tNow - portSmoothBox.v.lastMs > 220;
  const dt = gapReset ? 16 : Math.min(50, Math.max(0, tNow - portSmoothBox.v!.lastMs));

  const speedScale = Math.max(0.25, portScene.c?.sys?.timeScale || 1);
  const portWalkTicks = Math.round(8 / 1.5);
  const stepDur = Math.max(18, (portWalkTicks * 16.75) / speedScale);

  const rawCam = Boolean(portScene._rawCutsceneCamera);
  const heroTw = stepGridTween(portSmoothBox.v?.hero, heroWX, heroWY, dt, stepDur, gapReset || rawCam);
  const [visHeroX, visHeroY] = !rawCam ? evalGridTween(heroTw) : [heroWX, heroWY];
  const camX = clamp(visHeroX - (viewCols / 2 - 1), 0, maxCamX);
  const camY = clamp(visHeroY - (viewRows / 2 - 1), 0, maxCamY);

  portSmoothBox.v = {
    scene: portScene,
    portId,
    lastMs: tNow,
    hero: heroTw,
    npcs: gapReset ? Array(8).fill(undefined) : portSmoothBox.v!.npcs,
  };

  // 以整像素对齐相机，消除平滑卷动时的图块 1px 接缝
  const camPxX = clamp(Math.round(camX * TILE), 0, Math.round(maxCamX * TILE));
  const camPxY = clamp(Math.round(camY * TILE), 0, Math.round(maxCamY * TILE));
  const startCol = Math.max(0, Math.floor(camPxX / TILE));
  const endCol = Math.min(P_MAP_W - 1, Math.floor((camPxX + vw - 1) / TILE));
  const startRow = Math.max(0, Math.floor(camPxY / TILE));
  const endRow = Math.min(P_MAP_W - 1, Math.floor((camPxY + vh - 1) / TILE));

  // 收集角色清单 (先计算平滑位置以便 WebGL2 与 2D 两条路径复用)
  const SHADOW_CULL_PAD = 48;
  const visibleSprites: StageSprite[] = [];
  if (!portScene.night()) {
    for (let i = 0; i < 8; i++) {
      const n = portScene.npc(i);
      if (n.x === PORT_NPC_HIDDEN || n.y === PORT_NPC_HIDDEN) {
        portSmoothBox.v.npcs[i] = undefined;
        continue;
      }
      const nTw = stepGridTween(portSmoothBox.v.npcs[i], n.x, n.y, dt, stepDur * 1.15, gapReset);
      portSmoothBox.v.npcs[i] = nTw;
      const [nx, ny] = evalGridTween(nTw);
      const sx = Math.round(nx * TILE) - camPxX;
      const sy = Math.round(ny * TILE) - camPxY;
      if (sx < -64 - SHADOW_CULL_PAD || sx > vw + SHADOW_CULL_PAD || sy < -64 - SHADOW_CULL_PAD || sy > vh + SHADOW_CULL_PAD) continue;
      const anim = i >= 4 ? (portScene._npcFrames?.[i - 4] ?? ((portScene.toggle ^ i) & 1)) : (((n.x + n.y) & 1) === 0 ? 1 : 0);
      const localIdx = i >= 4 ? (n.d + 12) * 2 + anim : ((i & 1) * 4 + n.d + 4) * 2 + anim;
      const globalIdx = 48 + Math.max(0, Math.min(23, localIdx - 8));
      visibleSprites.push({ spriteIdx: globalIdx, xPx: sx, yPx: sy, w: TILE * 2, h: TILE * 2, sortY: sy + TILE * 2 });
    }
  } else {
    portSmoothBox.v.npcs.fill(undefined);
  }

  const hDir = portScene._lastDir ?? 2;
  const hPhase = portScene.phase ? 1 : 0;
  const isMirandaDisguised = isMirandaOttomanDisguised(portScene.m);
  const heroSpriteRow =
    typeof portScene._overrideHeroSpriteRow === "number"
      ? portScene._overrideHeroSpriteRow
      : isMirandaDisguised
        ? 6
        : portScene.m.globals.hero;
  const heroSpriteIdx = heroSpriteRow * 8 + hDir * 2 + hPhase;
  const hxPx = Math.round(visHeroX * TILE) - camPxX;
  const hyPx = Math.round(visHeroY * TILE) - camPxY;
  if (!portScene._hideHeroSprite) {
    visibleSprites.push({ spriteIdx: heroSpriteIdx, xPx: hxPx, yPx: hyPx, w: TILE * 2, h: TILE * 2, sortY: hyPx + TILE * 2 });
  }
  if (Array.isArray(portScene._extraCutsceneSprites)) {
    for (const ex of portScene._extraCutsceneSprites) {
      const exPx = Math.round(ex.wx * TILE) - camPxX;
      const eyPx = Math.round(ex.wy * TILE) - camPxY;
      if (exPx < -64 - SHADOW_CULL_PAD || exPx > vw + SHADOW_CULL_PAD || eyPx < -64 - SHADOW_CULL_PAD || eyPx > vh + SHADOW_CULL_PAD) continue;
      visibleSprites.push({ spriteIdx: ex.spriteIdx, xPx: exPx, yPx: eyPx, w: TILE * 2, h: TILE * 2, sortY: eyPx + TILE * 2 });
    }
  }

  const portMode = typeof portScene.time === "number" ? portModeFromTime(portScene.time) : undefined;

  const glCandidate = getSharedStageRenderer();
  const glLive = glCandidate && glCandidate.isReady() ? glCandidate : null;
  const portLayout = portScene.layoutBaseMap && portScene.portLayout ? portScene.portLayout : null;
  const bldAlbS = resolveGlTex(glLive, art, "bld_alb", portLayout ? art.buildingAtlasUrl?.(portLayout.style) : null);
  const bldNrmS = resolveGlTex(glLive, art, "bld_nrm", portLayout ? art.buildingAtlasNormalUrl?.(portLayout.style) : null);
  const bldMatS = resolveGlTex(glLive, art, "bld_mat", portLayout ? art.buildingAtlasMatUrl?.(portLayout.style) : null);
  const groundAlbS = resolveGlTex(glLive, art, "ground_alb", portLayout ? art.groundAtlasUrl?.() : null);
  const groundNrmS = resolveGlTex(glLive, art, "ground_nrm", portLayout ? art.groundNormalUrl?.() : null);
  const arrowAlbS = resolveGlTex(glLive, art, "door_arrow_alb", art.doorArrowsUrl?.());
  const arrowNrmS = resolveGlTex(glLive, art, "door_arrow_nrm", art.doorArrowsNormalUrl?.());
  const propsAlbS = resolveGlTex(glLive, art, "port_props_alb", portLayout ? art.portPropsUrl?.() : null);
  const propsNrmS = resolveGlTex(glLive, art, "port_props_nrm", portLayout ? art.portPropsNormalUrl?.() : null);
  const portShipsAlbS = resolveGlTex(glLive, art, "port_ships_alb", portLayout ? art.sheetUrl?.("sea_ships") : null);
  const portShipsNrmS = resolveGlTex(glLive, art, "port_ships_nrm", portLayout ? art.sheetNormalUrl?.("sea_ships") : null);
  const useLayoutBuildings = Boolean(portLayout && (portLayout.buildings.length === 0 || bldAlbS.ready));
  const mapBytes: Uint8Array = portScene.layoutBaseMap ?? M;
  const visibleBuildings: StageBuilding[] = [];
  if (useLayoutBuildings && portLayout) {
    for (const b of portLayout.buildings) {
      if (!b.uvRect) continue;
      const bx = b.x * TILE - camPxX;
      const by = b.y * TILE - camPxY;
      const bw = b.w * TILE;
      const bh = b.h * TILE;
      if (bx + bw <= -SHADOW_CULL_PAD || bx >= vw + SHADOW_CULL_PAD || by + bh <= -SHADOW_CULL_PAD || by >= vh + SHADOW_CULL_PAD) continue;
      visibleBuildings.push({
        xPx: bx,
        yPx: by,
        w: bw,
        h: bh,
        sortY: by + bh,
        uvRect: b.uvRect,
      });
    }
  }

  // 港湾固定停泊帆船（配置写死在 port_layouts.json，位置恒定不随进港随机变化）
  const visiblePortShips: StageBuilding[] = [];
  if (useLayoutBuildings && portLayout && Array.isArray(portLayout.ships) && portLayout.ships.length > 0 && portShipsAlbS.ready) {
    const shipsMeta = art.sheet?.("sea_ships");
    const scols = shipsMeta?.cols || 8;
    const srows = shipsMeta?.rows || 4;
    const spPadU = 0.5 / Math.max(1, scols * 128);
    const spPadV = 0.5 / Math.max(1, srows * 128);
    for (const sh of portLayout.ships) {
      const sw = Math.round(sh.size * TILE);
      const shPx = sw;
      const sx = Math.round(sh.x * TILE - sw * 0.5 - camPxX);
      const bob = Math.sin(tNow * 0.0022 + sh.x * 0.7 + sh.y * 0.5) * 1.4;
      const sy = sh.y * TILE - shPx * 0.90 - camPxY + bob;
      if (sx + sw <= -SHADOW_CULL_PAD || sx >= vw + SHADOW_CULL_PAD || sy + shPx <= -SHADOW_CULL_PAD || sy >= vh + SHADOW_CULL_PAD) continue;
      const col = sh.spriteIdx % scols;
      const row = Math.floor(sh.spriteIdx / scols);
      visiblePortShips.push({
        xPx: sx,
        yPx: sy,
        w: sw,
        h: shPx,
        sortY: Math.round(sh.y * TILE - camPxY),
        uvRect: [col / scols + spPadU, row / srows + spPadV, (col + 1) / scols - spPadU, (row + 1) / srows - spPadV],
      });
    }
  }

  // 草地固定装饰：低矮野草/花丛（贴地绘于人物脚下）与立面树木/灌木（按树干底 sortY 交错遮挡，100% 不阻挡行走）
  const visibleGroundProps: StageBuilding[] = [];
  const visibleUprightProps: StageBuilding[] = [];
  if (useLayoutBuildings && portLayout && Array.isArray(portLayout.props) && portLayout.props.length > 0 && propsAlbS.ready) {
    for (const pr of portLayout.props) {
      const pw = Math.round(pr.size * TILE);
      const ph = pw;
      const px = Math.round(pr.x * TILE - pw * 0.5 - camPxX);
      const py = Math.round(pr.y * TILE - ph * 0.95 - camPxY);
      if (px + pw <= -SHADOW_CULL_PAD || px >= vw + SHADOW_CULL_PAD || py + ph <= -SHADOW_CULL_PAD || py >= vh + SHADOW_CULL_PAD) continue;
      const item: StageBuilding = {
        xPx: px,
        yPx: py,
        w: pw,
        h: ph,
        sortY: Math.round(pr.y * TILE - camPxY),
        uvRect: pr.uvRect,
      };
      if (pr.ground) visibleGroundProps.push(item);
      else visibleUprightProps.push(item);
    }
  }

  const visibleDoorArrows: StageBuilding[] = [];
  if (useLayoutBuildings && portScene.entrances && arrowAlbS.ready) {
    const arrowStyle = (portLayout?.style ?? 0) % 7;
    const u0 = arrowStyle / 7 + 0.002;
    const u1 = (arrowStyle + 1) / 7 - 0.002;
    const aSz = Math.round(TILE * 0.86);
    for (let k = 0; k < 12; k++) {
      const [dxTile, dyTile] = portScene.entrance(k);
      if ((dxTile === 0 && dyTile === 0) || dxTile >= P_MAP_W - 1 || dyTile >= P_MAP_W - 1) continue;
      const bob = Math.sin(tNow * 0.0045 + k * 0.7) * 3.0;
      const ax = Math.round((dxTile + 1.0) * TILE - aSz * 0.5 - camPxX);
      const ay = Math.round((dyTile + 1.04) * TILE + bob - camPxY);
      const bldBottom = (dyTile + 1.0) * TILE - camPxY;
      if (ax + aSz <= 0 || ax >= vw || ay + aSz <= 0 || ay >= vh) continue;
      visibleDoorArrows.push({ xPx: ax, yPx: ay, w: aSz, h: aSz, sortY: bldBottom + 2, uvRect: [u0, 0.004, u1, 0.996] });
    }
  }

  // 优先走 WebGL2 实时光影/法线/阴影/波光水面/移轴景深管线
  if (glCandidate) {
    const charsMeta = art.sheet?.("chars");
    const glBldReady = !portLayout || portLayout.buildings.length === 0 || (bldAlbS.ready && bldNrmS.ready && bldMatS.ready);
    const glArrowReady = !portLayout || visibleDoorArrows.length === 0 || (arrowAlbS.ready && arrowNrmS.ready);
    const useGlGround = Boolean(useLayoutBuildings && portScene.groundMap && groundAlbS.ready && groundNrmS.ready);
    const chAlbS = resolveGlTex(glLive, art, "chAlb", art.sheetUrl?.("chars"));
    const chNrmS = resolveGlTex(glLive, art, "chNrm", art.sheetNormalUrl?.("chars"));
    const useGlArrows = Boolean(useLayoutBuildings && visibleDoorArrows.length > 0 && arrowAlbS.ready && arrowNrmS.ready);
    const useGlPortShips = Boolean(useLayoutBuildings && visiblePortShips.length > 0 && portShipsAlbS.ready && portShipsNrmS.ready);
    const useGlPortProps = Boolean(
      useLayoutBuildings &&
      (visibleGroundProps.length > 0 || visibleUprightProps.length > 0) &&
      propsAlbS.ready &&
      propsNrmS.ready,
    );
    if (
      glLive &&
      charsMeta &&
      glBldReady &&
      useGlGround &&
      glArrowReady &&
      chAlbS.ready &&
      chNrmS.ready
    ) {
      const { mode, fade } = calcFadeFactor(scr, portMode);
      const baseRw = scr?.canvas?.width || vw;
      const baseRh = scr?.canvas?.height || vh;
      const glOut = glLive.render({
        vw,
        vh,
        rw: baseRw,
        rh: baseRh,
        mapBytes,
        mapW: P_MAP_W,
        mapH: P_MAP_W,
        camPxX,
        camPxY,
        tilePx: TILE,
        timeSec: tNow * 0.001,
        mode,
        fade,
        heroScreenX: hxPx + TILE,
        heroScreenY: hyPx + TILE * 1.4,
        albSheet: null,
        nrmSheet: null,
        matSheet: null,
        charsAlb: chAlbS.img,
        charsNrm: chNrmS.img,
        sheetCols: 16,
        sheetRows: 15,
        charsCols: charsMeta.cols,
        charsRows: charsMeta.rows,
        sprites: visibleSprites,
        bldAlb: useLayoutBuildings && bldAlbS.ready ? bldAlbS.img : null,
        bldNrm: useLayoutBuildings && bldNrmS.ready ? bldNrmS.img : null,
        bldMat: useLayoutBuildings && bldMatS.ready ? bldMatS.img : null,
        buildings: useLayoutBuildings && glBldReady ? visibleBuildings : undefined,
        doorArrows: useGlArrows ? visibleDoorArrows : undefined,
        doorArrowAlb: useGlArrows ? arrowAlbS.img : null,
        doorArrowNrm: useGlArrows ? arrowNrmS.img : null,
        portShips: useGlPortShips ? visiblePortShips : undefined,
        portShipsAlb: useGlPortShips ? portShipsAlbS.img : null,
        portShipsNrm: useGlPortShips ? portShipsNrmS.img : null,
        groundProps: useGlPortProps ? visibleGroundProps : undefined,
        uprightProps: useGlPortProps ? visibleUprightProps : undefined,
        portPropsAlb: useGlPortProps ? propsAlbS.img : null,
        portPropsNrm: useGlPortProps ? propsNrmS.img : null,
        groundBytes: portScene.groundMap,
        groundAtlas: groundAlbS.img,
        groundNrm: groundNrmS.img,
        imgUrls: {
          chAlb: chAlbS.url,
          chNrm: chNrmS.url,
          bld_alb: useLayoutBuildings && glBldReady ? bldAlbS.url : null,
          bld_nrm: useLayoutBuildings && glBldReady ? bldNrmS.url : null,
          bld_mat: useLayoutBuildings && glBldReady ? bldMatS.url : null,
          ground_alb: groundAlbS.url,
          ground_nrm: groundNrmS.url,
          door_arrow_alb: useGlArrows ? arrowAlbS.url : null,
          door_arrow_nrm: useGlArrows ? arrowNrmS.url : null,
          port_ships_alb: useGlPortShips ? portShipsAlbS.url : null,
          port_ships_nrm: useGlPortShips ? portShipsNrmS.url : null,
          port_props_alb: useGlPortProps ? propsAlbS.url : null,
          port_props_nrm: useGlPortProps ? propsNrmS.url : null,
        },
        portStyle: portLayout?.style ?? 0,
      });
      if (glOut && glLive.isReady()) {
        lastPortIdBox.v = portId;
        lastPortWBox.v = vw;
        lastPortHBox.v = vh;
        portWaitStartMsBox.v = 0;
        evictUploadedGlImages(art, [
          chAlbS, chNrmS, bldAlbS, bldNrmS, bldMatS, groundAlbS, groundNrmS, arrowAlbS, arrowNrmS,
          ...(useGlPortShips ? [portShipsAlbS, portShipsNrmS] : []),
          ...(useGlPortProps ? [propsAlbS, propsNrmS] : []),
        ]);
        if (!scr?.presentGlCanvas?.(glOut)) {
          ctx.imageSmoothingEnabled = glOut.width !== baseRw || glOut.height !== baseRh;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(glOut, 0, 0, glOut.width, glOut.height, 0, 0, vw, vh);
        }
        if (!scr?._skipHud) drawFloatingHud(portScene, false);
        return;
      }
    }

    // 切后台恢复 WebGL2 上下文或重传高清贴图期间，保持上一帧干净画面而不回落到旧版 2D 图块，彻底杜绝新旧材质重叠闪烁
    if (!portWaitStartMsBox.v) portWaitStartMsBox.v = tNow;
    if (tNow - portWaitStartMsBox.v < 1500) {
      if (lastPortIdBox.v !== portId || lastPortWBox.v !== vw || lastPortHBox.v !== vh) {
        ctx.fillStyle = "#081424";
        ctx.fillRect(0, 0, vw, vh);
      } else {
        scr?.keepGlCanvas?.();
      }
      if (!scr?._skipHud) drawFloatingHud(portScene, false);
      return;
    }
  } else {
    lastPortIdBox.v = -1;
    portWaitStartMsBox.v = 0;
  }

  const bldAlb = !bldAlbS.isBitmap && readyImg(bldAlbS.img as HTMLImageElement | null) ? (bldAlbS.img as HTMLImageElement) : null;
  const groundAlb = !groundAlbS.isBitmap && readyImg(groundAlbS.img as HTMLImageElement | null) ? (groundAlbS.img as HTMLImageElement) : null;
  const arrowAlb = !arrowAlbS.isBitmap && readyImg(arrowAlbS.img as HTMLImageElement | null) ? (arrowAlbS.img as HTMLImageElement) : null;
  const propsAlb = !propsAlbS.isBitmap && readyImg(propsAlbS.img as HTMLImageElement | null) ? (propsAlbS.img as HTMLImageElement) : null;
  const portShipsAlb = !portShipsAlbS.isBitmap && readyImg(portShipsAlbS.img as HTMLImageElement | null) ? (portShipsAlbS.img as HTMLImageElement) : null;
  const useLayoutBuildings2d = Boolean(portLayout && portScene.groundMap && (portLayout.buildings.length === 0 || bldAlb));

  const wctx = getWideStageCtx(ctx, vw, vh);
  wctx.fillStyle = "#081424";
  wctx.fillRect(0, 0, vw, vh);
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = "high";

  let usedLayoutMap = false;
  if (useLayoutBuildings2d && portScene.groundMap) {
    const gMap: Uint8Array = portScene.groundMap;
    const gStyle = portLayout?.style ?? 0;
    const gw = groundAlb ? (groundAlb.naturalWidth || groundAlb.width) : 0;
    const gh = groundAlb ? (groundAlb.naturalHeight || groundAlb.height) : 0;
    for (let my = startRow; my <= endRow; my++) {
      const rowOff = my * P_MAP_W;
      const dy = my * TILE - camPxY;
      for (let mx = startCol; mx <= endCol; mx++) {
        const g = gMap[rowOff + mx];
        const dx = mx * TILE - camPxX;
        if (g === 0) {
          wctx.fillStyle = "#104490";
          wctx.fillRect(dx, dy, TILE, TILE);
        } else if (groundAlb && gw > 0 && gh > 0) {
          const qx = g === 3 ? 0 : g === 2 ? gw >> 1 : (gStyle < 2 ? 0 : gw >> 1);
          const qy = g === 1 ? 0 : gh >> 1;
          wctx.drawImage(groundAlb, qx, qy, gw >> 1, gh >> 1, dx, dy, TILE, TILE);
        } else {
          wctx.fillStyle = g === 3 ? "#8c8274" : g === 2 ? "#bea06e" : "#2f6b3a";
          wctx.fillRect(dx, dy, TILE, TILE);
        }
      }
    }
    usedLayoutMap = true;
  } else {
    wctx.fillStyle = "#104490";
    wctx.fillRect(0, 0, vw, vh);
  }

  const drawAtlasSprite2d = (img: HTMLImageElement, b: StageBuilding) => {
    const [u0, v0, u1, v1] = b.uvRect;
    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    wctx.drawImage(
      img,
      Math.round(u0 * sw),
      Math.round(v0 * sh),
      Math.round((u1 - u0) * sw),
      Math.round((v1 - v0) * sh),
      b.xPx,
      b.yPx,
      b.w,
      b.h,
    );
  };

  if (useLayoutBuildings2d && visibleGroundProps.length > 0 && propsAlb) {
    for (const g of visibleGroundProps) drawAtlasSprite2d(propsAlb, g);
  }

  if (useLayoutBuildings2d && visibleDoorArrows.length > 0 && arrowAlb) {
    for (const a of visibleDoorArrows) drawAtlasSprite2d(arrowAlb, a);
  }

  type DrawItem =
    | { kind: "bld"; sortY: number; b: StageBuilding }
    | { kind: "prop"; sortY: number; b: StageBuilding }
    | { kind: "ship"; sortY: number; b: StageBuilding }
    | { kind: "sp"; sortY: number; sp: StageSprite };
  const drawItems: DrawItem[] = [];
  if (useLayoutBuildings2d && bldAlb) {
    for (const b of visibleBuildings) drawItems.push({ kind: "bld", sortY: b.sortY, b });
  }
  if (useLayoutBuildings2d && propsAlb) {
    for (const pr of visibleUprightProps) drawItems.push({ kind: "prop", sortY: pr.sortY, b: pr });
  }
  if (useLayoutBuildings2d && portShipsAlb) {
    for (const sh of visiblePortShips) drawItems.push({ kind: "ship", sortY: sh.sortY, b: sh });
  }
  for (const sp of visibleSprites) drawItems.push({ kind: "sp", sortY: sp.sortY, sp });
  drawItems.sort((a, b) => a.sortY - b.sortY);

  for (const it of drawItems) {
    if (it.kind === "bld" && bldAlb) {
      drawAtlasSprite2d(bldAlb, it.b);
    } else if (it.kind === "prop" && propsAlb) {
      drawAtlasSprite2d(propsAlb, it.b);
    } else if (it.kind === "ship" && portShipsAlb) {
      drawAtlasSprite2d(portShipsAlb, it.b);
    } else if (it.kind === "sp") {
      const sp = it.sp;
      drawSheetTileDirect(wctx, art, "chars", sp.spriteIdx, sp.xPx, sp.yPx, sp.w, sp.h, scr, false);
    }
  }

  if (usedLayoutMap) {
    applyAtmosphereTint(wctx, scr, vw, vh, portMode);
  }

  if (wideStageCanvasBox.v && wctx !== ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wideStageCanvasBox.v, 0, 0, vw, vh, 0, 0, vw, vh);
  }

  // 悬浮现代 HUD（所有日夜时段色调直接由原版 16 色调色盘呈现，无人工打灯覆层）
  if (!scr?._skipHud) drawFloatingHud(portScene, false);
}
