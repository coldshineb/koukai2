// SeaScene 各方法组共用的小工具（原文件里的模块级工具函数）

export const seaNowMs = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());
