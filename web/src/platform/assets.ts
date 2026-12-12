// platform/assets.ts — 加载提取后的资源 (索引 PNG / JSON)
export interface AssetLoadOptions {
  cache?: boolean;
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadJSON<T = any>(url: string, opts?: AssetLoadOptions): Promise<T> {
  const useCache = opts?.cache !== false;
  if (useCache && cache.has(url)) return cache.get(url) as Promise<T>;
  const p = fetch(url).then(r => {
    if (!r.ok) throw new Error(url + " " + r.status);
    return r.json() as Promise<T>;
  });
  if (useCache) {
    cache.set(url, p);
    // 并发请求仍共享同一次加载。失败后允许重试，旧请求不能删掉后来刷新的缓存。
    void p.catch(() => { if (cache.get(url) === p) cache.delete(url); });
  }
  return p;
}
