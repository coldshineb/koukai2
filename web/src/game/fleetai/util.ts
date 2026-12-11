// FleetAI 各方法组共用的小工具（原文件里的模块级工具函数）


export const faS16 = (v: number): number => (v << 16) >> 16;

export const faS8 = (v: number): number => (v << 24) >> 24;

export const faU16 = (v: number): number => v & 0xffff;

export const faUmin = (a: number, b: number): number => (faU16(a) > faU16(b) ? faU16(b) : faU16(a));

          // seg0:4d7c
export const faUmax = (a: number, b: number): number => (faU16(a) < faU16(b) ? faU16(b) : faU16(a));

          // seg0:4d87
export const faLdiv = (a: number, b: number): number => ((b | 0) === 0 ? 0 : Math.trunc((a | 0) / (b | 0)) | 0);

   // seg0:3722 _ldiv (向零取整)
export const faLmul = (a: number, b: number): number => Math.imul(a | 0, b | 0);

                       // seg0:37bc _lmul (低 32 比特)
export const faIdiv = (a: number, b: number): number => Math.trunc(faS16(a) / faS16(b));

                          // cwd; idiv (16 比特)
export const faImod = (a: number, b: number): number => faS16(a) % b;

                                           // idiv 的余数 (正负号同被除数)
export const faSgn = (v: number): number => (v < 0 ? -1 : v > 0 ? 1 : 0);

                               // seg0:4dde
export const faWarned = new Set<string>();

export const faTodo = (n: string): void => {
  if (!faWarned.has(n)) {
    faWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

// 23d7b 的 12 个相对位置 (与 23e19 相同)
export const faSpot12 = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];

/** 把方法组挂到类的 prototype（与 class 语法定义的方法一样不可枚举，getter / setter 描述符原样保留） */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
