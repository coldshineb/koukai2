import { OFF } from "./schema_views.ts";

// Win95 Gaiden stores homePort before the 16-bit cargo and funds fields.
// The remake uses the DOS order, including in its Gaiden worlds.
export function mapGaidenFleetOffset(field: number): number {
  if (field === 0x22) return OFF.FLEET.HOME_PORT;
  if (field >= 0x23 && field <= 0x24) return OFF.FLEET.CARGO_AMT + field - 0x23;
  if (field >= 0x25 && field <= 0x26) return OFF.FLEET.FUNDS + field - 0x25;
  return field;
}
