// Lossless views of NAME.TBL and the DGROUP prefix used by the original fleet AI.
import { nameItems } from "./name_items.ts";

type NameGroup = Parameters<typeof nameItems>[1];
type NamePlacement = { tableDs: number; textOffsets: number[] } | { tableDs: number; stride: number; count: number };
export interface FleetNamePool {
  countryId: number;
  given: string[];
  family: string[];
}

export interface FleetLowTables {
  speedByRelativeDirection: number[][]; // DS:06d8, 8 relative directions × 8 sail/build-level entries
  stepX: number[];                 // DS:0718, signed movement deltas
  stepY: number[];                 // DS:0720
  nameLayout: Record<NameGroup, NamePlacement>;
  rawSegments: Array<{ ds: number; hex: string }>;
}

/** The original picks the given and family halves independently. Rebuild each 13-byte field, including padding. */
export function encodeFleetNamePools(pools: FleetNamePool[], codec: { encode(s: string): Uint8Array }): Uint8Array {
  if (pools.length !== 6) throw new Error("NAME.TBL: expected six nations");
  const bytes = new Uint8Array(6 * 16 * 26);
  pools.forEach(({ countryId, given, family }, n) => {
    if (countryId !== n || given.length !== 16 || family.length !== 16) throw new Error("NAME.TBL: invalid nation pool");
    for (let i = 0; i < 16; i++) {
      const base = (n * 16 + i) * 26;
      for (const [part, offset] of [[given[i], 0], [family[i], 13]] as const) {
        const value = codec.encode(part);
        if (value.length > 13) throw new Error("NAME.TBL: field exceeds 13 bytes");
        bytes.set(value, base + offset);
      }
    }
  });
  return bytes;
}

function rawSpan(hex: string): Uint8Array {
  if (hex.length % 2 || /[^\da-f]/i.test(hex)) throw new Error("fleet DS: invalid raw span");
  return Uint8Array.from(hex.match(/../g) ?? [], h => parseInt(h, 16));
}

/** DS:06d8..0757. The original UI reads into the step and goods pointer tables; no text bytes are in this window. */
export function encodeFleetWindSpeedRegion(d: FleetLowTables): Uint8Array {
  if (d.speedByRelativeDirection.length !== 8 || d.speedByRelativeDirection.some(row => row.length !== 8) ||
      d.stepX.length !== 8 || d.stepY.length !== 8 || !("textOffsets" in d.nameLayout.goods) || d.nameLayout.goods.textOffsets.length !== 46)
    throw new Error("fleet DS: invalid table dimensions");
  const bytes = new Uint8Array(0x80);
  d.speedByRelativeDirection.forEach((row, i) => bytes.set(row, 8 * i));
  bytes.set(d.stepX, 0x40);
  bytes.set(d.stepY, 0x48);
  const view = new DataView(bytes.buffer);
  d.nameLayout.goods.textOffsets.slice(0, 24).forEach((addr, i) => view.setUint16(0x50 + 2 * i, addr, true));
  return bytes;
}

/** Rebuild the original contiguous prefix, even for the legacy out-of-range reads. */
export function encodeFleetLowTables(
  d: FleetLowTables, goodsCategories: number[], names: unknown, codec: { encode(s: string): Uint8Array },
): Uint8Array {
  if (goodsCategories.length !== 10) throw new Error("fleet DS: invalid goods categories");
  const bytes = new Uint8Array(0x0ca4);
  const occupied = new Uint8Array(bytes.length);
  const put = (ds: number, data: ArrayLike<number>) => {
    if (!Number.isInteger(ds) || ds < 0 || ds + data.length > bytes.length) throw new Error("fleet DS: address out of range");
    for (let i = 0; i < data.length; i++) {
      const pos = ds + i, v = data[i] & 0xff;
      if (occupied[pos] && bytes[pos] !== v) throw new Error("fleet DS: overlapping values");
      bytes[pos] = v;
      occupied[pos] = 1;
    }
  };
  for (const { ds, hex } of d.rawSegments) put(ds, rawSpan(hex));
  put(0x06d8, encodeFleetWindSpeedRegion(d));
  put(0x0784, goodsCategories);
  for (const [kind, place] of Object.entries(d.nameLayout) as Array<[NameGroup, NamePlacement]>) {
    const terms = nameItems({ names }, kind);
    const count = "textOffsets" in place ? place.textOffsets.length : place.count;
    if (terms.length !== count) throw new Error("fleet DS: invalid name group " + kind);
    terms.forEach((term, i) => {
      const encoded = codec.encode(term);
      if ("textOffsets" in place) {
        const ds = place.textOffsets[i];
        put(place.tableDs + 2 * i, [ds, ds >>> 8]);
        put(ds, encoded);
        put(ds + encoded.length, [0]);
      } else {
        if (encoded.length > place.stride) throw new Error("fleet DS: name exceeds fixed slot");
        const ds = place.tableDs + i * place.stride;
        put(ds, encoded);
        if (encoded.length < place.stride) put(ds + encoded.length, [0]);
      }
    });
  }
  return bytes;
}
