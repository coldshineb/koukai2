/** Hexadecimal DOS character code keys (original game byte encoding ↔ Unicode). */
export interface CharmapJson {
  format: "uw2-dos-charmap-v1";
  legacyCodeToUnicode: Record<string, string>;
  /** Same raster glyph at another DOS code. Keep byte-level decode/encode canonical. */
  glyphAliases: Record<string, string>;
}

export function legacyCharacterMaps(doc: CharmapJson) {
  const c2u = new Map<number, string>();
  const u2c = new Map<string, number>();
  for (const [hex, unicode] of Object.entries(doc.legacyCodeToUnicode)) {
    const code = parseInt(hex, 16);
    c2u.set(code, unicode);
    u2c.set(unicode, code);
  }
  return { c2u, u2c };
}
