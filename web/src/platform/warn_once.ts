// platform/warn_once.ts — 同一条警告只在控制台打印一次（用于不该发生、但发生了也能继续运行的情况）
const warned = new Set<string>();

export function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}
