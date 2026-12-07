// assets.ts — 加载提取后的资源 (索引 PNG / JSON)
export interface AssetLoadOptions {
  cache?: boolean;
}

export interface MonoBitmap {
  w: number;
  h: number;
  data: Uint8Array;
}

const cache = new Map<string, Promise<unknown>>();

export function evictAsset(urlOrPrefix: string): number {
  if (!urlOrPrefix) return 0;
  let removed = 0;
  if (cache.delete(urlOrPrefix)) removed++;
  for (const k of [...cache.keys()]) {
    if (k.startsWith(urlOrPrefix)) {
      cache.delete(k);
      removed++;
    }
  }
  return removed;
}

export async function loadBinary(url: string, opts?: AssetLoadOptions): Promise<Uint8Array> {
  const useCache = opts?.cache !== false;
  if (useCache && cache.has(url)) return cache.get(url) as Promise<Uint8Array>;
  const p = fetch(url)
    .then(r => {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.arrayBuffer();
    })
    .then(b => new Uint8Array(b));
  if (useCache) cache.set(url, p);
  return p;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadJSON<T = any>(url: string, opts?: AssetLoadOptions): Promise<T> {
  const useCache = opts?.cache !== false;
  if (useCache && cache.has(url)) return cache.get(url) as Promise<T>;
  const p = fetch(url).then(r => {
    if (!r.ok) throw new Error(url + " " + r.status);
    return r.json() as Promise<T>;
  });
  if (useCache) cache.set(url, p);
  return p;
}

async function loadImageData(url: string): Promise<ImageData> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  try {
    const g = c.getContext("2d", { willReadFrequently: true });
    if (!g) throw new Error("2D context unavailable for " + url);
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height);
  } finally {
    img.src = "";
    c.width = 0;
    c.height = 0;
  }
}

// 1bit 位图 (字体): 白=1
export async function loadBitmap(url: string, opts?: AssetLoadOptions): Promise<MonoBitmap> {
  const useCache = opts?.cache !== false;
  if (useCache && cache.has(url)) return cache.get(url) as Promise<MonoBitmap>;
  const p = loadImageData(url).then(id => {
    const d = new Uint8Array(id.width * id.height);
    for (let i = 0; i < d.length; i++) d[i] = id.data[i * 4] > 127 ? 1 : 0;
    return { w: id.width, h: id.height, data: d };
  });
  if (useCache) cache.set(url, p);
  return p;
}
