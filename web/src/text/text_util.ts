// text/text_util.ts — 显示用文字的清理与字体常数
export const UI_FONT = '"Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';

/** 去掉控制字符（保留换行）与首尾空白 */
export function cleanText(text: string | null | undefined): string {
  return String(text ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim();
}

/** 名字、标题等单行文字：去掉全部控制字符（含换行）与首尾空白 */
export function singleLine(text: string | null | undefined): string {
  return String(text ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
}
