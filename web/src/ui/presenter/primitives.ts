// ui/presenter/primitives.ts — 基础交互接口：对话、菜单、数值输入、选格与通知
import type { IGameUIPrimitives, LandingCell, TalkPortraitInput, TalkPortraitSpec, WideDialogState } from "../../ports/protocol.ts";
import type { PortScene } from "../../scenes/port.ts";
import type { SeaScene } from "../../scenes/sea.ts";
import { cleanText } from "../../text/text_util.ts";
import { getBuildingArtUrl } from "../modal_base/navigation.ts";
import { runDomInfoLines, runDomStoryCard } from "../modal_base/cards.ts";
import { showWideNotice } from "../modal_base/dialog.ts";
import { getBuildingLabel } from "../../game/speaker_names.ts";
import { runDomDuelMove } from "../duel_hud.ts";
import { runWideLandingRectPicker } from "../world_overlays.ts";
import { NameInput } from "../controls.ts";
import type { GameUI } from "../presenter.ts";

export function createPrimitivesApi(ui: GameUI): IGameUIPrimitives {
  return {
      pushBuildingContext: (kind: number, scene: PortScene, name: string) => {
        const prev = ui._buildingCtx;
        const label = name || getBuildingLabel(kind, scene) || "";
        const artUrl = getBuildingArtUrl(ui.c, kind, scene);
        ui._buildingCtx = { kind, name: label, artUrl };
        return () => {
          ui._buildingCtx = prev;
        };
      },
      getBuildingArtUrl: (kind: number, scene: PortScene) => {
        return getBuildingArtUrl(ui.c, kind, scene);
      },
      beginTalk: (portraitOrThunk: TalkPortraitInput = null, prefix = "") => {
        const { textOut, scr } = ui.c;
        const portrait = typeof portraitOrThunk === "function" ? portraitOrThunk() : portraitOrThunk;
        if (ui._wideTalk) ui.primitives.endTalk();
        const spec = portrait && typeof portrait === "object" ? portrait : null;
        const portraitId = typeof portrait === "number" ? portrait : (spec?.portraitId ?? null);
        const portraitComposed = spec?.portraitComposed ?? null;
        const hasPersonPortrait = portraitId !== null || portraitComposed !== null;
        let portraitUrl = spec?.portraitUrl ?? null;
        let portraitKind = spec?.portraitKind;
        let speaker = spec?.speaker ?? null;
        if (!hasPersonPortrait && !portraitUrl && ui._buildingCtx.kind >= 0) {
          portraitUrl = ui._buildingCtx.artUrl ?? null;
          if (portraitUrl) portraitKind = "building";
          if (!speaker && ui._buildingCtx.name) speaker = ui._buildingCtx.name;
        }
        const talk = { raw: "" };
        const sync = () => {
          if (!scr) return;
          const body = cleanText(talk.raw);
          const text = prefix ? (body ? `${prefix}\n${body}` : prefix) : body;
          scr.wideDialog = { text, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, waiting: false };
          scr.dirty = true;
        };
        if (textOut) textOut.sink = text => { talk.raw += text; sync(); };
        ui._wideTalk = { talk, portraitId, portraitComposed, portraitUrl, portraitKind, speaker, prefix, sync };
        sync();
      },
      endTalk: () => {
        if (!ui._wideTalk) return false;
        ui._wideTalk = null;
        if (ui.c.textOut) ui.c.textOut.sink = null;
        if (ui.c.scr) {
          ui.c.scr.wideDialog = null;
          ui.c.scr.dirty = true;
        }
        return true;
      },
      clearTalk: () => {
        if (!ui._wideTalk) return false;
        ui._wideTalk.talk.raw = "";
        ui._wideTalk.sync();
        return true;
      },
      getActiveTalkState: () => ui._wideTalk,
      setDialog: (dialog: WideDialogState | null) => {
        if (!ui.c.scr) return;
        ui.c.scr.wideDialog = dialog;
        ui.c.scr.dirty = true;
      },
      getDialogText: () => ui.c.scr?.wideDialog?.text || "",
      promptDialog: async opts => {
        ui.primitives.setDialog({
          text: opts.buildText(),
          portraitId: opts.portraitId ?? null,
          portraitUrl: opts.portraitUrl ?? null,
          portraitKind: opts.portraitKind,
          speaker: opts.speaker ?? null,
          waiting: false,
        });
        opts.beforeWait?.();
        await ui.c.menu!.waitPrompt();
        ui.primitives.setDialog(null);
      },
      confirmDialog: async buildText => {
        ui.primitives.setDialog({ text: buildText(), portraitId: null, waiting: false });
        const yes = await ui.c.menu!.yesNo();
        ui.primitives.setDialog(null);
        return Boolean(yes);
      },
      openSpeakerBanner: spec => {
        ui.primitives.preloadPortrait(spec.portraitId);
        ui.primitives.setDialog({ text: "", portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
        return true;
      },
      saySpeakerBanner: spec => {
        ui.primitives.setDialog({ text: spec.buildText(), portraitId: spec.portraitId, speaker: spec.speaker, waiting: false });
        return true;
      },
      suspendTalkDuring: async (fn, reopen) => {
        const keep = ui.primitives.saveTalkRaw();
        ui.primitives.endTalk();
        try {
          return await fn();
        } finally {
          reopen();
          ui.primitives.restoreTalkRaw(keep);
        }
      },
      notice: async (textOrThunk: string | (() => string), opts?: TalkPortraitSpec) => {
        const text = typeof textOrThunk === "function" ? textOrThunk() : textOrThunk;
        const noticeOpts = opts
          ? {
              portraitId: opts.portraitId,
              portraitUrl: opts.portraitUrl,
              portraitKind:
                opts.portraitKind === "person" || opts.portraitKind === "building" ? opts.portraitKind : undefined,
              speaker: opts.speaker,
            }
          : null;
        await showWideNotice(ui.c, text, noticeOpts);
      },
      selectSeaWorldTarget: async (initWX: number, initWY: number, promptText = "") => {
        if (!ui.c.cellSel) return null;
        return await ui.c.cellSel.selectWideSeaWorld(initWX, initWY, promptText);
      },
      pickLandingCell: async (seaScene: SeaScene, cells: LandingCell[], promptText: string) => {
        return await runWideLandingRectPicker(ui.c, seaScene, cells, promptText);
      },
      createNameInput: () => new NameInput(opts => ui.inputName(opts)),
      preloadPortrait: (faceId: number) => {
        if (ui.c.art?.portraitUrl) {
          void ui.c.art.loadImage(ui.c.art.portraitUrl(faceId)).catch(() => {});
        }
      },
      saveTalkRaw: () => (ui._wideTalk ? ui._wideTalk.talk.raw : null),
      restoreTalkRaw: (raw: string | null) => {
        if (raw && ui._wideTalk) {
          ui._wideTalk.talk.raw += raw;
          ui._wideTalk.sync();
        }
      },
      showInfoLines: async buildSpec => {
        const spec = buildSpec();
        return await runDomInfoLines(spec.title, spec.lines, spec.buttons, spec.imageUrl ?? null);
      },
      showStoryCard: async buildSpec => {
        const spec = buildSpec();
        await runDomStoryCard(ui.c.art, spec.picId, spec.text, spec.title, spec.buttonLabel);
      },
      resolveEventArtUrl: (graphFile: string, picId: number) => {
        return ui.c.art?.graphUrl?.(graphFile, picId) ?? null;
      },
      setDialogEventArtUrl: (url: string | null) => {
        if (url && ui.c.scr?.wideDialog) {
          ui.c.scr.wideDialog.eventArtUrl = url;
          ui.c.scr.dirty = true;
        }
      },
      pickDuelMove: runDomDuelMove,
    };
}
