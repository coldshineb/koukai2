// graph.ts — 现代纯 PNG 图像渲染器 (由 ArtRegistry 读取 web/assets/art/ 标准 PNG，取代原版 GRAPH.DAT / GRAPH2.DAT / EVENT*.DAT)
import type { ArtRegistry } from "../../core/art_registry.ts";
import type { Screen } from "../../core/screen.ts";

export interface GraphSliceHandle {
  draw(_fb: unknown, idx: number, x: number, y: number): number;
  draw8(_fb: unknown, idx: number, x: number, y: number): number;
}

export class Graph {
  scr: Screen;
  art: ArtRegistry | null;
  curFile = "GRAPH.DAT";
  files: Record<string, unknown> = {};

  constructor(scr: Screen, art: ArtRegistry | null = null) {
    this.scr = scr;
    this.art = art;
  }

  async load(_base: string, names: string[] = ["GRAPH.DAT", "GRAPH2.DAT"]): Promise<this> {
    this.curFile = names[0] || "GRAPH.DAT";
    if (this.art) {
      const preload: string[] = [];
      for (const idx of [2, 3, 4, 5, 0x17, 0x19, 0x1a, 0x1b, 0x3c, 0x3e]) {
        const e = this.art.graphEntry("GRAPH.DAT", idx);
        if (e) preload.push(`${this.art.baseUrl}/${e.path}`);
      }
      const g2 = this.art.graphEntry("GRAPH2.DAT", 1);
      if (g2) preload.push(`${this.art.baseUrl}/${g2.path}`);
      await this.art.preloadUrls(preload);
    }
    return this;
  }

  useFile(name: string): void {
    this.curFile = name;
  }

  async ensure(_base: string, name: string, _path = name): Promise<GraphSliceHandle> {
    this.curFile = name;
    if (this.art) {
      const m = /^EVENT(\d)\.DAT$/i.exec(name);
      if (m) {
        const list = this.art.manifest?.events?.[`event${m[1]}`] ?? [];
        const art = this.art;
        await art.preloadUrls(list.map(e => `${art.baseUrl}/${e.path}`));
      }
    }
    return {
      draw: (_fb, idx, x, y) => this.drawFrom(name, idx, x, y),
      draw8: (_fb, idx, x, y) => this.drawFrom(name, idx, x, y),
    };
  }

  drawFrom(fileName: string, n: number, x: number, y: number): number {
    if (!this.art) return -1;
    const entry = this.art.graphEntry(fileName, n);
    if (!entry) return -1;
    this.art.drawEntry(this.scr, entry, x, y);
    return 0;
  }

  draw(n: number, x: number, y: number): number {
    return this.drawFrom(this.curFile, n, x, y);
  }

  draw8(n: number, x: number, y: number): number {
    return this.drawFrom(this.curFile, n, x, y);
  }
}
