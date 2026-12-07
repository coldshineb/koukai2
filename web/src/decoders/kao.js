// kao.js — 人物头像 (现代 ArtRegistry PNG 与随机部件图集渲染)
export class Kao {
  constructor(source) {
    this.art = source && typeof source.portraitEntry === "function" ? source : null;
    if (this.art) {
      const parts = ["a", "b", "c", "d", "e"]
        .map(k => this.art.kaoPartSheet(k))
        .filter(Boolean)
        .map(e => `${this.art.baseUrl}/${e.path}`);
      void this.art.preloadUrls(parts);
    }
  }
  drawNamed(scr, n, col, y) {
    if (!this.art) return -1;
    return this.art.drawEntry(scr, this.art.portraitEntry(n), col * 8, y) ? 0 : -1;
  }
  drawItem(scr, n, col, y) {
    if (!this.art) return -1;
    return this.art.drawEntry(scr, this.art.discoveryEntry(n), col * 8, y) ? 0 : -1;
  }
  drawItemIcon(scr, iconId, col, y) {
    if (!this.art) return -1;
    return this.art.drawEntry(scr, this.art.itemEntry(iconId), col * 8, y) ? 0 : -1;
  }
  drawComposed(scr, type, parts, col, y) {
    if (!this.art) return -1;
    const s = Math.max(0, Math.min(6, type & 0xffff));
    const dx = col * 8;
    const layers = [
      ["a", parts & 7, 0, false],
      ["b", (parts >> 3) & 7, 33, false],
      ["c", (parts >> 8) & 7, 21, true],
      ["d", (parts >> 6) & 3, 29, true],
      ["e", (parts >> 11) & 7, 45, true],
    ];
    for (const [key, idx, yOff, transparent] of layers) {
      const meta = this.art.kaoPartSheet(key);
      if (!meta) continue;
      const url = `${this.art.baseUrl}/${meta.path}`;
      const drawLayer = img => {
        const scaleX = (img.naturalWidth || meta.w) / meta.w;
        const scaleY = (img.naturalHeight || meta.h) / meta.h;
        const sx = idx * meta.tileW * scaleX;
        const sy = s * meta.tileH * scaleY;
        scr.drawImage(img, sx, sy, meta.tileW * scaleX, meta.tileH * scaleY, dx, y + yOff, meta.tileW, meta.tileH, {
          transparent,
          smooth: scaleX > 1 || scaleY > 1,
        });
      };
      const img = this.art.getImage(url);
      if (img) drawLayer(img);
      else void this.art.loadImage(url).then(im => { if (im) drawLayer(im); });
    }
    return 0;
  }
  drawRandomType(scr, rng, parts, col, y) { return this.drawComposed(scr, rng.random(7), parts, col, y); }
  drawPerson(scr, rec, col, y) {
    const parts = rec[0x1a] | (rec[0x1b] << 8);
    if (rec[0x1b] & 0xc0) return this.drawComposed(scr, rec[0x31] & 15, parts, col, y);
    return this.drawNamed(scr, parts, col, y);
  }
  static randomParts(rng) { return rng.random(0x3fff) | 0xc000; }
}
