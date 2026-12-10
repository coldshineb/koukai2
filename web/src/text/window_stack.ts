// core/window_stack.ts — 原版窗口栈（MAIN.EXE seg0:7358 开窗 / 773c 关窗）在现代界面下的残留：只记录开了几层窗口。
// 窗口内容由现代对话框 / 弹窗显示；beginTalk 把对话框标记（wideTalk）压栈，剧情 / 场景照原版顺序 close 时结束对话。
// 帧缓冲保存 / 还原背景、边框与阴影绘制、开关窗动画已删除（旧版见 legacy 分支 ui/dos/window.ts）。
export interface WindowStackEntry {
  wideTalk?: boolean;
  onClose?: () => void;
}

export class WindowStack {
  stack: WindowStackEntry[] = [];

  /** 原版开窗（保存背景 + 画框）：只占一层，供配对的 close 关闭 */
  open(): void {
    this.stack.push({});
  }

  /** 关掉最上面一层；是对话框标记则结束该对话 */
  closeNow(): void {
    const win = this.stack.pop();
    if (win?.wideTalk) win.onClose?.();
  }

  async close(): Promise<void> {
    this.closeNow();
  }
}
