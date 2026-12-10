// 外传演出子系统：只记录舞台角色，不写入港口人物表、世界时间或存档。
export interface GaidenStageCue {
  rawOp: number;
  stageArgs: readonly number[];
  movement?: GaidenMovementProgram;
}

export interface GaidenStageActor {
  slot: number;
  portrait: number;
  x: number;
  y: number;
  direction: number;
  phase: number;
}

const DIRECTIONS = ["up", "right", "down", "left"] as const;
const DELTAS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
type Direction = typeof DIRECTIONS[number];
type SourceCount = number | string; // preserve non-canonical spellings when present
export type GaidenMovementCommand =
  | readonly ["walk" | "face", Direction, count?: SourceCount]
  | readonly ["wait", count?: SourceCount]
  | readonly ["source", control: string];
export type GaidenMovementProgram = readonly GaidenMovementCommand[];

/** Rebuild the Win95 source language, including unsupported control tokens. */
export function encodeGaidenMovement(program: GaidenMovementProgram): string {
  return program.map(command => {
    if (command[0] === "source") return command[1];
    if (command[0] === "wait") return "W" + (command[1] ?? "");
    const ch = "URDL"[DIRECTIONS.indexOf(command[1])];
    return (command[0] === "walk" ? ch : ch.toLowerCase()) + (command[2] ?? "");
  }).join("");
}

export function compileGaidenMovement(program: GaidenMovementProgram): Array<{ direction?: number; steps: number; move: boolean }> {
  const out: Array<{ direction?: number; steps: number; move: boolean }> = [];
  for (const command of program) {
    if (command[0] === "source") continue; // semantics not implemented; retain exact source controls
    if (command[0] === "wait") {
      out.push({ steps: Math.min(40, Number(command[1] ?? 1)), move: false });
      continue;
    }
    const move = command[0] === "walk";
    out.push({ direction: DIRECTIONS.indexOf(command[1]), steps: move ? Math.min(40, Number(command[2] ?? 1)) : 0, move });
  }
  return out;
}

type PaintStage = (actors: readonly GaidenStageActor[]) => void;
type WaitStage = (ms: number) => Promise<void>;

/** DA positions actor slots; DB assigns a path; D6 7/8 delimit the simultaneous run. */
export class GaidenStage {
  private readonly cast = new Map<number, GaidenStageActor>();
  private readonly paths = new Map<number, GaidenMovementProgram>();
  private epoch = 0;

  reset(): void {
    this.epoch++;
    this.paths.clear();
    this.cast.clear();
  }

  private snapshot(): GaidenStageActor[] {
    return Array.from(this.cast.values(), actor => ({ ...actor })).sort((a, b) => a.y - b.y);
  }

  async run(cue: GaidenStageCue, paint: PaintStage, wait: WaitStage): Promise<void> {
    const [command, a, b, c, d] = cue.stageArgs;
    if (cue.rawOp === 0xda) {
      if (command > 10 || [a, b, c, d].some(v => v === undefined)) return;
      if (b === 255 && c === 255) {
        if (this.cast.delete(command)) paint(this.snapshot());
        return;
      }
      // FD/FE coordinates are special source-engine positions, not literal tiles.
      // Retain an existing origin but never fabricate one for a newly staged actor.
      if (b >= 253 || c >= 253) return;
      this.cast.set(command, { slot: command, portrait: a, x: b, y: c, direction: d & 3, phase: 0 });
      paint(this.snapshot());
      return;
    }
    if (cue.rawOp === 0xdb) {
      if (cue.movement) this.paths.set(command, cue.movement);
      return;
    }
    if (cue.rawOp !== 0xd6) return;
    if (command === 7) {
      this.paths.clear();
      return;
    }
    if (command !== 8 || !this.paths.size) return;

    const tracks = [...this.paths].flatMap(([slot, program]) => {
      const actor = this.cast.get(slot);
      if (!actor) return [];
      const poses: GaidenStageActor[] = [];
      let pos = { ...actor };
      for (const { direction, steps, move } of compileGaidenMovement(program)) {
        if (direction !== undefined) pos = { ...pos, direction };
        if (steps === 0 && direction !== undefined) {
          if (poses.length) poses[poses.length - 1] = { ...pos, phase: 0 };
          else Object.assign(actor, pos);
        }
        for (let i = 0; i < steps && poses.length < 96; i++) {
          const [dx, dy] = move ? DELTAS[pos.direction] : [0, 0];
          pos = { ...pos, x: pos.x + dx, y: pos.y + dy, phase: move ? pos.phase ^ 1 : 0 };
          poses.push(pos);
        }
      }
      return [{ actor, poses }];
    });
    this.paths.clear();
    if (!tracks.length) return;
    const epoch = this.epoch;
    const ticks = Math.max(...tracks.map(t => t.poses.length));
    paint(this.snapshot());
    for (let i = 0; i < ticks; i++) {
      await wait(95);
      if (epoch !== this.epoch) return;
      for (const { actor, poses } of tracks) {
        if (poses[i]) Object.assign(actor, poses[i]);
        else actor.phase = 0;
      }
      paint(this.snapshot());
    }
    for (const { actor } of tracks) actor.phase = 0;
    paint(this.snapshot());
  }
}
