// FleetAI 各方法组共用的小工具（原文件里的模块级工具函数）

export const faWarned = new Set<string>();

export const faTodo = (n: string): void => {
  if (!faWarned.has(n)) {
    faWarned.add(n);
    console.warn("尚未移植: " + n);
  }
};

// 舰队周围的 12 个相对位置
export const faSpot12 = [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1];
