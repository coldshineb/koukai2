// core/text_out.ts — 原版文字输出（message / printf / puts 的字节流）的现代出口。
// 字节交给当前对话框（sink，由 beginTalk 设置）；没有对话框时交给旁听出口（tap，海战讯息栏）；都没有就丢弃。
// 不再有光标 / 左右边界 / 帧缓冲绘字（旧的 DOS 文字主控台见 legacy 分支 ui/dos/console.ts）。
export class TextOut {
  /** 宽屏对话框：收到全部原始字节（含控制码 / ESC 序列，由接收方过滤） */
  sink: ((ch: number) => void) | null = null;
  /** 没有对话框时的旁听出口（海战讯息栏自己判断要不要收） */
  tap: ((ch: number) => void) | null = null;

  putc(c: number): void {
    c &= 0xff;
    if (this.sink) this.sink(c);
    else this.tap?.(c);
  }

  /** 原样输出一段原版字节串（到 0 为止） */
  puts(bytes: ArrayLike<number>): void {
    for (let i = 0; i < bytes.length && bytes[i]; i++) this.putc(bytes[i]);
  }
}
