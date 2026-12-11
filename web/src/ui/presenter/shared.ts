// ui/presenter/shared.ts — 界面实现共用的常量与类型
import type { BattleViewportRect } from "../../platform/sys.ts";
import { type WideRenderFn } from "../../renderer/screen.ts";

export const UW2_START_PORTS = [0, 1, 20, 17, 8, 33];
export const GAIDEN_START_PORTS = [8, 4];

export interface BuildingTalkContext {
  kind: number;
  name: string;
  artUrl: string | null;
}

export interface ActiveWideTalk {
  /** 对话框里已输出的文字 */
  talk: { raw: string };
  portraitId: number | null;
  portraitComposed: { type: number; parts: number } | null;
  portraitUrl: string | null;
  portraitKind: string | undefined;
  speaker: string | null;
  prefix: string;
  sync: () => void;
  marker: { wideTalk: true; onClose: () => void };
}

export type UiStageSnapshot = {
  wideRenderer?: WideRenderFn | null;
  battleHudActive?: boolean;
  duelHudActive?: boolean;
  battleViewport?: BattleViewportRect | null;
};
