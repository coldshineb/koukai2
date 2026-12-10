// sfx.ts — FM 效果音 (RE_NOTES 第 35 节): FMDRV.COM 效果音声部 4/5 的翻译 (FmDriver) 与 MAIN.EXE 的 9768 / 9804 / 9888 (SfxPort)

export const SFX_VOICES: Record<number, number[]> = {
  0x0bc0: [0xaf, 0xaf, 0x0c, 0x03, 0x00, 0x00, 0x00, 0xf6, 0xf5, 0x11, 0xff, 0x08, 0x64, 0x19, 0x01, 0x16, 0x05, 0x32, 0x00, 0x00, 0x01, 0x01],
  0x0bd6: [0xac, 0xa9, 0x0c, 0x03, 0x00, 0x00, 0x00, 0xf6, 0xf5, 0x11, 0xff, 0x0c, 0x40, 0x1f, 0x02, 0x16, 0x05, 0x32, 0x00, 0x00, 0x01, 0x01],
  0x0bec: [0x20, 0x00, 0x0e, 0x00, 0x00, 0x07, 0x00, 0xf0, 0xf0, 0x08, 0x05, 0xe8, 0x40, 0x1f, 0x02, 0xce, 0x0a, 0xf1, 0x00, 0x00, 0x01, 0x01],
  0x0c02: [0x23, 0x21, 0x0d, 0x03, 0x01, 0x85, 0x45, 0x5f, 0x53, 0x0f, 0x0f, 0x00, 0x50, 0x46, 0x01, 0x64, 0x0b, 0x8d, 0x00, 0x00, 0x00, 0x01],
  0x0c18: [0x01, 0x11, 0x0f, 0x00, 0x02, 0x00, 0x00, 0xfa, 0xf1, 0xf0, 0xff, 0x18, 0x58, 0x1b, 0x01, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x01],
  0x0c2e: [0x00, 0x00, 0x00, 0x00, 0x00, 0x0f, 0x08, 0xff, 0x90, 0xa0, 0x03, 0x0b, 0x10, 0x27, 0x04, 0x64, 0x0f, 0x81, 0x00, 0x00, 0x02, 0x01],
  0x0c44: [0x00, 0x00, 0x00, 0x00, 0x00, 0x08, 0x00, 0xf0, 0xf0, 0x00, 0x04, 0xf5, 0x10, 0x27, 0x02, 0x9c, 0x0f, 0x81, 0x00, 0x00, 0x02, 0x01],
  0x0c5a: [0x0a, 0x00, 0x0e, 0x02, 0x02, 0x07, 0x00, 0x70, 0x20, 0x00, 0x00, 0x00, 0x46, 0x00, 0x02, 0x32, 0x0f, 0x00, 0x00, 0x00, 0x00, 0x01],
  0x0c70: [0x0f, 0x01, 0x0c, 0x02, 0x01, 0x00, 0x00, 0xf0, 0xf6, 0x00, 0xf0, 0x00, 0x64, 0x19, 0x02, 0x1e, 0x05, 0x32, 0x00, 0x00, 0x08, 0x00],
};

const FM_T0600 = [0x004c, 0x0072, 0x00be, 0x010a, 0x017d, 0x02fe, 0x079c, 0x0fad, 0x2145, 0x2adc, 0x3fc8, 0x4b2f, 0x5744, 0x7fff, 0x9f58, 0xea08];
const FM_T0620 = [0x0157, 0x016b, 0x0181, 0x0198, 0x01b0, 0x01ca, 0x01e5, 0x0202, 0x0220, 0x0241, 0x0263, 0x0287,
  0x5150, 0xba52, 0x0388, 0x04b9, 0xec00, 0xfde2, 0x595a, 0xc358, 0x5150, 0xba52, 0x0388, 0x17b9];
const FM_V0 = 0x048c, FM_VL = 0x2e, FM_RHY = 0x05a0;
const fmS8 = (v: number): number => (v << 24) >> 24;
const fmS16 = (v: number): number => (v << 16) >> 16;

export interface SfxCommand {
  ah: number;
  al: number;
  dl?: number;
  addr?: number;
}

export interface SfxPortOptions {
  gain?: number;
  log?: ((m: SfxCommand) => void) | null;
}

export interface SfxPlayOptions {
  loop?: boolean;
  gain?: number;
  channel?: "fm" | "oneshot";
}

export const UW2_SFX_TABLE: Record<number, { file: string; loop?: boolean }> = {
  0x0bc0: { file: "sfx/uw2_0bc0.wav" },
  0x0bd6: { file: "sfx/uw2_0bd6.wav" },
  0x0bec: { file: "sfx/uw2_0bec.wav" },
  0x0c02: { file: "sfx/uw2_0c02.wav", loop: true },
  0x0c18: { file: "sfx/uw2_0c18.wav" },
  0x0c2e: { file: "sfx/uw2_0c2e.wav" },
  0x0c44: { file: "sfx/uw2_0c44.wav" },
  0x0c5a: { file: "sfx/uw2_0c5a.wav", loop: true },
  0x0c70: { file: "sfx/uw2_0c70.wav" },
};

export const GAIDEN_WAV_SFX_IDS = new Set([15, 16, 20, 21, 22, 23, 25, 26, 27, 35, 36, 37, 40, 41, 42]);

export interface SfxStateOptionsRef {
  model: { globals: { options: number } };
}

export class FmDriver {
  out: (reg: number, val: number) => void;
  m = new Uint8Array(0x700);
  vd = new Map<number, number[]>();

  constructor(write: (reg: number, val: number) => void) {
    this.out = write;
    for (let i = 0; i < 6; i++) {
      this.m[FM_V0 + FM_VL * i + 0x26] = i;
      this.m[FM_V0 + FM_VL * i + 0x27] = [0, 1, 2, 8, 9, 10][i];
    }
    this.m[FM_RHY + 0x26] = 6;
    this.m[0x05d0] = 0x7d; this.m[0x05d1] = 0x03;
    this.m[0x0121] = 1;
  }

  b(a: number): number { return this.m[a]; }
  sb(a: number, v: number): void { this.m[a] = v & 0xff; }
  w(a: number): number { return this.m[a] | (this.m[a + 1] << 8); }
  sw(a: number, v: number): void { this.m[a] = v & 0xff; this.m[a + 1] = (v >> 8) & 0xff; }
  opl(ah: number, al: number): void { this.out(ah & 0xff, al & 0xff); }

  init(): void {
    this.opl(0x04, 0x60); this.opl(0x04, 0x80); this.opl(0x02, 0xff); this.opl(0x04, 0x21); this.opl(0x04, 0x60); this.opl(0x04, 0x80);
    this.sb(0x0128, 0xff);
    this.opl(0x01, 0x20); this.opl(0x08, 0x40); this.opl(0xbd, 0x00);
    for (let i = 0; i < 6; i++) { const di = FM_V0 + FM_VL * i; this.f08a3(di); this.f06ae(di); }
    this.f08a3(FM_RHY); this.f06f0();
  }

  f06f0(): void {
    this.opl(0xbd, (this.b(0x05e4) & 0xe0) | 0x20); this.sb(0x05a6, 0x20);
    let ah = 0xa6; for (let k = 0; k < 3; k++) { this.opl(ah, 0); ah += 0x10; this.opl(ah, 0); ah = (ah + 0xf1) & 0xff; }
    ah = 0x90; for (let k = 0; k < 3; k++) { this.opl(ah, 0x0f); ah += 3; this.opl(ah, 0x0f); ah -= 2; }
    ah = 0x50; for (let k = 0; k < 3; k++) { this.opl(ah, 0x3f); ah += 3; this.opl(ah, 0x3f); ah -= 2; }
  }

  f08a3(di: number): void {
    this.m.fill(0, di, di + 0x26); this.vd.delete(di);
    this.sb(di + 4, 1); this.sb(di + 6, 0xff); this.sb(di + 7, 0x30); this.sb(di + 8, 0x2d); this.sb(di + 9, 1); this.sw(di + 0x22, 1);
  }

  f06ae(di: number): void {
    this.sw(di + 0x2a, 0);
    let ah = (this.b(di + 0x26) + 0xa0) & 0xff; this.opl(ah, 0); ah = (ah + 0x10) & 0xff; this.opl(ah, 0);
    ah = (this.b(di + 0x27) + 0x80) & 0xff; this.opl(ah, 0x0f); ah = (ah + 3) & 0xff; this.opl(ah, 0x0f);
    ah = (ah + 0xbd) & 0xff; this.opl(ah, 0x3f); this.sb(di + 0x28, 0x3f); ah = (ah + 3) & 0xff; this.opl(ah, 0x3f); this.sb(di + 0x29, 0x3f);
    this.m[di + 4] &= 0x1f; this.m[di + 0x1b] &= 0xbf;
  }

  f0670(di: number): void {
    if (this.b(di + 0x2c) & 0x80) return;
    const al = this.b(di + 0x2b) | 0x20; this.sb(di + 0x2b, al); this.opl(this.b(di + 0x26) + 0xb0, al);
    this.m[di + 4] |= 0xc0; this.m[di + 0x1b] |= 3;
  }

  f0692(di: number): void {
    const al = this.b(di + 0x2b) & 0xdf; this.sb(di + 0x2b, al); this.opl(this.b(di + 0x26) + 0xb0, al);
    this.m[di + 4] &= 0x5f; this.m[di + 0x1b] &= 0xbf;
  }

  f073e(di: number, d: number[]): void {
    const bh = this.b(di + 0x27), bl = this.b(di + 0x26);
    let ah = 0x20 + bh; this.opl(ah, d[0]); ah += 3; this.opl(ah, d[1]);
    this.opl(0xc0 + bl, d[2]);
    ah = 0xe0 + bh; this.opl(ah, d[3]); ah += 3; this.opl(ah, d[4]);
    for (let k = 5; k < 11; k += 2) { ah = (ah + (k === 5 ? 0x5d : 0x1d)) & 0xff; this.opl(ah, d[k]); ah += 3; this.opl(ah, d[k + 1]); }
  }

  f079a(d: number, ah: number, al: number): void {
    let bh = ~al & 0x3f; const q = Math.floor((bh * this.b(d + 0x14)) / 0x7f) & 0xff;
    bh -= q; if (bh < 0) bh = 0;
    let v = ~bh & 0x3f; const old = this.b(d + 0x28); v |= old & 0xc0;
    if (v !== old) { this.sb(d + 0x28, v); this.opl(ah, v); }
  }

  f07ca(di: number, ax: number): void {
    const bx = ax & 0xdfff, cur = this.w(di + 0x2a) & 0xdfff;
    if (cur === bx) return;
    const ch = this.b(di + 0x26);
    this.sb(di + 0x2a, bx & 0xff); this.opl(0xa0 + ch, bx & 0xff);
    const al = (this.b(di + 0x2b) & 0x20) | (bx >> 8); this.sb(di + 0x2b, al); this.opl(0xb0 + ch, al);
  }

  f0818(al: number): number {
    let ah = this.b(0x05d5); ah = ah >= 0x80 ? ah - 0x40 : ah >> 1;
    al += ah; return al > 0x7f ? 0x7f : al;
  }

  f096a(di: number, al: number): void {
    al += this.b(di + 0x2c) & 0x7f; if (al > 0x7f) al = 0x7f;
    if (this.b(di + 0x26) < 4) al = this.f0818(al);
    const dl = al >> 1, d = this.vd.get(di);
    if (!d || !this.voicePtr(di)) return;
    let dh = d[2] | 2, ah = (this.b(di + 0x27) + 0x40) & 0xff;
    for (let k = 0; k < 2; k++) {
      let a = d[5 + k] & 0x3f;
      const cf = dh & 1; dh >>= 1;
      if (cf) { a += dl; if (a > 0x3f) a = 0x3f; }
      this.sb(di + k + 0x12, a);
      this.f079a(di + k, ah, a);
      ah = (ah + 3) & 0xff;
    }
  }

  voicePtr(di: number): boolean { return (this.w(di + 0x16) | this.w(di + 0x18)) !== 0; }
  f09c7(di: number): void { this.sb(di + 0x14, 0); this.sb(di + 0x15, 0); this.f096a(di, this.b(di + 5)); }

  f09ff(di: number, addr: number, d: number[], seg: number): void {
    this.sw(di + 0x16, addr); this.sw(di + 0x18, seg); this.vd.set(di, d);
    this.f06ae(di);
    this.f073e(di, d);
    this.sb(di + 0x28, d[5]); this.sb(di + 0x29, d[6]); this.sb(di + 0x1a, d[0x0b]);
    this.m[di + 0x1b] &= 0x7f; this.m[di + 4] &= 0xfb;
    if (d[0x15]) { this.m[di + 4] |= 4; if (this.b(di + 4) & 8) this.m[di + 0x1b] |= 0x80; }
    this.f09c7(di);
  }

  f0bd2(di: number, al: number, ah: number): void {
    if (ah === 0) { this.sb(di + 6, 0xff); if (this.b(di + 4) & 0x80) this.f0692(di); }
    else {
      const sum = (al + fmS8(this.b(di + 0x1a)) + fmS8(this.b(di + 0x2d))) & 0xffff;
      const s = fmS16(sum), quot = Math.trunc(s / 12) & 0xff, rem = (s % 12) & 0xff;
      let bl = quot, bh = rem, n = sum & 0xff;
      if (sum >> 8) { bl = 0; if (bh) bh = (bh + 12) & 0xff; n = bh; }
      else if (bl > 7) { bl = 7; n = (bh + 0x54) & 0xff; }
      let skip = false;
      if (this.b(di + 4) & 0x20) { if (n === this.b(di + 6)) skip = true; }
      else if (this.b(di + 4) & 0x80) this.f0692(di);
      if (!skip) {
        this.sb(di + 6, n);
        const ax = (FM_T0620[bh] | (((bl << 2) & 0xff) << 8)) & 0xffff;
        this.f07ca(di, ax); this.sw(di + 0x10, ax);
        if (!(this.b(di + 4) & 0x20)) this.f0670(di);
        this.m[di + 0x1b] &= 0xbf;
      }
      if (this.b(di + 4) & 2) this.m[di + 0x1b] |= 0x40;
    }
    const a7 = this.b(di + 7), a8 = this.b(di + 8);
    this.sb(di + 9, a7); this.sb(di + 0x0a, a8);
    this.m[di + 4] &= 0xdd;
    if (a8 > a7) this.m[di + 4] |= 0x20;
  }

  f0f66(di: number): [number, number] {
    const ax = Math.imul(fmS16(this.w(di + 0x1c)), fmS16(this.w(di + 0x22))) & 0xffff, dx = this.w(di + 0x24);
    let v = (dx + ax) & 0xffff, cf = 0;
    if ((dx ^ v) & 0x8000) { v = (v - ax) & 0xffff; cf = 1; }
    this.sw(di + 0x24, v); return [v, cf];
  }
  f0f7f(di: number): number { const [v, cf] = this.f0f66(di); if (cf) this.sw(di + 0x24, -this.w(di + 0x24)); return v; }
  f0fc1(di: number): number {
    const cx = Math.floor(0x7fff / this.w(di + 0x1c)) & 0xffff;
    const q = Math.floor(this.w(di + 0x20) / cx);
    const v = q & 1 ? 0x8000 : 0x7fff; this.sw(di + 0x24, v); return v;
  }
  f0f88(di: number): number {
    const ax = Math.imul((this.w(di + 0x1c) << 1) & 0xffff, fmS16(this.w(di + 0x22))) & 0xffff, cx = this.w(di + 0x22), dx = this.w(di + 0x24);
    let v = (dx + ax) & 0xffff;
    if (((dx ^ v) & 0x8000) && ((cx ^ v) & 0x8000)) { v = (v - ax) & 0xffff; this.sw(di + 0x22, -cx); }
    this.sw(di + 0x24, v); return v;
  }
  f0fe2(di: number): number {
    const cx = (Math.floor(0x7fff / this.w(di + 0x1c)) & 0xffff) | 1;
    const r = fmS16(this.w(di + 0x20)) % fmS16(cx);
    let ax = this.w(0x05d0);
    if (r === 0) { ax = ((Math.imul(fmS16(ax), 0x383) % 0x7fff) & 0xffff); this.sw(0x05d0, ax); }
    return ax;
  }
  f0fac(di: number): number {
    if (this.w(di + 0x24) === 0x7fff) return 0x7fff;
    const [v, cf] = this.f0f66(di);
    if (!cf) return v;
    this.sw(di + 0x24, 0x7fff); return 0x7fff;
  }
  f1016(di: number, d: number[]): number {
    let bl = d[0x0e]; if (bl > 4) bl = 0;
    let ax = [this.f0f7f, this.f0fc1, this.f0f88, this.f0fe2, this.f0fac][bl].call(this, di);
    if (ax === 0x8000) ax = 0x8001;
    return ax;
  }

  f1030(di: number, d: number[], ax: number): void { const p = fmS8(d[0x0f]) * fmS16(ax); this.f103d(di, Math.trunc(p / 0x7f) & 0xffff); }

  f103d(di: number, cx: number): number {
    const f10 = this.w(di + 0x10); let ax = f10 & 0x3ff, bx: number;
    if (!(cx & 0x8000)) {
      ax = Math.floor((ax * cx) / 0x7fff) & 0xffff;
      ax = Math.floor((ax * this.w(di + 0x1e)) / 0x7fff) & 0xffff;
      bx = f10 & 0x1c00; ax = (ax + (f10 & 0x3ff)) & 0xffff;
      while (ax > 0x3ff) { if (bx < 0x1c00) { bx += 0x400; ax >>= 1; } else { bx = 0x1c00; ax = 0x3ff; } }
    } else {
      const a = (-cx) & 0xffff;
      const c1 = Math.floor((a * this.w(di + 0x1e)) / 0x7fff) & 0xffff;
      let num = ax * 0x7fff, den = c1 + 0x7fff;
      if (den > 0xffff) { den >>= 1; num = Math.floor(num / 2); }
      ax = Math.floor(num / den) & 0xffff;
      bx = f10 & 0x1c00;
    }
    ax |= bx; this.f07ca(di, ax);
    return ax;
  }

  f10a5(di: number, d: number[], ax: number): void {
    const wf = d[0x0e];
    if (wf === 4) ax = (ax << 1) & 0xffff;
    else if (wf === 1) ax = ax & 0x8000 ? 0xffff : 0;
    else if (wf === 2) { ax = ax & 0x8000 ? (-ax) & 0xffff : ax; ax = (ax << 1) & 0xffff; }
    const dep = fmS8(d[0x11]), cx = (dep < 0 ? (-dep) & 0xff : dep) & 0x7f;
    if (dep < 0) ax = ~ax & 0xffff;
    ax = Math.floor((ax * cx) / 0xfffe) & 0xffff;
    let dh = (this.b(di + 0x27) + 0x40) & 0xff;
    for (let k = 0; k < 2; k++) {
      const v = Math.floor((ax * (d[0x12 + k] & 0x0f)) / 0x0f) & 0xffff;
      this.sb(di + k + 0x14, v & 0xff);
      this.f079a(di + k, dh, this.b(di + k + 0x12));
      dh = (dh + 3) & 0xff;
    }
  }

  f1110(di: number, d: number[]): void {
    const inc = () => this.sw(di + 0x20, this.w(di + 0x20) + 1);
    if (!(this.b(di + 0x1b) & 0x80)) { inc(); return; }
    if (!(this.b(di + 4) & 0xc0)) { this.m[di + 0x1b] |= 3; inc(); return; }
    this.sw(di + 0x1e, FM_T0600[d[0x10] & 0x0f]);
    const rate = d[0x0c] | (d[0x0d] << 8); this.sw(di + 0x1c, rate);
    if (!rate) { this.m[di + 0x1b] |= 3; inc(); return; }
    let st = this.b(di + 0x1b) & 3, run = false;
    if (st === 0) { inc(); return; }
    if (st === 3) {
      this.sb(di + 0x1b, (this.b(di + 0x1b) & 0xfc) | 1);
      const dl = d[0x14];
      if (dl === 0) {
        if (d[0x0e] !== 4) { this.sw(di + 0x20, this.w(0x05ce)); this.sb(di + 0x1b, (this.b(di + 0x1b) & 0xfc) | 2); run = true; }
        else st = -1;
      } else if (dl === 1) st = -1;
      else { this.sw(di + 0x20, ((dl - 1) & 0xff) << 2); inc(); return; }
    } else if (st === 1) {
      this.sw(di + 0x20, this.w(di + 0x20) - 1);
      if (this.w(di + 0x20)) return;
      st = -1;
    } else run = true;
    if (st === -1) {
      this.sw(di + 0x20, 0); this.sw(di + 0x24, 0); this.sw(di + 0x22, 1);
      this.sb(di + 0x1b, (this.b(di + 0x1b) & 0xfc) | 2); run = true;
    }
    if (run) { const ax = this.f1016(di, d); this.f1030(di, d, ax); this.f10a5(di, d, ax); }
    inc();
  }

  f11a6(): void {
    for (let i = 0; i < 6; i++) {
      const di = FM_V0 + FM_VL * i;
      if (this.b(di + 0x1b) & 0x40) {
        let ax = this.f0fac(di); if (this.b(di + 0x1b) & 4) ax = (-ax) & 0xffff;
        ax = this.f103d(di, ax);
        if (this.w(di + 0x24) === 0x7fff) { this.sw(di + 0x10, ax); this.m[di + 0x1b] &= 0xbf; }
      } else if (this.voicePtr(di)) {
        const d = this.vd.get(di);
        if (d) this.f1110(di, d);
      }
    }
    this.sw(0x05ce, this.w(0x05ce) + 1);
  }

  irq0(): void {
    const a = this.b(0x0120) + 0x36; this.sb(0x0120, a); if (a > 0xff) this.sw(0x011e, this.w(0x011e) + 1);
    const c = (this.b(0x0121) - 1) & 0xff; this.sb(0x0121, c);
    if (c === 0) { this.sb(0x0121, 0x10); return; }
    if (this.b(0x05e5) || !this.w(0x011e) || !this.b(0x0128)) return;
    while (this.w(0x011e)) { this.f11a6(); this.sw(0x011e, this.w(0x011e) - 1); }
  }

  int66(ah: number, al: number, dl: number, addr: number, d: number[] | null, seg = 0x3925): void {
    if (al >= 2) return;
    const di = FM_V0 + FM_VL * (al + 4);
    if (ah === 5) {
      this.f06ae(di);
      if (!d) {
        this.f08a3(di);
        const r = (this.b(di + 0x27) + 0x40) & 0xff;
        this.opl(r, 0x3f); this.sb(di + 0x28, 0x3f); this.opl(r + 3, 0x3f); this.sb(di + 0x29, 0x3f);
      } else { this.sb(di + 5, 0); this.m[di + 4] |= 8; this.f09ff(di, addr, d, seg); }
    } else if (ah === 6) {
      if (dl > 0x5f) return;
      this.m[di + 4] &= 0x9d; this.f0bd2(di, dl, 1); this.m[di + 4] &= 0xdd;
    } else if (ah === 7) this.f0692(di);
  }
}

export class SfxPort {
  baseUrl: string | null;
  present = true;
  state: SfxStateOptionsRef | null = null;
  gain: number;
  volume = 0.8;
  muted = false;
  log: ((m: SfxCommand) => void) | null;
  ac: AudioContext | null = null;
  gainNode: GainNode | null = null;
  private _bufCache = new Map<string, Promise<AudioBuffer | null>>();
  private _curVoice = 0;
  private _fmGen = 0;
  private _fmActive: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private _fmActiveHtml: HTMLAudioElement | null = null;
  private _activeHtmlSfx = new Map<HTMLAudioElement, number>();

  // baseUrl: bgm 根目录 (例如 ./assets/../bgm); 测试时为 null
  constructor(baseUrl: string | null, opts: SfxPortOptions = {}) {
    const clean = baseUrl ? baseUrl.replace(/\/+$/, "") : null;
    this.baseUrl = clean;
    this.gain = opts.gain ?? 1;
    this.log = opts.log || null;
  }

  get effectiveVolume(): number { return this.muted ? 0 : Math.max(0, Math.min(1, this.volume)); }
  get effectiveGain(): number { return this.gain * this.effectiveVolume; }

  private _syncOutputGain(): void {
    const eff = this.effectiveGain;
    if (this.gainNode) this.gainNode.gain.value = eff;
    for (const [el, clipGain] of this._activeHtmlSfx) {
      el.volume = Math.max(0, Math.min(1, eff * clipGain));
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, +v || 0));
    this._syncOutputGain();
  }

  setMuted(m: boolean): void {
    this.muted = !!m;
    this._syncOutputGain();
  }

  // 第一次用户操作时创建 AudioContext (浏览器的自动播放限制)
  resume(): void {
    if (!this.baseUrl || typeof AudioContext === "undefined") return;
    if (this.ac) {
      if (this.ac.state === "suspended") this.ac.resume().catch(() => {});
      if (!this.gainNode) {
        const g = this.ac.createGain();
        g.gain.value = this.effectiveGain;
        g.connect(this.ac.destination);
        this.gainNode = g;
      }
      return;
    }
    const ac = this.ac = new AudioContext();
    const g = ac.createGain();
    g.gain.value = this.effectiveGain;
    g.connect(ac.destination);
    this.gainNode = g;
  }

  private _stopActiveFmNodes(): void {
    if (this._fmActive) {
      const { src, gain } = this._fmActive;
      this._fmActive = null;
      const ac = this.ac;
      if (
        ac &&
        typeof gain.gain.cancelScheduledValues === "function" &&
        typeof gain.gain.setValueAtTime === "function" &&
        typeof gain.gain.linearRampToValueAtTime === "function"
      ) {
        const t = ac.currentTime ?? 0;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + 0.035);
        try { src.stop(t + 0.04); } catch {}
      } else {
        gain.gain.value = 0;
        try { src.stop(); } catch {}
      }
    }
    if (this._fmActiveHtml) {
      const el = this._fmActiveHtml;
      this._fmActiveHtml = null;
      this._activeHtmlSfx.delete(el);
      try { el.pause?.(); } catch {}
    }
  }

  private _stopFmVoice(): void {
    this._fmGen++;
    this._stopActiveFmNodes();
  }

  playUrl(url: string, opts: SfxPlayOptions = {}): void {
    if (!this.present || this.muted || this.effectiveVolume <= 0) return;
    if (this.state && !(this.state.model.globals.options & 8)) return;
    if (!this.ac) this.resume();

    const clipGain = opts.gain ?? 1;
    const channel = opts.channel ?? "oneshot";
    const gen = channel === "fm" ? ++this._fmGen : 0;
    if (channel === "fm") this._stopActiveFmNodes();

    const ac = this.ac;
    const bus = this.gainNode;
    if (ac && bus && typeof fetch === "function") {
      if (ac.state === "suspended") ac.resume().catch(() => {});
      let bufPromise = this._bufCache.get(url);
      if (!bufPromise) {
        bufPromise = fetch(url)
          .then(r => (r.ok ? r.arrayBuffer() : null))
          .then(ab => (ab ? ac.decodeAudioData(ab) : null))
          .catch(() => null);
        this._bufCache.set(url, bufPromise);
      }
      bufPromise.then(buf => {
        if (!buf) return;
        if (channel === "fm" && gen !== this._fmGen) return;
        const src = ac.createBufferSource();
        src.buffer = buf;
        src.loop = !!opts.loop;
        const g = ac.createGain();
        if (
          opts.loop &&
          typeof g.gain.setValueAtTime === "function" &&
          typeof g.gain.linearRampToValueAtTime === "function"
        ) {
          const t = ac.currentTime ?? 0;
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(clipGain, t + 0.02);
        } else {
          g.gain.value = clipGain;
        }
        src.connect(g);
        g.connect(bus);
        if (channel === "fm") {
          this._fmActive = { src, gain: g };
          src.onended = () => {
            if (this._fmActive?.src === src) this._fmActive = null;
          };
        }
        src.start();
      }).catch(() => {});
      return;
    }

    if (typeof Audio === "undefined") return;
    const el = new Audio(url);
    el.loop = !!opts.loop;
    el.volume = Math.max(0, Math.min(1, this.effectiveGain * clipGain));
    this._activeHtmlSfx.set(el, clipGain);
    const cleanup = () => {
      this._activeHtmlSfx.delete(el);
      if (this._fmActiveHtml === el) this._fmActiveHtml = null;
    };
    el.addEventListener?.("ended", cleanup, { once: true });
    el.addEventListener?.("error", cleanup, { once: true });
    if (channel === "fm") this._fmActiveHtml = el;
    el.play().catch(cleanup);
  }

  playGaidenSfx(songId: number): void {
    if (!this.baseUrl) return;
    const isInn = songId === 27;
    const rel = isInn ? "gaiden/gd_inn_sleep.wav" : `gaiden/sfx/gd_sfx_${songId}.wav`;
    this.playUrl(`${this.baseUrl}/${rel}`, { channel: "oneshot", gain: isInn ? 0.5 : 1 });
  }

  send(m: SfxCommand): void {
    if (this.log) this.log(m);
  }

  voice(addr: number): void {
    if (!this.present) return;
    this.send({ ah: 5, al: 0, addr });
    this._curVoice = addr;
    if (!addr) this._stopFmVoice();
  }

  note(n: number): void {
    if (!this.present) return;
    if (this.state && !(this.state.model.globals.options & 8)) return;
    this.send({ ah: 6, al: 0, dl: n });
    if (!this.baseUrl || !this._curVoice) return;
    const entry = UW2_SFX_TABLE[this._curVoice];
    if (entry) {
      this.playUrl(`${this.baseUrl}/${entry.file}`, { channel: "fm", loop: !!entry.loop });
    }
  }

  off(): void {
    if (!this.present) return;
    this.send({ ah: 5, al: 0, addr: 0 });
    this.send({ ah: 7, al: 0 });
    this.send({ ah: 7, al: 1 });
    this._curVoice = 0;
    this._stopFmVoice();
  }
}
