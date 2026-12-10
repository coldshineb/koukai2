// DS:a9d8, 13 航海按钮。宽/高是距左上角的偏移；最右与最下像素也属于按钮。
// 排序对应 steer(0..7)、目的地、情报、经营、命令、航海术。快捷键是原版 ASCII 字节值。
export const SEA_BUTTONS = [
  { x: 532, y: 256, width: 40, height: 48, key: 56 }, // 北 "8"
  { x: 572, y: 268, width: 40, height: 40, key: 57 }, // 东北 "9"
  { x: 572, y: 308, width: 44, height: 40, key: 54 }, // 东 "6"
  { x: 572, y: 348, width: 40, height: 40, key: 51 }, // 东南 "3"
  { x: 532, y: 348, width: 40, height: 48, key: 50 }, // 南 "2"
  { x: 492, y: 348, width: 40, height: 40, key: 49 }, // 西南 "1"
  { x: 488, y: 308, width: 44, height: 40, key: 52 }, // 西 "4"
  { x: 492, y: 268, width: 40, height: 40, key: 55 }, // 西北 "7"
  { x: 532, y: 308, width: 40, height: 40, key: 53 }, // 目的地 "5"
  { x: 618, y: 72, width: 24, height: 80, key: 47 }, // 情报 "/"
  { x: 618, y: 152, width: 24, height: 80, key: 42 }, // 经营 "*"
  { x: 618, y: 232, width: 24, height: 80, key: 43 }, // 命令 "+"
  { x: 618, y: 312, width: 24, height: 80, key: 61 }, // 航海术 "="
] as const;
