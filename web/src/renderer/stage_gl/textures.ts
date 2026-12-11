// renderer/stage_gl/textures.ts — StagePortRenderer: 渲染目标、贴图缓存与地图贴图同步
// 这组方法由 stage_gl.ts 的 mixinMethods 挂到 StagePortRenderer.prototype 上； 方法里的 this 即 StagePortRenderer（ThisType）。
import type { StagePortRenderer } from "../stage_gl.ts";
import { createRgbaTex, createLitTarget } from "./util.ts";
import type { StageImageSource } from "./types.ts";

export const texturesMethods = {

  ensureTargets(vw: number, vh: number) {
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
  },

  uLoc(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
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
  },

  hasImageTex(key: string, url: string | null | undefined): boolean {
    if (!url || !this.isReady()) return false;
    const ent = this.imgTexCache.get(key);
    return Boolean(ent && ent.url === url && ent.tex);
  },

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
  },

  releaseSeaTextures(): void {
    const gl = this.gl;
    for (const key of ["sea_alb", "sea_nrm", "sea_mat", "sea_chAlb", "sea_chNrm"]) {
      const ent = this.imgTexCache.get(key);
      if (ent) {
        gl.deleteTexture(ent.tex);
        this.imgTexCache.delete(key);
      }
    }
  },

  releaseAllTextures(): void {
    const gl = this.gl;
    for (const ent of this.imgTexCache.values()) {
      gl.deleteTexture(ent.tex);
    }
    this.imgTexCache.clear();
    this.mapHash = 0;
    this.groundHash = 0;
  },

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
  },

  getDummyTex(): WebGLTexture {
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
  },

  getImageTex(key: string, img: StageImageSource | null | undefined, linear: boolean, url?: string | null): WebGLTexture {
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
      // 不透明地面/海面高频图集开启受限层级 Mipmap，彻底消除 1x/低 DPR 横向滚动时的地砖摩尔纹与法线闪烁，同时避免跨象限渗色
      const mipMaxLevel =
        !linear ? 0
          : key === "ground_alb" || key === "ground_nrm" ? 3
            : key === "sea_alb" || key === "sea_nrm" || key === "sea_mat" ? 2
              : 0;
      if (mipMaxLevel > 0) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, mipMaxLevel);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
      }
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
  },

  syncMapTexture(mapBytes: Uint8Array, mapW: number, mapH: number) {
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
  },

  syncGroundMapTexture(bytes: Uint8Array, w: number, hMap: number) {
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
  },
} satisfies ThisType<StagePortRenderer>;

export type TexturesMethods = typeof texturesMethods;
