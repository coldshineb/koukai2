// core/art_registry.ts — 现代标准 PNG 美术资源注册表 (对应 web/assets/art/manifest.json)
// 任何单张 PNG (头像/建筑/船型/船首像/发现物/剧情插图/背景) 皆可直接替换为高清重绘版本，无需重新打包二进位档。
import { loadJSON } from "../platform/assets.ts";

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
  drawOrigin: { column8px: number; pixelY: number };
  atlasRect: { x: number; y: number; width: number; height: number };
}

export interface DuelFighterSheet extends ArtEntry {
  actions: { body: DuelSpriteFrame[]; weaponLayers: DuelSpriteFrame[][] }[];
}

export interface DuelManifest {
  decks: Partial<Record<"sea" | "port" | "cliff", ArtEntry>>;
  rails?: { left: ArtEntry; right: ArtEntry };
  fighters: Record<string, DuelFighterSheet>;
}

type GraphPicture = ArtEntry | { buildingId: number } | { shipTypeId: number } | { backgroundKey: string };

export interface ArtManifest {
  format: "uw2-art-v2";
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
  ending?: Record<string, ArtEntry>;
  duel?: DuelManifest;
  graph?: Record<string, Record<string, GraphPicture>>;
  kaoParts?: Record<string, ArtSheetEntry>;
}

export class ArtRegistry {
  readonly baseUrl: string;
  manifest: ArtManifest | null = null;
  overlayManifest: ArtManifest | null = null;
  overlayBaseUrl = "";
  private images = new Map<string, HTMLImageElement>();
  private loading = new Map<string, Promise<HTMLImageElement | null>>();
  private bitmaps = new Map<string, ImageBitmap>();
  private loadingBitmaps = new Map<string, Promise<ImageBitmap | null>>();

  constructor(assetsBase: string) {
    this.baseUrl = assetsBase.replace(/\/+$/, "") + "/art";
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

  /** 低内存设备（手机 / 平板 / 内存 ≤4GB）只预载头像、剧情插图、建筑内景；桌面端再加发现物、船与船首像 */
  lowMemory = false;
  private uiPreloadRun = 0;

  /**
   * 对话 / 弹窗 / 剧情里反复出现的静态图 URL，按使用频率排序：
   * 头像 → 剧情插图 → 建筑内景 →（桌面端）发现物 / 道具图标 / 船 / 船首像。
   * 自动包含当前战役覆盖清单（外传）里的图。
   */
  uiArtUrls(): string[] {
    const out = new Set<string>();
    const add = (u: string | null) => { if (u) out.add(u); };
    for (let i = 0; i < 256; i++) add(this.portraitUrl(i));
    if (this.manifest) {
      for (const list of Object.values(this.manifest.events)) for (const e of list) add(this.resolve(e));
    }
    const ovEvents = this.overlayManifest?.events;
    if (ovEvents) {
      for (const list of Object.values(ovEvents)) for (const e of list ?? []) add(this.resolve(e, true));
    }
    for (let i = 0; i < 256; i++) add(this.buildingUrl(i));
    if (!this.lowMemory) {
      for (let i = 0; i < 256; i++) add(this.discoveryUrl(i));
      for (let i = 0; i < 256; i++) add(this.shipUrl(i));
      for (let i = 0; i < 256; i++) add(this.figureheadUrl(i));
    }
    return [...out];
  }

  /**
   * 后台一次性把上面这批图下载并解码好，之后对话框出现新头像 / 插图时不再因为现加载而白一下。
   * 少量并发、见缝插针（空闲时再取下一张），不抢游戏画面；切换战役时再调用一次即可，旧的一轮会自动停下。
   */
  async preloadUiArt(concurrency = 3): Promise<void> {
    if (typeof Image === "undefined") return;
    const run = ++this.uiPreloadRun;
    const queue = this.uiArtUrls().filter(u => !this.images.has(u));
    let next = 0;
    const idle = () => new Promise<void>(resolve => {
      const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(() => resolve(), { timeout: 120 });
      else setTimeout(resolve, 16);
    });
    const worker = async () => {
      while (run === this.uiPreloadRun && next < queue.length) {
        const url = queue[next++]!;
        const img = await this.loadImage(url);
        if (img && typeof img.decode === "function") await img.decode().catch(() => {});
        await idle();
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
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
  retainPortStyle(activeStyle: number | null): number {
    let evicted = 0;
    const dropGround = activeStyle === null;
    const evictMatching = (keys: Iterable<string>, dropFn: (u: string) => boolean): boolean => {
      let did = false;
      for (const url of [...keys]) {
        const mBld = /\/buildings\/bld_style_(\d+)(?:_nrm|_mat)?\.png$/.exec(url);
        if (mBld) {
          if (Number(mBld[1]) !== activeStyle && dropFn(url)) did = true;
          continue;
        }
        if (dropGround && /\/buildings\/(?:ground_atlas|door_arrows|port_props)(?:_nrm)?\.png$/.test(url)) {
          if (dropFn(url)) did = true;
          continue;
        }
        if (/\/art\/(?:gaiden\/)?(?:opening|ending|duel)\//.test(url)) {
          if (dropFn(url)) did = true;
          continue;
        }
        // 剧情插图 / 图档 / 建筑内景已由 preloadUiArt 一次性预载好，桌面端不再每次进港就释放（否则下次出现又会白一下）；
        // 只有低内存设备才照旧释放
        if (this.lowMemory) {
          if (/\/art\/(?:gaiden\/)?events\//.test(url) || /\/art\/graph\//.test(url) || (dropGround && /\/art\/interiors\//.test(url))) {
            if (dropFn(url)) did = true;
            continue;
          }
        }
        if (/\/sheets\/(?:battle_|naval_battle|board_fx|gamble_)/.test(url)) {
          if (dropFn(url)) did = true;
          continue;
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

  // 直接将单张 PNG (支持任意倍数重绘版本) 绘制到 Screen 的图层画布
  drawEntry(
    scr: any,
    entry: ArtEntry | null | undefined,
    dx: number,
    dy: number,
    opts?: { dw?: number; dh?: number; smooth?: boolean | null },
  ): boolean {
    if (!entry || !scr?.drawImage) return false;
    const url = this.resolveEntry(entry as any);
    const dw = opts?.dw ?? entry.w;
    const dh = opts?.dh ?? entry.h;
    const drawNow = (img: HTMLImageElement) => {
      const sw = img.naturalWidth || entry.w;
      const sh = img.naturalHeight || entry.h;
      scr.drawImage(img, 0, 0, sw, sh, dx, dy, dw, dh, {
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

  portraitEntry(faceId: number): ArtEntry | null {
    const k = String(faceId & 0xff);
    const ov = this.overlayManifest?.portraits?.[k];
    if (ov) return this.markOverlay(ov);
    return this.manifest?.portraits[k] ?? null;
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
    const base = this.manifest;
    const picture = base?.graph?.[key]?.[index];
    if (base && picture) {
      if ("buildingId" in picture) return base.buildings[picture.buildingId] ?? null;
      if ("shipTypeId" in picture) return base.ships[picture.shipTypeId] ?? null;
      if ("backgroundKey" in picture) return base.backgrounds[picture.backgroundKey] ?? null;
      return picture;
    }
    // 外传 EVENT.DAT (或 EVENT1..2.DAT 映射至 overlayManifest.events.gaiden)
    if (this.overlayManifest?.events?.gaiden && /^EVENT\d*\.DAT$/i.test(fileName)) {
      const ov = this.overlayManifest.events.gaiden[index];
      if (ov) return this.markOverlay(ov);
    }
    // 兼容 EVENT0.DAT..EVENT6.DAT
    const m = /^EVENT(\d)\.DAT$/i.exec(fileName);
    if (m) {
      return this.manifest?.events[`event${m[1]}`]?.[index] ?? null;
    }
    return null;
  }

  kaoPartSheet(name: string): ArtSheetEntry | null {
    return this.manifest?.kaoParts?.[name] ?? null;
  }

  portraitUrl(faceId: number): string | null {
    return this.resolveEntry(this.portraitEntry(faceId) as any);
  }

  /** 外传角色预览头像路径（新游戏角色选择卡片在激活外传 overlay 前调用） */
  gaidenPortraitUrl(faceId: number): string {
    const idStr = String(faceId & 0xff).padStart(3, "0");
    return `${this.baseUrl}/gaiden/portraits/portrait_${idStr}.png`;
  }

  discoveryUrl(id: number): string | null {
    return this.resolveEntry(this.discoveryEntry(id) as any);
  }

  itemUrl(iconId: number): string | null {
    return this.resolveEntry(this.itemEntry(iconId) as any);
  }

  buildingUrl(id: number): string | null {
    const idx = id & 0xff;
    const k = String(idx);
    const hasEntry = Boolean(this.overlayManifest?.buildings?.[k] || this.manifest?.buildings[k]);
    if (!hasEntry) return null;
    return idx >= 0 && idx <= 15
      ? `${this.baseUrl}/interiors/building_${String(idx).padStart(2, "0")}.png`
      : this.resolve(this.overlayManifest?.buildings?.[k], true) ?? this.resolve(this.manifest?.buildings[k]);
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
    const ov = this.overlayManifest?.events?.gaiden?.[picId];
    if (ov) return this.resolve(ov, true);
    const key = `event${heroNo}`;
    return this.resolve(this.manifest?.events[key]?.[picId]);
  }

  backgroundUrl(name: string): string | null {
    const ov = this.overlayManifest?.backgrounds?.[name];
    if (ov) return this.resolve(ov, true);
    const key = name === "duel_bg" ? "duel_sea" : name;
    return this.resolve(this.manifest?.backgrounds[key]);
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

  sheetUrl(name: string): string | null {
    return this.resolveEntry(this.sheet(name) as any);
  }

  sheetNormalUrl(name: string): string | null {
    if (!this.sheet(name)) return null;
    if (name === "chars" && this.overlayManifest?.sheets?.chars && this.overlayBaseUrl) {
      return `${this.overlayBaseUrl}/sheets/chars_nrm.png`;
    }
    if (name === "chars" || name === "seachip" || name === "sea_ships") {
      return `${this.baseUrl}/sheets/${name}_nrm.png`;
    }
    return null;
  }

  sheetMatUrl(name: string): string | null {
    if (!this.sheet(name)) return null;
    if (name === "seachip") {
      return `${this.baseUrl}/sheets/${name}_mat.png`;
    }
    return null;
  }

  buildingAtlasUrl(style: number): string {
    return `${this.baseUrl}/buildings/bld_style_${style}.png`;
  }

  buildingAtlasNormalUrl(style: number): string {
    return `${this.baseUrl}/buildings/bld_style_${style}_nrm.png`;
  }

  buildingAtlasMatUrl(style: number): string {
    return `${this.baseUrl}/buildings/bld_style_${style}_mat.png`;
  }

  groundAtlasUrl(): string {
    return `${this.baseUrl}/buildings/ground_atlas.png`;
  }

  groundNormalUrl(): string {
    return `${this.baseUrl}/buildings/ground_atlas_nrm.png`;
  }

  doorArrowsUrl(): string {
    return `${this.baseUrl}/buildings/door_arrows.png`;
  }

  doorArrowsNormalUrl(): string {
    return `${this.baseUrl}/buildings/door_arrows_nrm.png`;
  }

  portPropsUrl(): string {
    return `${this.baseUrl}/buildings/port_props.png`;
  }

  portPropsNormalUrl(): string {
    return `${this.baseUrl}/buildings/port_props_nrm.png`;
  }

  battleTerrainPropsUrl(): string {
    return `${this.baseUrl}/sheets/battle_terrain_props.png`;
  }

  endingUrl(index: number): string | null {
    return this.resolve(this.manifest?.ending?.[index]);
  }
}
