// Commands 各方法组共用的类型
import type { PortScene } from "../port.ts";
import type { SeaScene } from "../sea.ts";
import type { SaveSlot } from "../../save/format.ts";

export type SceneAction = string | {
  type: string;
  tab?: number;
  slot?: SaveSlot;
  slotKey?: number | "auto";
  itemId?: number;
};

export type CommandsSceneHost = PortScene & Partial<SeaScene> & { tile?: (t: number) => Uint8Array };

export interface CommandsTables {
  cannonWeight: number[];
  cannons: string[];
  skills: string[];
}
