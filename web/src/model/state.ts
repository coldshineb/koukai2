// Live game state and current named snapshots. No binary state layout.
import type { UserPrefs } from "../platform/prefs.ts";
import { WorldModel } from "./schema_views.ts";
import type { ExtraTradeLogRecord } from "./world_helpers.ts";
import { createSessionState, type SessionState } from "./session_state.ts";
import { createWorldRecords, type WorldRecords } from "../data/world_records.ts";
import { copyNamedFields, type NamedWorldState } from "./named_state.ts";


export class GameState {
  readonly session: SessionState = createSessionState();
  readonly records: WorldRecords = createWorldRecords();
  campaign: "uw2" | "gaiden" = "uw2";
  _model: WorldModel | null = null;
  _prefs?: UserPrefs;
  extraTradeLogs: ExtraTradeLogRecord[] = [];
  private readonly saveProjections = new Set<(model: WorldModel) => void>();

  setCampaign(campaign: string): void { this.campaign = campaign === "gaiden" ? "gaiden" : "uw2"; }
  get model(): WorldModel { return (this._model ??= new WorldModel(this)); }

  static fromCurrentState(snapshot: NamedWorldState): GameState {
    const state = new GameState();
    state.restoreCurrentState(snapshot);
    return state;
  }
  restoreCurrentState(snapshot: NamedWorldState): void {
    if (snapshot?.format !== "uw2-world-5" || !["uw2", "gaiden"].includes(snapshot.campaign) ||
        Object.keys(snapshot).sort().join(",") !== "campaign,format,globals,party,runtime,tables")
      throw new Error("不支持的世界格式：仅支持当前具名状态");
    const session = createSessionState(), records = createWorldRecords();
    copyNamedFields(session.globals, snapshot.globals, "globals");
    copyNamedFields(session.party, snapshot.party, "party");
    copyNamedFields(records, snapshot.tables, "tables");
    copyNamedFields(session.runtime, snapshot.runtime, "runtime");
    copyNamedFields(this.session, session);
    copyNamedFields(this.records, records);
    this.setCampaign(snapshot.campaign);
    this.saveProjections.clear();
    this.extraTradeLogs = [];
  }
  captureNamedState(project = true): NamedWorldState {
    if (project && this.saveProjections.size) {
      const copy = GameState.fromCurrentState(this.captureNamedState(false));
      for (const apply of this.saveProjections) apply(copy.model);
      return copy.captureNamedState(false);
    }
    return {
      format: "uw2-world-5", campaign: this.campaign,
      globals: structuredClone(this.session.globals),
      party: structuredClone(this.session.party),
      tables: structuredClone(this.records),
      runtime: structuredClone(this.session.runtime),
    };
  }
  /** Apply temporary gameplay transformations to a detached save copy only. */
  projectSaveState(project: (model: WorldModel) => void): () => void {
    this.saveProjections.add(project);
    return () => { this.saveProjections.delete(project); };
  }
  get options(): number { return this.model.globals.options; }
  set options(v: number) { this.model.globals.options = v; }
  get year(): number { return this.model.globals.year; }
  get month(): number { return this.model.globals.month; }
  get day(): number { return this.model.globals.day; }
  get time(): number { return this.model.globals.time; }
  get port(): number | null { return this.model.globals.port; }
  get weather(): number { return this.model.globals.weather; }
  get hero(): number { return this.model.globals.hero; }

  portName(n: number): string { return this.model.port(n).name; }
}
