// 外传演出子系统：只记录舞台角色，不写入港口人物表、世界时间或存档。
export interface GaidenStageCue {
  rawOp: number;
  stageArgs: readonly number[];
  movement?: string;
}

export interface GaidenStageActor {
  slot: number;
  portrait: number;
  x: number;
  y: number;
  direction: number;
  phase: number;
}

const DIRECTIONS = "URDL";
const DELTAS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;
export function compileGaidenMovement(program: string): Array<{ direction?: number; steps: number; move: boolean }> {
  const out: Array<{ direction?: number; steps: number; move: boolean }> = [];
  for (const m of program.matchAll(/([A-Za-z])(\d*)/g)) {
    const command = m[1], direction = DIRECTIONS.indexOf(command.toUpperCase());
    const steps = Math.min(40, m[2] ? Number(m[2]) : 1);
    if (direction >= 0) out.push({ direction, steps: command.toUpperCase() === command ? steps : 0, move: command.toUpperCase() === command });
    else if (command === "W") out.push({ steps, move: false });
    // Remaining letters are effect/visibility/synchronization controls. Their
    // numeric operands belong to them, not to the next movement token.
  }
  return out;
}

type PaintStage = (actors: readonly GaidenStageActor[]) => void;
type WaitStage = (ms: number) => Promise<void>;

/** DA positions actor slots; DB assigns a path; D6 7/8 delimit the simultaneous run. */
export class GaidenStage {
  private readonly cast = new Map<number, GaidenStageActor>();
  private readonly paths = new Map<number, string>();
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
      if (typeof cue.movement === "string") this.paths.set(command, cue.movement);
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
