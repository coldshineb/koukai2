// platform/sfx.ts — 效果音：本篇 FM 效果音与外传音效都播放预先渲染好的 WAV（voice / note / off 对应 MAIN.EXE 的 9768 / 9804 / 9888）

export interface SfxPortOptions {
  gain?: number;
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

export class SfxPort {
  baseUrl: string | null;
  gain: number;
  volume = 0.8;
  muted = false;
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
    if (this.muted || this.effectiveVolume <= 0) return;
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

  voice(addr: number): void {
    this._curVoice = addr;
    if (!addr) this._stopFmVoice();
  }

  note(_n: number): void {
    if (!this.baseUrl || !this._curVoice) return;
    const entry = UW2_SFX_TABLE[this._curVoice];
    if (entry) {
      this.playUrl(`${this.baseUrl}/${entry.file}`, { channel: "fm", loop: !!entry.loop });
    }
  }

  off(): void {
    this._curVoice = 0;
    this._stopFmVoice();
  }
}
