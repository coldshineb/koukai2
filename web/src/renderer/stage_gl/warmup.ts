// renderer/stage_gl/warmup.ts — StagePortRenderer: 着色器编译进度与管线预热
// 这组方法由 stage_gl.ts 的 mixinMethods 挂到 StagePortRenderer.prototype 上； 方法里的 this 即 StagePortRenderer（ThisType）。
import type { StagePortRenderer } from "../stage_gl.ts";
import { finalizeProgram, startProgram } from "./util.ts";

export const warmupMethods = {

  /** 增量启动 1 套着色器编译与链接（用于主标题后台错峰预热，避免单帧主线程卡顿） */
  startNextProgram(): boolean {
    if (!this.isReady() || this.programQueue.length === 0) return false;
    const spec = this.programQueue.shift()!;
    const item = startProgram(this.gl, spec.vs, spec.fs);
    this[spec.field] = item.prog;
    this.pendingPrograms.push(item);
    this.gl.flush();
    return true;
  },

  /** 确保全部 7 套着色器均已提交到 GPU 队列 */
  ensureAllProgramsStarted(): void {
    while (this.programQueue.length > 0) {
      if (!this.startNextProgram()) break;
    }
  },

  finalizePendingPrograms(): void {
    this.ensureAllProgramsStarted();
    if (this.pendingPrograms.length === 0) return;
    for (const item of this.pendingPrograms) {
      finalizeProgram(this.gl, item);
    }
    this.pendingPrograms = [];
  },

  /**
   * 标题界面后台无阻塞单步编译：
   * 1. 每次最多启动 1 套着色器；
   * 2. 若支持 KHR_parallel_shader_compile，每次最多回收 1 套已编译完成的着色器；
   * 3. 若浏览器不支持并行编译扩展，不在主标题同步阻塞查询 LINK_STATUS，留到进游戏黑屏阶段统一收尾。
   */
  stepBackgroundCompile(): boolean {
    if (!this.isReady()) return true;
    if (this.programQueue.length > 0) {
      this.startNextProgram();
      return false;
    }
    if (this.pendingPrograms.length === 0) return true;
    if (!this.parallelCompileExt) return true;
    for (let i = 0; i < this.pendingPrograms.length; i++) {
      const item = this.pendingPrograms[i];
      if (this.gl.getProgramParameter(item.prog, this.parallelCompileExt.COMPLETION_STATUS_KHR)) {
        this.pendingPrograms.splice(i, 1);
        finalizeProgram(this.gl, item);
        break;
      }
    }
    return this.pendingPrograms.length === 0;
  },

  areProgramsCompiled(): boolean {
    if (this.programQueue.length > 0) return false;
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
  },

  /** 非阻塞读取当前 7 套着色器的并行编译完成进度 */
  getCompileProgress(): { done: number; total: number } {
    const total = this.totalPrograms || 7;
    const started = total - this.programQueue.length;
    const finalized = Math.max(0, started - this.pendingPrograms.length);
    if (this.pendingPrograms.length === 0) return { done: finalized, total };
    if (this.parallelCompileExt) {
      let readyPending = 0;
      for (const item of this.pendingPrograms) {
        if (this.gl.getProgramParameter(item.prog, this.parallelCompileExt.COMPLETION_STATUS_KHR)) {
          readyPending++;
        }
      }
      return { done: finalized + readyPending, total };
    }
    return { done: finalized, total };
  },

  /** 在主标题空闲期无阻塞分步推进着色器编译，不提前分配大尺寸 FBO 避免卡顿 */
  pollWarmup(_vw = 1280, _vh = 720): boolean {
    if (!this.isReady()) return true;
    return this.stepBackgroundCompile();
  },

  flush(): void {
    if (this.isReady()) this.gl.flush();
  },

  isPipelineWarmed(): boolean {
    return this.pipelineWarmed;
  },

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
      gl.uniform1f(this.uLoc(this.progLight, "uLitDither"), this.litIsFloat ? 0.0 : 1.0 / 255.0);
      gl.uniform1f(this.uLoc(this.progLight, "uShadowLevel"), 2.0);
      gl.uniform1f(this.uLoc(this.progLight, "uAtmosphereLevel"), 2.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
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
      gl.uniform1f(this.uLoc(this.progFinal, "uBloomStrength"), 0.38);
      gl.uniform1f(this.uLoc(this.progFinal, "uVignetteStrength"), 0.42);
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
  },
} satisfies ThisType<StagePortRenderer>;

export type WarmupMethods = typeof warmupMethods;
