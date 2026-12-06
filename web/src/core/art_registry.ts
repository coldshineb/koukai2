// core/art_registry.ts — 现代标准 PNG 美术资源注册表 (对应 web/assets/art/manifest.json)
// 任何单张 PNG (头像/建筑/船型/船首像/发现物/剧情插图/背景) 皆可直接替换为高清重绘版本，无需重新打包二进位档。
import { loadJSON } from "./assets.js";

export interface ArtEntry {
  path: string;
  w: number;
  h: number;
}

export interface ArtSheetEntry extends ArtEntry {
  tileW: number;
  tileH: number;
  cols: number;
  rows: number;
  count: number;
}

export interface DuelSpriteFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface DuelFighterSheet extends ArtEntry {
  entries: DuelSpriteFrame[][];
}

export interface DuelManifest {
  decks: { sea: ArtEntry; port: ArtEntry; cliff?: ArtEntry };
  rails: { left: ArtEntry; right: ArtEntry };
  fighters: Record<string, DuelFighterSheet>;
}

export interface ArtManifest {
  format: "uw2-art-v1";
  /** 道具小图在 discoveries 池中的起始偏移（本篇 0x55 = 85，外传 0x68 = 104） */
  itemIconOffset?: number;
  portraits: Record<string, ArtEntry>;
  discoveries: Record<string, ArtEntry>;
  buildings: Record<string, ArtEntry>;
  ships: Record<string, ArtEntry>;
  figureheads: Record<string, ArtEntry>;
  events: Record<string, ArtEntry[]>;
  backgrounds: Record<string, ArtEntry>;
  sheets?: Record<string, ArtSheetEntry>;
  ending?: ArtEntry[];
  endingFaces?: ArtEntry[];
  opening?: Record<string, ArtEntry[]>;
  duel?: DuelManifest;
  graph?: Record<string, ArtEntry[]>;
  kaoParts?: Record<string, ArtSheetEntry>;
}

export class ArtRegistry {
  readonly baseUrl: string;
  manifest: ArtManifest | null = null;
  overlayManifest: ArtManifest | null = null;
  overlayBaseUrl = "";
  hdPortraits = false;
  private images = new Map<string, HTMLImageElement>();
  private loading = new Map<string, Promise<HTMLImageElement | null>>();
  private bitmaps = new Map<string, ImageBitmap>();
  private loadingBitmaps = new Map<string, Promise<ImageBitmap | null>>();

  constructor(assetsBase: string) {
    this.baseUrl = assetsBase.replace(/\/+$/, "") + "/art";
  }

  /** 切换角色头像画质模式（true = 复刻高清重绘头像，false = 原版 64×80 像素头像），并释放旧套缓存 */
  setHdPortraits(enabled: boolean): void {
    const next = Boolean(enabled);
    if (this.hdPortraits === next) return;
    this.hdPortraits = next;
    this.evictPrefix("/portraits/");
  }

  /** 切换战役覆盖清单 (如外传 art/gaiden/manifest.json); 传 null 恢复纯本篇 */
  setCampaignOverlay(manifest: ArtManifest | null, subDir = ""): void {
    this.overlayManifest = manifest;
    this.overlayBaseUrl = manifest && subDir ? `${this.baseUrl}/${subDir.replace(/^\/+|\/+$/g, "")}` : this.baseUrl;
  }

  get hasOverlay(): boolean {
    return this.overlayManifest !== null;
  }

  async load(): Promise<this> {
    try {
      this.manifest = await loadJSON(this.baseUrl + "/manifest.json");
    } catch (e) {
      console.warn("加载 art/manifest.json 失败:", e);
    }
    return this;
  }

  private resolve(entry?: ArtEntry | null, useOverlay = false): string | null {
    if (!entry) return null;
    const root = useOverlay && this.overlayBaseUrl ? this.overlayBaseUrl : this.baseUrl;
    return `${root}/${entry.path}`;
  }

  private resolveEntry(entry?: (ArtEntry & { _overlay?: boolean }) | null): string | null {
    if (!entry) return null;
    return this.resolve(entry, !!entry._overlay);
  }

  private markOverlay<T extends ArtEntry>(entry?: T | null): (T & { _overlay?: boolean }) | null {
    if (!entry) return null;
    return Object.assign({}, entry, { _overlay: true });
  }

  loadImage(url: string | null): Promise<HTMLImageElement | null> {
    if (!url || typeof Image === "undefined") return Promise.resolve(null);
    const cached = this.images.get(url);
    if (cached) return Promise.resolve(cached);
    let p = this.loading.get(url);
    if (!p) {
      p = new Promise<HTMLImageElement | null>(resolve => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          this.images.set(url, img);
          this.loading.delete(url);
          resolve(img);
        };
        img.onerror = () => {
          this.loading.delete(url);
          resolve(null);
        };
        img.src = url;
      });
      this.loading.set(url, p);
    }
    return p;
  }

  getImage(url: string | null): HTMLImageElement | null {
    if (!url) return null;
    const cached = this.images.get(url);
    if (cached) return cached;
    void this.loadImage(url);
    return null;
  }

  async preloadUrls(urls: (string | null | undefined)[]): Promise<void> {
    await Promise.all(urls.filter((u): u is string => !!u).map(u => this.loadImage(u)));
  }

  /** 在后台线程通过 fetch + createImageBitmap 解码贴图，完全绕开 Blink MemoryCache 避免双份驻留 */
  loadGlBitmap(url: string | null): Promise<ImageBitmap | null> {
    if (!url || typeof fetch !== "function" || typeof createImageBitmap !== "function") {
      return Promise.resolve(null);
    }
    const cached = this.bitmaps.get(url);
    if (cached) {
      if (cached.width > 0 && cached.height > 0) return Promise.resolve(cached);
      this.bitmaps.delete(url);
    }
    let p = this.loadingBitmaps.get(url);
    if (!p) {
      p = (async () => {
        try {
          const res = await fetch(url, { cache: "no-store" });
          if (!res.ok) return null;
          const blob = await res.blob();
          const bm = await createImageBitmap(blob, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
          });
          if (this.loadingBitmaps.get(url) !== p) {
            try { bm.close(); } catch { /* ignore */ }
            return null;
          }
          this.loadingBitmaps.delete(url);
          this.bitmaps.set(url, bm);
          return bm;
        } catch {
          if (this.loadingBitmaps.get(url) === p) this.loadingBitmaps.delete(url);
          return null;
        }
      })();
      this.loadingBitmaps.set(url, p);
    }
    return p;
  }

  getGlBitmap(url: string | null): ImageBitmap | null {
    if (!url) return null;
    const cached = this.bitmaps.get(url);
    if (cached) {
      if (cached.width > 0 && cached.height > 0) return cached;
      this.bitmaps.delete(url);
    }
    void this.loadGlBitmap(url);
    return null;
  }

  async preloadGlUrls(urls: (string | null | undefined)[]): Promise<void> {
    if (typeof createImageBitmap !== "function" || typeof fetch !== "function") {
      await this.preloadUrls(urls);
      return;
    }
    await Promise.all(urls.filter((u): u is string => !!u).map(u => this.loadGlBitmap(u)));
  }

  evictGlBitmap(url: string | null | undefined, expectedBitmap?: ImageBitmap | null): boolean {
    if (!url) return false;
    const bm = this.bitmaps.get(url);
    if (expectedBitmap && bm !== expectedBitmap) return false;
    this.loadingBitmaps.delete(url);
    if (!bm) return false;
    this.bitmaps.delete(url);
    try { bm.close(); } catch { /* ignore */ }
    return true;
  }

  /** 释放单张缓存位图及其底层解码内存（若仍在页面渲染需确保不再直接通过 getImage 读取） */
  evictUrl(url: string | null | undefined): boolean {
    if (!url) return false;
    this.loading.delete(url);
    const img = this.images.get(url);
    if (!img) return false;
    this.images.delete(url);
    try {
      img.onload = null;
      img.onerror = null;
      img.src = "";
    } catch { /* ignore */ }
    return true;
  }

  /** 触发宿主内存缓存清理（如 Electron Blink MemoryCache），立刻回收已释放解码图块 */
  trimNativeCache(): void {
    try {
      if (typeof window !== "undefined") {
        (window as any).uw2Storage?.trimMemory?.();
      }
    } catch { /* ignore */ }
  }

  /**
   * 仅保留当前所在港口风貌的高清图集与建筑图集，其余风貌与一次性过场/单挑大图全部释放。
   * 传 `(null, null)`（如出海时）会连带清理全部港口高清资源与共享地面/门前箭头图集。
   */
  retainPortHdStyle(activeChipSet: string | null, activeStyle: number | null): number {
    let evicted = 0;
    const dropGround = activeChipSet === null && activeStyle === null;
    const evictMatching = (keys: Iterable<string>, dropFn: (u: string) => boolean): boolean => {
      let did = false;
      for (const url of [...keys]) {
        const mSheet = /\/hd\/sheets\/(portchip_\d+)(?:_nrm|_mat)?\.png$/.exec(url);
        if (mSheet) {
          if (mSheet[1] !== activeChipSet && dropFn(url)) did = true;
          continue;
        }
        const mBld = /\/hd\/buildings\/bld_style_(\d+)(?:_nrm|_mat)?\.png$/.exec(url);
        if (mBld) {
          if (Number(mBld[1]) !== activeStyle && dropFn(url)) did = true;
          continue;
        }
        if (dropGround && /\/hd\/buildings\/hd_(?:ground_atlas|door_arrows|port_props)(?:_nrm)?\.png$/.test(url)) {
          if (dropFn(url)) did = true;
          continue;
        }
        if (/\/art\/(?:gaiden\/)?(?:opening|ending|events|duel)\//.test(url)) {
          if (dropFn(url)) did = true;
          continue;
        }
        if (/\/(?:hd\/)?sheets\/(?:battle_|naval_battle|board_fx|gamble_)/.test(url)) {
          if (dropFn(url)) did = true;
          continue;
        }
        if (dropGround && /\/(?:hd\/)?sheets\/portchip_\d+\.png$/.test(url)) {
          if (dropFn(url)) did = true;
        }
      }
      return did;
    };
    for (const url of [...this.images.keys()]) {
      if (evictMatching([url], u => this.evictUrl(u))) evicted++;
    }
    evictMatching(this.bitmaps.keys(), u => this.evictGlBitmap(u));
    if (evicted > 0) this.trimNativeCache();
    return evicted;
  }

  /** 按 URL 子串前缀释放不再使用的解码大图（例如片头/海战/赌博退出后） */
  evictPrefix(substr: string): number {
    let evicted = 0;
    for (const url of [...this.images.keys()]) {
      if (url.includes(substr) && this.evictUrl(url)) evicted++;
    }
    for (const url of [...this.bitmaps.keys()]) {
      if (url.includes(substr)) this.evictGlBitmap(url);
    }
    if (evicted > 0) this.trimNativeCache();
    return evicted;
  }

  // 直接将单张 PNG (支持任意倍数高清重绘版本) 绘制到 Screen 的 HD 2D 画布
  drawEntry(
    scr: any,
    entry: ArtEntry | null | undefined,
    dx: number,
    dy: number,
    opts?: { dw?: number; dh?: number; transparent?: boolean; smooth?: boolean | null },
  ): boolean {
    if (!entry || !scr?.drawImage) return false;
    const url = this.resolveEntry(entry as any);
    const dw = opts?.dw ?? entry.w;
    const dh = opts?.dh ?? entry.h;
    const drawNow = (img: HTMLImageElement) => {
      const sw = img.naturalWidth || entry.w;
      const sh = img.naturalHeight || entry.h;
      scr.drawImage(img, 0, 0, sw, sh, dx, dy, dw, dh, {
        transparent: opts?.transparent ?? false,
        smooth: opts?.smooth ?? null,
      });
    };
    const cached = this.images.get(url!);
    if (cached) {
      drawNow(cached);
      return true;
    }
    void this.loadImage(url).then(img => {
      if (img) drawNow(img);
    });
    return true;
  }

  // 直接将图集切片绘制到 Screen 的 HD 2D 画布 (自动适配高清重绘图集的实际分辨率)
  drawSheetTile(
    scr: any,
    sheetName: string,
    tileIdx: number,
    dx: number,
    dy: number,
    opts?: { dw?: number; dh?: number; transparent?: boolean; smooth?: boolean | null; sxOff?: number; syOff?: number; sw?: number; sh?: number },
  ): boolean {
    const meta = this.sheet(sheetName);
    if (!meta || !scr?.drawImage || tileIdx < 0 || tileIdx >= meta.count) return false;
    const url = this.resolveEntry(meta as any);
    const dw = opts?.dw ?? opts?.sw ?? meta.tileW;
    const dh = opts?.dh ?? opts?.sh ?? meta.tileH;
    const col = tileIdx % meta.cols;
    const row = Math.floor(tileIdx / meta.cols);
    const drawNow = (img: HTMLImageElement) => {
      const scaleX = (img.naturalWidth || meta.w) / meta.w;
      const scaleY = (img.naturalHeight || meta.h) / meta.h;
      const sx = (col * meta.tileW + (opts?.sxOff ?? 0)) * scaleX;
      const sy = (row * meta.tileH + (opts?.syOff ?? 0)) * scaleY;
      const sw = (opts?.sw ?? meta.tileW) * scaleX;
      const sh = (opts?.sh ?? meta.tileH) * scaleY;
      scr.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh, {
        transparent: opts?.transparent ?? false,
        smooth: opts?.smooth ?? null,
      });
    };
    const cached = this.images.get(url!);
    if (cached) {
      drawNow(cached);
      return true;
    }
    void this.loadImage(url).then(img => {
      if (img) drawNow(img);
    });
    return true;
  }

  portraitEntry(faceId: number, allowHd = true): ArtEntry | null {
    const k = String(faceId & 0xff);
    const useHd = allowHd && this.hdPortraits;
    const ov = this.overlayManifest?.portraits?.[k];
    if (ov) {
      const e = useHd ? { ...ov, path: `hd/${ov.path}` } : ov;
      return this.markOverlay(e);
    }
    const base = this.manifest?.portraits[k] ?? null;
    if (!base) return null;
    return useHd ? { ...base, path: `hd/${base.path}` } : base;
  }

  discoveryEntry(id: number): ArtEntry | null {
    const k = String(id & 0xff);
    const ov = this.overlayManifest?.discoveries?.[k];
    if (ov) return this.markOverlay(ov);
    return this.manifest?.discoveries[k] ?? null;
  }

  /** 道具小图在 discoveries 图集池中的起始索引偏移（本篇 0x55 = 85；外传新增 19 格发现物后移至 0x68 = 104） */
  itemIconOffset(): number {
    if (typeof this.overlayManifest?.itemIconOffset === "number") {
      return this.overlayManifest.itemIconOffset;
    }
    if (this.hasOverlay) return 0x68;
    return typeof this.manifest?.itemIconOffset === "number" ? this.manifest.itemIconOffset : 0x55;
  }

  itemEntry(iconId: number): ArtEntry | null {
    const idx = (iconId & 0xff) + this.itemIconOffset();
    if (idx < 0 || idx > 0xff) return null;
    return this.discoveryEntry(idx);
  }

  figureheadEntry(id: number): ArtEntry | null {
    const k = String(id & 0xff);
    const ov = this.overlayManifest?.figureheads?.[k];
    if (ov) return this.markOverlay(ov);
    return this.manifest?.figureheads[k] ?? null;
  }

  graphEntry(fileName: string, index: number): ArtEntry | null {
    const key = fileName.toUpperCase();
    const list = this.manifest?.graph?.[key];
    if (list?.[index]) return list[index];
    // 外传 EVENT.DAT (或 EVENT1..2.DAT 映射至 overlayManifest.events.gaiden)
    if (this.overlayManifest?.events?.gaiden && /^EVENT\d*\.DAT$/i.test(fileName)) {
      const ov = this.overlayManifest.events.gaiden[index];
      if (ov) return this.markOverlay(ov);
    }
    // 兼容 EVENT0.DAT..EVENT6.DAT
    const m = /^EVENT(\d)\.DAT$/i.exec(fileName);
    if (m) return this.manifest?.events[`event${m[1]}`]?.[index] ?? null;
    return null;
  }

  kaoPartSheet(name: string): ArtSheetEntry | null {
    const base = this.manifest?.kaoParts?.[name] ?? null;
    if (!base) return null;
    return this.hdPortraits ? { ...base, path: `hd/${base.path}` } : base;
  }

  portraitUrl(faceId: number, allowHd = true): string | null {
    return this.resolveEntry(this.portraitEntry(faceId, allowHd) as any);
  }

  /** 外传角色预览头像路径（新游戏角色选择卡片在激活外传 overlay 前调用，同样跟随 hdPortraits 开关） */
  gaidenPortraitUrl(faceId: number): string {
    const idStr = String(faceId & 0xff).padStart(3, "0");
    return `${this.baseUrl}/gaiden/${this.hdPortraits ? "hd/" : ""}portraits/portrait_${idStr}.png`;
  }

  discoveryUrl(id: number): string | null {
    return this.resolveEntry(this.discoveryEntry(id) as any);
  }

  itemUrl(iconId: number): string | null {
    return this.resolveEntry(this.itemEntry(iconId) as any);
  }

  buildingUrl(id: number): string | null {
    const k = String(id & 0xff);
    const ov = this.overlayManifest?.buildings?.[k];
    if (ov) return this.resolve(ov, true);
    return this.resolve(this.manifest?.buildings[k]);
  }

  shipUrl(typeId: number): string | null {
    const k = String(typeId & 0xff);
    const ov = this.overlayManifest?.ships?.[k];
    if (ov) return this.resolve(ov, true);
    return this.resolve(this.manifest?.ships[k]);
  }

  figureheadUrl(id: number): string | null {
    return this.resolveEntry(this.figureheadEntry(id) as any);
  }

  graphUrl(fileName: string, index: number): string | null {
    return this.resolveEntry(this.graphEntry(fileName, index));
  }

  eventUrl(heroNo: number, picId: number): string | null {
    if (this.overlayManifest?.events?.gaiden?.[picId]) {
      return this.resolve(this.overlayManifest.events.gaiden[picId], true);
    }
    const key = `event${heroNo}`;
    return this.resolve(this.manifest?.events[key]?.[picId]);
  }

  backgroundUrl(name: string): string | null {
    const ov = this.overlayManifest?.backgrounds?.[name];
    if (ov) return this.resolve(ov, true);
    return this.resolve(this.manifest?.backgrounds[name]);
  }

  duelDeckUrl(mode: "sea" | "port" | "cliff"): string | null {
    const ov = this.overlayManifest?.duel?.decks?.[mode];
    if (ov) return this.resolve(ov, true);
    return this.resolve(this.manifest?.duel?.decks?.[mode]);
  }

  duelFighter(key: string): { sheet: DuelFighterSheet; url: string } | null {
    const k = key.toLowerCase();
    const ov = this.overlayManifest?.duel?.fighters?.[k];
    if (ov) return { sheet: ov, url: this.resolve(ov, true)! };
    const base = this.manifest?.duel?.fighters?.[k];
    if (base) return { sheet: base, url: this.resolve(base, false)! };
    return null;
  }

  sheet(name: string): ArtSheetEntry | null {
    const ov = this.overlayManifest?.sheets?.[name];
    if (ov) return this.markOverlay(ov);
    return this.manifest?.sheets?.[name] ?? null;
  }

  /** 本篇基础图集元数据 (用于 HD 图集切片行列数，避免被外传原版 256 格 portchip 覆盖行列数) */
  baseSheet(name: string): ArtSheetEntry | null {
    return this.manifest?.sheets?.[name] ?? null;
  }

  sheetUrl(name: string): string | null {
    return this.resolveEntry(this.sheet(name) as any);
  }

  hdSheetUrl(name: string): string | null {
    if (!this.sheet(name)) return null;
    if (name === "chars" && this.overlayManifest?.sheets?.chars && this.overlayBaseUrl) {
      return `${this.overlayBaseUrl}/hd/sheets/chars.png`;
    }
    if (
      name === "chars" ||
      name === "seachip" ||
      name === "sea_ships" ||
      name === "battle_ships" ||
      name === "naval_battle" ||
      name === "battle_fx_lg" ||
      name === "battle_fx_sm" ||
      name === "battle_ball" ||
      name === "board_fx" ||
      /^portchip_[0-6]$/.test(name)
    ) {
      return `${this.baseUrl}/hd/sheets/${name}.png`;
    }
    return null;
  }

  hdSheetNormalUrl(name: string): string | null {
    if (!this.sheet(name)) return null;
    if (name === "chars" && this.overlayManifest?.sheets?.chars && this.overlayBaseUrl) {
      return `${this.overlayBaseUrl}/hd/sheets/chars_nrm.png`;
    }
    if (name === "chars" || name === "seachip" || name === "sea_ships" || /^portchip_[0-6]$/.test(name)) {
      return `${this.baseUrl}/hd/sheets/${name}_nrm.png`;
    }
    return null;
  }

  hdSheetMatUrl(name: string): string | null {
    if (!this.sheet(name)) return null;
    if (name === "seachip" || /^portchip_[0-6]$/.test(name)) {
      return `${this.baseUrl}/hd/sheets/${name}_mat.png`;
    }
    return null;
  }

  hdBuildingUrl(style: number): string {
    return `${this.baseUrl}/hd/buildings/bld_style_${style}.png`;
  }

  hdBuildingNormalUrl(style: number): string {
    return `${this.baseUrl}/hd/buildings/bld_style_${style}_nrm.png`;
  }

  hdBuildingMatUrl(style: number): string {
    return `${this.baseUrl}/hd/buildings/bld_style_${style}_mat.png`;
  }

  hdGroundAtlasUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_ground_atlas.png`;
  }

  hdGroundNormalUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_ground_atlas_nrm.png`;
  }

  hdDoorArrowsUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_door_arrows.png`;
  }

  hdDoorArrowsNormalUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_door_arrows_nrm.png`;
  }

  hdPortPropsUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_port_props.png`;
  }

  hdPortPropsNormalUrl(): string {
    return `${this.baseUrl}/hd/buildings/hd_port_props_nrm.png`;
  }

  hdBattleTerrainPropsUrl(): string {
    return `${this.baseUrl}/hd/sheets/battle_terrain_props.png`;
  }

  endingUrl(index: number): string | null {
    return this.resolve(this.manifest?.ending?.[index]);
  }

  openingUrl(pack: number, index: number): string | null {
    const key = `op${String(pack).padStart(2, "0")}`;
    return this.resolve(this.manifest?.opening?.[key]?.[index]);
  }
}
