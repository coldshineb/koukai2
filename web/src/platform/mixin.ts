// platform/mixin.ts — 把按主题拆在多个文件里的方法组挂到同一个类上
// 用法：类文件末尾先写 `export interface X extends AMethods, BMethods {}` 声明类型，再 `mixinMethods(X, aMethods, bMethods)` 挂上实现。

/** 方法组可以是对象字面量，也可以是某个类的 prototype（跳过 constructor）。挂上去的方法和 class 里写的一样不可枚举，getter / setter 原样保留。 */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      if (k === "constructor") continue;
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
