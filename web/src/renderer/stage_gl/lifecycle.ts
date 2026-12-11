// renderer/stage_gl/lifecycle.ts — StagePortRenderer: GL 资源创建、上下文丢失 / 恢复与销毁
// 这组方法由 stage_gl.ts 的 mixinMethods 挂到 StagePortRenderer.prototype 上； 方法里的 this 即 StagePortRenderer（ThisType）。
import type { StagePortRenderer } from "../stage_gl.ts";
import { VS_QUAD, FS_TERRAIN_GBUF, VS_SPRITE, FS_SPRITE, VS_BLD, FS_BLD, FS_SCENE_LIGHT, FS_BLOOM_EXTRACT, FS_BLOOM_BLUR, FS_FINAL } from "../stage_gl/shaders.ts";

export const lifecycleMethods = {

  initGlResources(): void {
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

    // 按需分帧错峰启动 7 套着色器编译，避免标题界面首帧同步编译导致掉帧卡顿
    this.pendingPrograms = [];
    this.programQueue = [
      { field: "progTerrain", vs: VS_QUAD, fs: FS_TERRAIN_GBUF },
      { field: "progSprite", vs: VS_SPRITE, fs: FS_SPRITE },
      { field: "progBld", vs: VS_BLD, fs: FS_BLD },
      { field: "progLight", vs: VS_QUAD, fs: FS_SCENE_LIGHT },
      { field: "progBloomExt", vs: VS_QUAD, fs: FS_BLOOM_EXTRACT },
      { field: "progBloomBlur", vs: VS_QUAD, fs: FS_BLOOM_BLUR },
      { field: "progFinal", vs: VS_QUAD, fs: FS_FINAL },
    ];
    this.totalPrograms = this.programQueue.length;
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
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  },

  handleContextLost(): void {
    this.contextLost = true;
    this.lostSinceForegroundMs = (typeof document === "undefined" || !document.hidden) ? performance.now() : 0;
    this.pendingPrograms = [];
    this.programQueue = [];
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
  },

  handleContextRestored(): void {
    try {
      if (this.gl.isContextLost()) return;
      this.initGlResources();
      this.contextLost = false;
      this.lostSinceForegroundMs = 0;
    } catch (e) {
      console.warn("WebGL2 上下文恢复失败，将重建渲染实例:", e);
      this.permanentlyBroken = true;
    }
  },

  isReady(): boolean {
    if (this.permanentlyBroken || this.contextLost) return false;
    if (this.gl.isContextLost()) {
      this.handleContextLost();
      return false;
    }
    return true;
  },

  isLost(): boolean {
    return !this.isReady();
  },

  isPermanentlyBroken(): boolean {
    return this.permanentlyBroken;
  },

  markForegroundResume(): void {
    if (this.isLost() && !this.lostSinceForegroundMs) {
      this.lostSinceForegroundMs = performance.now();
    }
  },

  getForegroundLostMs(): number {
    if (!this.isLost()) return 0;
    if (!this.lostSinceForegroundMs) {
      this.lostSinceForegroundMs = performance.now();
      return 0;
    }
    return performance.now() - this.lostSinceForegroundMs;
  },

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
  },
} satisfies ThisType<StagePortRenderer>;

export type LifecycleMethods = typeof lifecycleMethods;
