/** 把方法组挂到类的 prototype（与 class 语法定义的方法一样不可枚举） */
export function mixinMethods(target: { prototype: object }, ...groups: object[]): void {
  for (const g of groups) {
    for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(g))) {
      Object.defineProperty(target.prototype, k, { ...d, enumerable: false });
    }
  }
}
