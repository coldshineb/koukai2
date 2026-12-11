// NavalBattle 各方法组共用的小工具（原文件里的模块级工具函数）


export const btS16 = (v: number): number => (v << 16) >> 16;

export const btUmin = (a: number, b: number): number => ((a & 0xffff) > (b & 0xffff) ? b & 0xffff : a & 0xffff);

   // seg0:4d7c
export const btUmax = (a: number, b: number): number => ((a & 0xffff) < (b & 0xffff) ? b & 0xffff : a & 0xffff);

   // seg0:4d87
export const btUdiv32 = (a: number, b: number): number => Math.floor((a >>> 0) / (b >>> 0)) >>> 0;

   // seg0:38ba (32 比特无号除法)
export const btSdiv32 = (a: number, b: number): number => Math.trunc((a | 0) / (b | 0)) | 0;

        // seg0:3722 (32 比特有号除法)
export const btMul32 = (a: number, b: number): number => Math.imul(a | 0, b | 0) >>> 0;

/** 把方法组挂到类的 prototype（与 class 语法定义的方法一样不可枚举，getter / setter 描述符原样保留） */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
