/// <reference path="./worklet.d.ts" />
// sfx_worklet.ts — 效果音的 AudioWorklet (RE_NOTES 第 35 节)
import { OPL3 } from "./opl.ts";
import { FmDriver, SFX_VOICES, type SfxCommand } from "./sfx.ts";

const PIT_HZ = 1193182, IRQ_DIV = 4096, OPL_HZ = 49716;

class SfxProcessor extends AudioWorkletProcessor {
  chip: OPL3;
  drv: FmDriver;
  q: SfxCommand[] = [];
  acc = 0;
  buf = [0, 0, 0, 0];
  tick: () => void;

  constructor() {
    super();
    this.chip = new OPL3(sampleRate);
    this.drv = new FmDriver((r, v) => this.chip.write(r, v));
    this.drv.init();
    this.port.onmessage = (e: MessageEvent<SfxCommand>) => this.q.push(e.data);
    this.tick = () => {
      while (this.q.length) {
        const m = this.q.shift()!;
        const d = m.addr ? SFX_VOICES[m.addr] : null;
        this.drv.int66(m.ah, m.al, m.dl ?? 0, m.addr || 0, d || null);
      }
      this.acc += PIT_HZ;
      if (this.acc >= IRQ_DIV * OPL_HZ) {
        this.acc -= IRQ_DIV * OPL_HZ;
        this.drv.irq0();
      }
    };
  }

  override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0], L = out[0], R = out[1] || out[0], b = this.buf;
    for (let i = 0; i < L.length; i++) {
      this.chip.generateResampled(b, this.tick);
      L[i] = b[0] / 32768;
      R[i] = b[1] / 32768;
    }
    return true;
  }
}

registerProcessor("uw2-sfx", SfxProcessor);
