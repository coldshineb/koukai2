// Readable asset text uses the same {XX}/{#XXXX} byte escapes as the save codec.
export interface AssetTextContext {
  codec?: { encode(text: string): Uint8Array };
  font?: { encode(text: string): Uint8Array };
}

/** Encode only at the byte-oriented game API; an asset string excludes its terminal NUL. */
export function assetCstr(ctx: AssetTextContext, text: string): Uint8Array {
  const encoder = ctx.codec?.encode ? ctx.codec : ctx.font;
  if (!encoder) throw new Error("Missing game charmap for text asset");
  return encoder.encode(text + "\0");
}
