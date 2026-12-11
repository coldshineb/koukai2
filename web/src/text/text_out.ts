// text/text_out.ts — message / printf / puts 的输出口。
// 文字交给当前对话框（sink，由 beginTalk 设置）；没有对话框时交给海战讯息栏（tap）；都没有就丢弃。
export class TextOut {
  sink: ((text: string) => void) | null = null;
  tap: ((text: string) => void) | null = null;

  puts(text: string): void {
    if (!text) return;
    if (this.sink) this.sink(text);
    else this.tap?.(text);
  }
}
