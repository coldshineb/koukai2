// SeaScene 各方法组共用的小工具（原文件里的模块级工具函数）


export const seaWarned = new Set<string>();

export const seaTodo = (n: string): void => {
  if (!seaWarned.has(n)) {
    seaWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

export const seaNowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
