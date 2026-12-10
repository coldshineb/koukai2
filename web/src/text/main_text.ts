// Renderable main-edition text. Gaiden uses separate UTF-8 records.
export type MainMessagePart = string | { foreground: number } | { background: number } | { escF: number } | { byte: number };
export type MainMessage = string | MainMessagePart[];
export interface MainMenu { width: number; items: string[] }
export interface MainColony {
  name: string;
  icon: number;
  description: string;
  nameTail?: number[]; // only present if the bytes after the first name NUL aren't the usual spaces
}

type Encoder = { encode(text: string): Uint8Array };
const byteToken = (value: number): string => "{" + value.toString(16).toUpperCase().padStart(2, "0") + "}";

export function messageDisplayText(message: MainMessage | undefined): string {
  return typeof message === "string" ? message : (message ?? []).filter(p => typeof p === "string").join("");
}

/** Keep numeric formats and DOS display instructions verbatim for cprintf. */
export function mainMessageBytes(font: Encoder, message: MainMessage | undefined): Uint8Array {
  let text = "";
  if (typeof message === "string") text = message;
  else for (const part of message ?? []) {
    if (typeof part === "string") text += part;
    else if ("foreground" in part) text += "{1B}C" + part.foreground;
    else if ("background" in part) text += "{1B}B" + part.background;
    else if ("escF" in part) text += "{1B}F" + part.escF;
    else text += byteToken(part.byte);
  }
  return font.encode(text + "{00}");
}

export function mainMenuItems(font: Encoder, menu: MainMenu): Uint8Array[] {
  return menu.items.map(s => font.encode(s + "{00}"));
}

function fixedDescription(font: Encoder, text: string, size: number): Uint8Array {
  const body = font.encode(text);
  if (body.length > size - 2) throw new Error("Oversized main-edition description");
  const bytes = new Uint8Array(size).fill(0x20);
  bytes.set(body);
  bytes[size - 2] = 0x0a;
  bytes[size - 1] = 0;
  return bytes;
}

export function mainItemDescriptionBytes(font: Encoder, text: string): Uint8Array {
  return fixedDescription(font, text, 145);
}

/** COLONY.DAT: 15-byte terminated/padded name, one icon byte, 161-byte description. */
export function mainColonyBytes(font: Encoder, entry: MainColony): Uint8Array {
  const name = font.encode(entry.name);
  if (name.length > 14 || (entry.nameTail && entry.nameTail.length !== 14 - name.length)) {
    throw new Error("Invalid main-edition colony name field");
  }
  const out = new Uint8Array(177);
  out.fill(0x20, 0, 15);
  out.set(name); out[name.length] = 0;
  if (entry.nameTail) out.set(entry.nameTail, name.length + 1);
  out[15] = entry.icon;
  out.set(fixedDescription(font, entry.description, 161), 16);
  return out;
}
