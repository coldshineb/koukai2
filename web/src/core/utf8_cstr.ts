// core/utf8_cstr.ts — 自定义文本直接 UTF-8 编解码与定长槽位映射
// 玩家输入（主角姓名、船名、补给港名等）不再反向塞入原版繁体字码表：
// - 定界符 0x7F（在原版 ASCII 0x20..0x7E 与双字节 0x81..0xD8 中均保留未用，可无损穿过 cprintf/stripEscBytes）
// - 若 [0x7F, ...utf8, 0x7F] 可放入原版定长槽位则直接内联；若超长则以紧凑令牌 [0x7F, '@', id..., 0x7F] 关联内存池
// - 存盘 JSON 时 TextCodec.decode 会将其展开为标准明文 UTF-8，不留内部令牌或冗余兼容层字节

const UTF8_DELIM = 0x7f;
const UTF8_TOKEN_PREFIX = 0x40; // '@'

const utf8Enc = new TextEncoder();
const utf8Dec = new TextDecoder("utf-8", { fatal: false });

const textToToken = new Map<string, string>();
const tokenToText = new Map<string, string>();
let nextTokenSeq = 1;

function sanitizeInput(text: string): string {
  return String(text ?? "").trim().replace(/[\u0000-\u001f\u007f]/g, "");
}

function internToken(text: string): string {
  const existing = textToToken.get(text);
  if (existing !== undefined) return existing;
  // 按内容去重复用令牌，上限保护避免极端滥用无限增长
  if (textToToken.size >= 4096) {
    textToToken.clear();
    tokenToText.clear();
    nextTokenSeq = 1;
  }
  const tok = "@" + (nextTokenSeq++).toString(36);
  textToToken.set(text, tok);
  tokenToText.set(tok, text);
  return tok;
}

/** 将玩家输入的任意 UTF-8 文本编码为可写入游戏状态槽位的字节串（不含结尾 0） */
export function encodeUtf8FieldBytes(text: string, maxPayloadBytes: number): Uint8Array {
  const clean = sanitizeInput(text);
  if (!clean || maxPayloadBytes <= 0) return new Uint8Array(0);

  const raw = utf8Enc.encode(clean);
  if (raw.length + 2 <= maxPayloadBytes) {
    const out = new Uint8Array(raw.length + 2);
    out[0] = UTF8_DELIM;
    out.set(raw, 1);
    out[raw.length + 1] = UTF8_DELIM;
    return out;
  }

  if (maxPayloadBytes >= 4) {
    const tok = internToken(clean);
    const tokBytes = utf8Enc.encode(tok);
    if (tokBytes.length + 2 <= maxPayloadBytes) {
      const out = new Uint8Array(tokBytes.length + 2);
      out[0] = UTF8_DELIM;
      out.set(tokBytes, 1);
      out[tokBytes.length + 1] = UTF8_DELIM;
      return out;
    }
  }

  // 极端小槽位兜底：直接内联截断后的合法 UTF-8
  const budget = Math.max(0, maxPayloadBytes - 2);
  let cut = Math.min(raw.length, budget);
  while (cut > 0 && (raw[cut - 1] & 0xc0) === 0x80) cut--;
  const out = new Uint8Array(cut + 2);
  out[0] = UTF8_DELIM;
  out.set(raw.subarray(0, cut), 1);
  out[cut + 1] = UTF8_DELIM;
  return out;
}

/** 若字节串整体为一个完整 UTF-8 自定义帧则返回 true */
export function isPureUtf8FrameBytes(bytes: Uint8Array): boolean {
  let end = bytes.indexOf(0);
  if (end < 0) end = bytes.length;
  if (end < 2 || bytes[0] !== UTF8_DELIM || bytes[end - 1] !== UTF8_DELIM) return false;
  for (let i = 1; i < end - 1; i++) {
    if (bytes[i] === UTF8_DELIM) return false;
  }
  return true;
}

/** 解码混合字节串：0x7F...0x7F 区间按 UTF-8 / 令牌展开，其余段交由 legacyDecoder 处理 */
export function decodeUtf8Frames(bytes: Uint8Array, legacyDecoder: (sub: Uint8Array) => string): string {
  if (!bytes || !bytes.length) return "";
  if (!bytes.includes(UTF8_DELIM)) return legacyDecoder(bytes);

  let out = "";
  let i = 0;
  let plainStart = 0;
  while (i < bytes.length) {
    if (bytes[i] !== UTF8_DELIM) {
      i++;
      continue;
    }
    if (i > plainStart) out += legacyDecoder(bytes.subarray(plainStart, i));
    const close = bytes.indexOf(UTF8_DELIM, i + 1);
    if (close < 0) {
      plainStart = i + 1;
      i++;
      continue;
    }
    const payload = bytes.subarray(i + 1, close);
    if (payload.length > 0 && payload[0] === UTF8_TOKEN_PREFIX) {
      const tok = utf8Dec.decode(payload);
      out += tokenToText.get(tok) ?? "";
    } else if (payload.length > 0) {
      out += utf8Dec.decode(payload);
    }
    i = close + 1;
    plainStart = i;
  }
  if (plainStart < bytes.length) out += legacyDecoder(bytes.subarray(plainStart));
  return out;
}
