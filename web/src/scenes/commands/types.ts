// Commands 各方法组共用的类型
import type { PortScene } from "../port.ts";
import type { SeaScene } from "../sea.ts";

export type CommandsSceneHost = PortScene & Partial<SeaScene> & { tile?: (t: number) => Uint8Array };

export interface CommandsTables {
  cannonWeight: number[];
  cannons: string[];
  skills: string[];
}
