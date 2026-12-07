// audio.ts — BGM (支持 PS1 重制版 mp3 与 30 周年纪念 CD 重编版热切换)
import { loadJSON } from "./assets.ts";
import type { SfxPort } from "./sfx.ts";

export const SONG_TO_DRIVER = [21, 19, 22, 18, 2, 3, 4, 7, 6, 5, 11, 9, 8, 10, 1, 13, 14, 15, 16, 20, 17, 12, 0, 0] as const;

const UW2_TO_GAIDEN_SONG: Record<number, number> = {
  1: 11, 2: 11, 3: 0,
  4: 1, 5: 2, 6: 1, 7: 2, 8: 1, 9: 2,
  10: 5, 11: 3, 12: 4, 13: 3, 14: 6, 15: 7,
  16: 8, 17: 8, 18: 9, 19: 10, 20: 8, 21: 12,
};

export interface NativeBgmBridge {
  play(rel: string, loop: boolean, vol: number): number;
  setLoop?(gen: number, loop: boolean): void;
  setVolume(gen: number, vol: number): void;
  stop(gen: number): void;
  resume?(gen: number): void;
}

export interface BgmMapData {
  songs?: Record<string, string | null>;
  tracks?: Record<string, string>;
  packs?: Record<string, Record<string, string | null>>;
  once?: number[];
}

export interface BgmGaidenOverlay {
  songs?: Record<string, string | null>;
  once?: number[];
}

declare global {
  interface Window {
    uw2Bgm?: NativeBgmBridge;
    __uw2NativeBgmEnded?: (gen: number) => void;
  }
}

const _nativeEndedListeners = new Map<number, () => void>();
if (typeof window !== "undefined") {
  window.__uw2NativeBgmEnded = (gen: number) => {
    const cb = _nativeEndedListeners.get(gen);
    if (cb) {
      _nativeEndedListeners.delete(gen);
      cb();
    }
  };
}

export class BGM {
  base: string;
  native: NativeBgmBridge | null;
  el: HTMLAudioElement | null;
  cur: string | null = null;
  enabled = true;
  volume = 0.8;
  muted = false;
  _outVol = 0.8;
  pack: "ps1" | "cd30" = "ps1";
  campaignMap: BgmGaidenOverlay | null = null;
  song = 0xff;
  optionOff: (() => boolean) | null = null;
  looping = false;
  _nativeGen = 0;
  _nativePlaying = false;
  _retryCount = 0;
  _retryTimer: ReturnType<typeof setTimeout> | 0 = 0;
  _pendingMetaCb: (() => void) | null = null;
  _sfxCache: Map<string, Promise<AudioBuffer | null>> | null = null;
  map: BgmMapData = {};
  next: { f: string; loop: boolean } | null = null;
  fading = false;
  pending = false;
  waiters?: Array<() => void>;
  token = 0;

  constructor(base: string) {
    this.base = base;
    this.native = (typeof window !== "undefined" && window.uw2Bgm && typeof window.uw2Bgm.play === "function")
      ? window.uw2Bgm
      : null;
    this.el = (!this.native && typeof Audio !== "undefined") ? new Audio() : null;
    if (this.el) this.el.loop = true;
    if (this.el) {
      const el = this.el;
      el.addEventListener?.("playing", () => {
        this._retryCount = 0;
      });
      el.addEventListener?.("ended", () => {
        if (this.looping && this.cur && !this.fading && !this.next && !this.optionOff?.()) {
          el.currentTime = 0;
          el.play().catch(() => { this.pending = true; });
          return;
        }
        this.cur = null;
        this.done();
        if (this.next) this.start();
      });
      const scheduleRetry = () => {
        if (!this.looping || !this.cur || this.fading || this.next || this.optionOff?.()) return;
        if (this._retryCount >= 3 || this._retryTimer) return;
        this._retryCount++;
        const expectFile = this.cur;
        const pos = Number.isFinite(el.currentTime) ? el.currentTime : 0;
        this._retryTimer = setTimeout(() => {
          this._retryTimer = 0;
          if (!this.looping || this.cur !== expectFile || this.fading || this.next || this.optionOff?.()) return;
          this._clearMetaListener();
          el.src = this.base + "/../bgm/" + this.cur;
          const finishRetry = () => {
            this._pendingMetaCb = null;
            if (!this.looping || this.cur !== expectFile || this.fading || this.next || this.optionOff?.()) return;
            try {
              if (pos > 0 && Number.isFinite(el.duration) && pos < el.duration - 0.5) {
                el.currentTime = pos;
              }
            } catch {}
            el.volume = this.effectiveVolume;
            el.play().catch(() => { this.pending = true; });
          };
          if (pos > 0) {
            this._pendingMetaCb = finishRetry;
            el.addEventListener?.("loadedmetadata", finishRetry, { once: true });
            el.load?.();
          } else {
            finishRetry();
          }
        }, 350);
      };
      el.addEventListener?.("error", scheduleRetry);
      el.addEventListener?.("stalled", () => {
        if (el.paused && this.looping && this.cur && !this.fading) scheduleRetry();
      });
    }
  }

  _clearMetaListener(): void {
    if (this._pendingMetaCb && this.el) {
      this.el.removeEventListener?.("loadedmetadata", this._pendingMetaCb);
    }
    this._pendingMetaCb = null;
  }

  _clearRetry(): void {
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = 0; }
    this._retryCount = 0;
    this._clearMetaListener();
  }

  _isPaused(): boolean {
    return this.native ? !this._nativePlaying : !this.el || this.el.paused;
  }

  _applyOutputVolume(v: number): void {
    this._outVol = Math.max(0, Math.min(1, v));
    if (this.native) {
      if (this._nativeGen > 0) this.native.setVolume(this._nativeGen, this._outVol);
    } else if (this.el) {
      this.el.volume = this._outVol;
    }
  }

  setLoop(v: boolean): void {
    this.looping = !!v;
    if (this.native) {
      if (this._nativeGen > 0) this.native.setLoop?.(this._nativeGen, this.looping);
    } else if (this.el) {
      this.el.loop = this.looping;
    }
  }

  setCampaignOverlay(map: BgmGaidenOverlay | null): void {
    this.campaignMap = map || null;
  }

  playGaidenSong(gdId: number): Promise<void> {
    if (!this.campaignMap?.songs) return this.playSong(gdId);
    if (gdId === 45 || gdId === 46) { this.fadeOut(); return Promise.resolve(); }
    const k = String(gdId);
    if (k in this.campaignMap.songs) {
      this.song = gdId;
      if (this.optionOff?.()) return Promise.resolve();
      const f = this.campaignMap.songs[k];
      if (!f) { this.stop(); return Promise.resolve(); }
      return this.playFile(f, !(this.campaignMap.once || []).includes(gdId));
    }
    return Promise.resolve();
  }

  playGaidenSfx(songId: number, sfxPort?: SfxPort | null): void {
    if (sfxPort?.muted || sfxPort?.volume === 0) return;
    if (sfxPort?.state && !(sfxPort.state.model.globals.options & 8)) return;
    const rel = songId === 27 ? "gaiden/gd_inn_sleep.wav" : `gaiden/sfx/gd_sfx_${songId}.wav`;
    const url = this.base + "/../bgm/" + rel;
    const vol = sfxPort ? Math.max(0, Math.min(1, sfxPort.volume ?? 0.8)) : this.effectiveVolume;
    const ac = sfxPort?.ac;
    if (ac && typeof fetch === "function") {
      if (ac.state === "suspended") ac.resume().catch(() => {});
      this._sfxCache ??= new Map();
      let bufPromise = this._sfxCache.get(url);
      if (!bufPromise) {
        bufPromise = fetch(url)
          .then(r => (r.ok ? r.arrayBuffer() : null))
          .then(ab => (ab ? ac.decodeAudioData(ab) : null))
          .catch(() => null);
        this._sfxCache.set(url, bufPromise);
      }
      bufPromise.then(buf => {
        if (!buf) return;
        const src = ac.createBufferSource();
        src.buffer = buf;
        const g = ac.createGain();
        g.gain.value = vol;
        src.connect(g);
        g.connect(ac.destination);
        src.start();
      }).catch(() => {});
      return;
    }
    if (typeof Audio === "undefined") return;
    const el = new Audio(url);
    el.loop = false;
    el.volume = vol;
    el.play().catch(() => {});
  }

  async setPack(pack: string): Promise<void> {
    const nextPack: "ps1" | "cd30" = pack === "cd30" ? "cd30" : "ps1";
    if (this.pack === nextPack) return;
    this.pack = nextPack;
    if (this.song <= 0x17 && !this.optionOff?.()) {
      await this.playSong(this.song);
    }
  }

  get effectiveVolume(): number { return this.muted ? 0 : Math.max(0, Math.min(1, this.volume)); }
  setVolume(v: number): void { this.volume = Math.max(0, Math.min(1, +v || 0)); if (!this.fading) this._applyOutputVolume(this.effectiveVolume); }
  setMuted(m: boolean): void { this.muted = !!m; if (!this.fading) this._applyOutputVolume(this.effectiveVolume); }
  async init(): Promise<this> { this.map = await loadJSON<BgmMapData>(this.base + "/data/bgm.json"); return this; }

  playFile(f: string | null | undefined, loop = true): Promise<void> {
    if ((!this.native && !this.el) || !this.enabled || !f) return Promise.resolve();
    if (f === this.cur && !this.fading) return Promise.resolve();
    this.next = { f, loop };
    if (this.cur && !this._isPaused()) { if (!this.fading) this.fade(false); return this.stopped(); }
    this.start();
    return Promise.resolve();
  }

  start(): void {
    this._clearRetry();
    const nxt = this.next;
    if (!nxt) return;
    const { f, loop } = nxt;
    this.next = null;
    this.cur = f; this.looping = !!loop;
    const vol = this.effectiveVolume;
    this._outVol = vol;
    if (this.native) {
      if (this._nativeGen > 0) _nativeEndedListeners.delete(this._nativeGen);
      const gen = this.native.play(f, this.looping, vol);
      this._nativeGen = gen;
      this._nativePlaying = true;
      _nativeEndedListeners.set(gen, () => {
        if (this._nativeGen !== gen) return;
        this._nativePlaying = false;
        this._nativeGen = 0;
        if (this.fading) return;
        this.cur = null;
        this.done();
        if (this.next) this.start();
      });
      return;
    }
    if (!this.el) return;
    this.el.loop = this.looping;
    this.el.src = this.base + "/../bgm/" + f;
    this.el.currentTime = 0;
    this.el.volume = vol;
    this.el.play().catch(() => { this.pending = true; });
  }

  stopped(): Promise<void> {
    if (!this.cur || this._isPaused()) return Promise.resolve();
    return new Promise<void>(r => (this.waiters ??= []).push(r));
  }

  done(): void {
    const w = this.waiters || [];
    this.waiters = [];
    for (const r of w) r();
  }

  playSong(id: number): Promise<void> {
    if (this.campaignMap?.songs) {
      const mapped = UW2_TO_GAIDEN_SONG[id];
      if (mapped !== undefined) return this.playGaidenSong(mapped);
      if (String(id) in this.campaignMap.songs) return this.playGaidenSong(id);
    }
    if (id <= 0x17) { this.song = id; if (this.optionOff?.()) return Promise.resolve(); }
    const k = String(id);
    const packSongs = this.pack !== "ps1" ? this.map?.packs?.[this.pack] : null;
    if (packSongs && k in packSongs && packSongs[k]) {
      return this.playFile(packSongs[k], !(this.map.once || []).includes(id));
    }
    const songs = this.map.songs;
    if (songs && k in songs) {
      if (!songs[k]) { this.stop(); return Promise.resolve(); }
      return this.playFile(songs[k], !(this.map.once || []).includes(id));
    }
    return this.playFile(this.map.tracks?.[String(SONG_TO_DRIVER[id])]);
  }

  play(id: number): Promise<void> { return this.playSong(id); }

  resume(): void {
    if (this.native) {
      if (this.cur && this._nativePlaying && this._nativeGen > 0 && !this.fading && !this.optionOff?.()) {
        this.native.resume?.(this._nativeGen);
      }
      return;
    }
    if (!this.el) return;
    if (this.pending) {
      this.pending = false;
      this.el.play().catch(() => {});
      return;
    }
    if (this.cur && this.el.paused && !this.fading && !this.optionOff?.()) {
      this.el.play().catch(() => {});
    }
  }

  fadeOut(): void { this.next = null; this.fade(true); }

  fade(cancelNext: boolean): void {
    if ((!this.native && !this.el) || !this.cur) { if (!cancelNext && this.next) this.start(); return; }
    const token = this.token = (this.token || 0) + 1;
    const targetGen = this._nativeGen;
    this.fading = true;
    let vol = typeof this._outVol === "number" ? this._outVol : this.effectiveVolume;
    const step = () => {
      if (token !== this.token) return;
      vol = Math.max(0, vol - 0.05);
      this._outVol = vol;
      if (this.native) {
        if (targetGen > 0) this.native.setVolume(targetGen, vol);
      } else if (this.el) {
        this.el.volume = vol;
      }
      if (vol > 0) { setTimeout(step, 50); return; }
      if (this.native) {
        if (targetGen > 0) {
          _nativeEndedListeners.delete(targetGen);
          this.native.stop(targetGen);
          if (this._nativeGen === targetGen) this._nativeGen = 0;
        }
        this._nativePlaying = false;
      } else if (this.el) {
        this.el.pause();
      }
      this.cur = null; this.fading = false;
      this.done();
      if (this.next) this.start();
    };
    step();
  }

  stop(): void {
    this._clearRetry();
    this.token = (this.token || 0) + 1; this.next = null; this.fading = false; this.looping = false;
    if (this.native) {
      if (this._nativeGen > 0) {
        _nativeEndedListeners.delete(this._nativeGen);
        this.native.stop(this._nativeGen);
        this._nativeGen = 0;
      }
      this._nativePlaying = false;
    } else if (this.el) {
      this.el.pause();
    }
    this.cur = null; this.done();
  }

  async playJingleAndWait(f: string, maxMs = 7500): Promise<void> {
    if ((!this.native && !this.el) || !this.enabled || !f || this.optionOff?.()) return;
    const prevFile = this.cur;
    const prevLoop = this.looping;
    const prevPaused = this._isPaused();
    this.stop();
    if (this.native) {
      const nat = this.native;
      const jingleGen = nat.play(f, false, this.effectiveVolume);
      this._nativeGen = jingleGen;
      this._nativePlaying = true;
      await new Promise<void>(resolve => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          _nativeEndedListeners.delete(jingleGen);
          if (typeof window !== "undefined") {
            window.removeEventListener("keydown", onSkip, true);
            window.removeEventListener("pointerdown", onSkip, true);
          }
          nat.stop(jingleGen);
          if (this._nativeGen === jingleGen) {
            this._nativeGen = 0;
            this._nativePlaying = false;
          }
          resolve();
        };
        const startAt = Date.now();
        const onSkip = () => {
          if (Date.now() - startAt < 350) return;
          finish();
        };
        const timer = setTimeout(finish, maxMs);
        _nativeEndedListeners.set(jingleGen, finish);
        if (typeof window !== "undefined") {
          window.addEventListener("keydown", onSkip, true);
          window.addEventListener("pointerdown", onSkip, true);
        }
      });
    } else if (this.el) {
      const el = this.el;
      el.loop = false;
      el.src = this.base + "/../bgm/" + f;
      el.currentTime = 0;
      el.volume = this.effectiveVolume;
      await new Promise<void>(resolve => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          el.removeEventListener("ended", finish);
          el.removeEventListener("error", finish);
          if (typeof window !== "undefined") {
            window.removeEventListener("keydown", onSkip, true);
            window.removeEventListener("pointerdown", onSkip, true);
          }
          el.pause();
          resolve();
        };
        const startAt = Date.now();
        const onSkip = () => {
          if (Date.now() - startAt < 350) return;
          finish();
        };
        const timer = setTimeout(finish, maxMs);
        el.addEventListener("ended", finish);
        el.addEventListener("error", finish);
        if (typeof window !== "undefined") {
          window.addEventListener("keydown", onSkip, true);
          window.addEventListener("pointerdown", onSkip, true);
        }
        el.play().catch(() => finish());
      });
    }
    if (prevFile && !prevPaused && !this.optionOff?.()) {
      this.next = { f: prevFile, loop: prevLoop };
      this.start();
    }
  }
}
