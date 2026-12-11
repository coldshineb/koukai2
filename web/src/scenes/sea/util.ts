// SeaScene 各方法组共用的小工具（原文件里的模块级工具函数）


export const seaS16 = (v: number): number => (v << 16) >> 16;

export const seaS8 = (v: number): number => (v << 24) >> 24;

export const seaUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

   // seg0:4d7c
export const seaUmax = (a: number, b: number): number => ((a & 0xffff) < (b & 0xffff) ? b & 0xffff : a & 0xffff);

   // seg0:4d87
export const seaSgn = (v: number): number => (v < 0 ? -1 : v > 0 ? 1 : 0);

                                          // seg0:4dde
export const seaWarned = new Set<string>();

export const seaTodo = (n: string): void => {
  if (!seaWarned.has(n)) {
    seaWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

export const seaNowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** 把方法组挂到类的 prototype（与 class 语法定义的方法一样不可枚举，getter / setter 描述符原样保留） */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
