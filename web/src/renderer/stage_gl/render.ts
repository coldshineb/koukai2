// renderer/stage_gl/render.ts — StagePortRenderer: 每帧渲染（G-Buffer → 光照 → 泛光 → 合成）
// 这组方法由 stage_gl.ts 的 mixinMethods 挂到 StagePortRenderer.prototype 上； 方法里的 this 即 StagePortRenderer（ThisType）。
import type { StagePortRenderer } from "../stage_gl.ts";
import type { StageSprite, StageBuilding, StageRenderParams } from "./types.ts";
import { getGraphicsQualityProfile } from "../../platform/graphics_quality.ts";

export const renderMethods = {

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
  },

  renderInternal(p: StageRenderParams): HTMLCanvasElement | null {
    const gl = this.gl;
    const isSea = p.sceneKind === "sea";
    const keyPfx = isSea ? "sea_" : "";
    const rw = Math.max(1, Math.round(p.rw ?? p.vw));
    const rh = Math.max(1, Math.round(p.rh ?? p.vh));
    this.ensureTargets(rw, rh);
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
    gl.viewport(0, 0, rw, rh);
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
    gl.viewport(0, 0, rw, rh);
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
    const oc = p.oceanCurrent ?? [0, 0];
    const od = p.oceanDrift ?? [0, 0];
    const q = getGraphicsQualityProfile();
    gl.uniform2f(this.uLoc(this.progLight, "uOceanCurrent"), oc[0], oc[1]);
    gl.uniform2f(this.uLoc(this.progLight, "uOceanDrift"), od[0], od[1]);
    gl.uniform1f(this.uLoc(this.progLight, "uLitDither"), this.litIsFloat ? 0.0 : 1.0 / 255.0);
    gl.uniform1f(this.uLoc(this.progLight, "uShadowLevel"), q.shadowLevel);
    gl.uniform1f(this.uLoc(this.progLight, "uAtmosphereLevel"), q.atmosphereLevel);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- Pass 3: 1/4 分辨率 HDR Bloom ----
    if (q.bloomPasses > 0 && q.bloomStrength > 0.001) {
      const bw = Math.max(64, Math.floor(rw / 4));
      const bh = Math.max(64, Math.floor(rh / 4));
      gl.viewport(0, 0, bw, bh);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboBloomA);
      gl.useProgram(this.progBloomExt);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
      gl.uniform1i(this.uLoc(this.progBloomExt, "uLitTex"), 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.useProgram(this.progBloomBlur);
      const uTexLoc = this.uLoc(this.progBloomBlur, "uTex");
      const uDirLoc = this.uLoc(this.progBloomBlur, "uDir");
      for (let pass = 0; pass < q.bloomPasses; pass++) {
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
    }

    // ---- Pass 4: Tilt-Shift 微距景深 + Bloom + ACES 输出 ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, rw, rh);
    gl.useProgram(this.progFinal);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.texLit);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texBloomA);
    gl.uniform1i(this.uLoc(this.progFinal, "uLitTex"), 0);
    gl.uniform1i(this.uLoc(this.progFinal, "uBloomTex"), 1);
    gl.uniform2f(this.uLoc(this.progFinal, "uViewSize"), p.vw, p.vh);
    gl.uniform1f(this.uLoc(this.progFinal, "uFade"), p.fade);
    gl.uniform1f(this.uLoc(this.progFinal, "uDofStrength"), (isSea ? 0.08 : 0.45) * q.dofScale);
    gl.uniform1f(this.uLoc(this.progFinal, "uBloomStrength"), q.bloomStrength);
    gl.uniform1f(this.uLoc(this.progFinal, "uVignetteStrength"), q.vignetteStrength);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost()) {
      this.handleContextLost();
      return null;
    }
    return this.canvas;
  },
} satisfies ThisType<StagePortRenderer>;

export type RenderMethods = typeof renderMethods;
