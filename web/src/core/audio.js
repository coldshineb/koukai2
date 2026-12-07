// audio.js — BGM (支持 PS1 重制版 mp3 与 30 周年纪念 CD 重编版热切换)
// 原版: 0:9670(曲目) 以 DS:8c20 表把游戏内曲目编号 (0..0x17) 转成 FMDRV 的乐曲编号再播放 (同曲播放中则不重播, 否则先淡出); 0:9712(0x14) 淡出停止。
// 游戏内曲目编号 -> 音档 的对应在 assets/data/bgm.json ("songs" 为 PS 版全曲兜底，"packs.cd30" 为 30 周年 CD 音轨映射)。
//   值为 null = 原版送 FMDRV 乐曲 0 (停止); "once" 列出的曲目原版播放后以 96eb(0) 关闭重播, 只播一次 (海战胜利短曲 0x15)。
import { loadJSON } from "./assets.ts";

export const SONG_TO_DRIVER = [21, 19, 22, 18, 2, 3, 4, 7, 6, 5, 11, 9, 8, 10, 1, 13, 14, 15, 16, 20, 17, 12, 0, 0];  // DS:8c20

// 本篇场景曲目号 (0..23) -> 外传 CD 曲目号 (0..13) 映射
const UW2_TO_GAIDEN_SONG = {
  1: 11, 2: 11, 3: 0,
  4: 1, 5: 2, 6: 1, 7: 2, 8: 1, 9: 2,
  10: 5, 11: 3, 12: 4, 13: 3, 14: 6, 15: 7,
  16: 8, 17: 8, 18: 9, 19: 10, 20: 8, 21: 12,
};

const _nativeEndedListeners = new Map();
if (typeof window !== "undefined") {
  window.__uw2NativeBgmEnded = gen => {
    const cb = _nativeEndedListeners.get(gen);
    if (cb) {
      _nativeEndedListeners.delete(gen);
      cb();
    }
  };
}

export class BGM {
  constructor(base) {
    this.base = base;
    this.native = (typeof window !== "undefined" && window.uw2Bgm && typeof window.uw2Bgm.play === "function")
      ? window.uw2Bgm
      : null;
    this.el = (!this.native && typeof Audio !== "undefined") ? new Audio() : null;
    if (this.el) this.el.loop = true;
    this.cur = null; this.enabled = true;
    this.volume = 0.8; this.muted = false;
    this._outVol = 0.8;
    this.pack = "ps1";                   // 当前音源包: "ps1" | "cd30"
    this.campaignMap = null;             // 外传覆盖映射 (bgm_gaiden.json), null = 本篇
    this.song = 0xff;                    // [8c1e] 目前曲目 (游戏内编号; 9670 写入, 环境设置打开 BGM 时重播它)
    this.optionOff = null;               // () => 环境设置「BGM」关闭 ([0ca4] bit2 = 0); title.js init 设置
    this.looping = false;
    this._nativeGen = 0;
    this._nativePlaying = false;
    this._retryCount = 0;
    this._retryTimer = 0;
    this._pendingMetaCb = null;
    this._sfxCache = null;
    if (this.el) {
      this.el.addEventListener?.("playing", () => {
        this._retryCount = 0;
      });
      this.el.addEventListener?.("ended", () => {
        if (this.looping && this.cur && !this.fading && !this.next && !this.optionOff?.()) {
          this.el.currentTime = 0;
          this.el.play().catch(() => { this.pending = true; });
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
        const pos = Number.isFinite(this.el.currentTime) ? this.el.currentTime : 0;
        this._retryTimer = setTimeout(() => {
          this._retryTimer = 0;
          if (!this.looping || this.cur !== expectFile || this.fading || this.next || this.optionOff?.()) return;
          this._clearMetaListener();
          this.el.src = this.base + "/../bgm/" + this.cur;
          const finishRetry = () => {
            this._pendingMetaCb = null;
            if (!this.looping || this.cur !== expectFile || this.fading || this.optionOff?.()) return;
            try {
              if (pos > 0 && Number.isFinite(this.el.duration) && pos < this.el.duration - 0.5) {
                this.el.currentTime = pos;
              }
            } catch {}
            this.el.volume = this.effectiveVolume;
            this.el.play().catch(() => { this.pending = true; });
          };
          if (pos > 0) {
            this._pendingMetaCb = finishRetry;
            this.el.addEventListener?.("loadedmetadata", finishRetry, { once: true });
            this.el.load?.();
          } else {
            finishRetry();
          }
        }, 350);
      };
      this.el.addEventListener?.("error", scheduleRetry);
      this.el.addEventListener?.("stalled", () => {
        if (this.el.paused && this.looping && this.cur && !this.fading) scheduleRetry();
      });
    }
  }
  _clearMetaListener() {
    if (this._pendingMetaCb && this.el) {
      this.el.removeEventListener?.("loadedmetadata", this._pendingMetaCb);
    }
    this._pendingMetaCb = null;
  }
  _clearRetry() {
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = 0; }
    this._retryCount = 0;
    this._clearMetaListener();
  }
  _isPaused() {
    return this.native ? !this._nativePlaying : !this.el || this.el.paused;
  }
  _applyOutputVolume(v) {
    this._outVol = Math.max(0, Math.min(1, v));
    if (this.native) {
      if (this._nativeGen > 0) this.native.setVolume(this._nativeGen, this._outVol);
    } else if (this.el) {
      this.el.volume = this._outVol;
    }
  }
  setLoop(v) {
    this.looping = !!v;
    if (this.native) {
      if (this._nativeGen > 0) this.native.setLoop?.(this._nativeGen, this.looping);
    } else if (this.el) {
      this.el.loop = this.looping;
    }
  }
  setCampaignOverlay(map) {
    this.campaignMap = map || null;
  }
  /** 直接播放外传原生 CD 曲目编号 (0..13), 45/46 为淡出停止 */
  playGaidenSong(gdId) {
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
  /** 叠加播放外传原生 WAVES.K2 音效 (song 14..44)，不打断或替换当前 BGM */
  playGaidenSfx(songId, sfxPort) {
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
  async setPack(pack) {
    const nextPack = pack === "cd30" ? "cd30" : "ps1";
    if (this.pack === nextPack) return;
    this.pack = nextPack;
    if (this.song <= 0x17 && !this.optionOff?.()) {
      await this.playSong(this.song);
    }
  }
  get effectiveVolume() { return this.muted ? 0 : Math.max(0, Math.min(1, this.volume)); }
  setVolume(v) { this.volume = Math.max(0, Math.min(1, +v || 0)); if (!this.fading) this._applyOutputVolume(this.effectiveVolume); }
  setMuted(m) { this.muted = !!m; if (!this.fading) this._applyOutputVolume(this.effectiveVolume); }
  async init() { this.map = await loadJSON(this.base + "/data/bgm.json"); return this; }
  // 原版 0:9670: 同一首播放中不重播; 不同的曲子播放中 → 先淡出, 等驱动回报停止 (AH=03) 后才播放新曲。
  //   返回的 Promise 在新曲开始播放时完成 (调用端要像原版一样等待时 await 它)
  playFile(f, loop = true) {
    if ((!this.native && !this.el) || !this.enabled || !f) return Promise.resolve();
    if (f === this.cur && !this.fading) return Promise.resolve();
    this.next = { f, loop };
    if (this.cur && !this._isPaused()) { if (!this.fading) this.fade(false); return this.stopped(); }
    this.start();
    return Promise.resolve();
  }
  start() {
    this._clearRetry();
    const { f, loop } = this.next; this.next = null;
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
    this.el.loop = this.looping;
    this.el.src = this.base + "/../bgm/" + f;
    this.el.currentTime = 0;
    this.el.volume = vol;
    this.el.play().catch(() => { this.pending = true; });
  }
  // 目前的曲子停止 (含淡出完成) 时完成
  stopped() {
    if (!this.cur || this._isPaused()) return Promise.resolve();
    return new Promise(r => (this.waiters ??= []).push(r));
  }
  done() { const w = this.waiters || []; this.waiters = []; for (const r of w) r(); }
  // 0:9670: 编号 ≤ 0x17 时 [8c1e] = 编号; BGM 关闭时只记下编号、不播放 ([8c1f] = FF; 之后打开 BGM 由环境设置 213c5 重播)
  playSong(id) {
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
      if (!songs[k]) { this.stop(); return Promise.resolve(); }                              // FMDRV 乐曲 0: 停止
      return this.playFile(songs[k], !(this.map.once || []).includes(id));
    }
    return this.playFile(this.map.tracks?.[String(SONG_TO_DRIVER[id])]);
  }
  play(id) { return this.playSong(id); }
  resume() {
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
  // 0:9712 淡出停止 (外部调用时取消等待中的下一首)
  fadeOut() { this.next = null; this.fade(true); }
  fade(cancelNext) {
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
  stop() {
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
  /** 播放一次性短曲（如旅馆就寝曲）并等待播完或玩家按键/点击跳过，结束后自动恢复原 BGM */
  async playJingleAndWait(f, maxMs = 7500) {
    if ((!this.native && !this.el) || !this.enabled || !f || this.optionOff?.()) return;
    const prevFile = this.cur;
    const prevLoop = this.looping;
    const prevPaused = this._isPaused();
    this.stop();
    if (this.native) {
      const jingleGen = this.native.play(f, false, this.effectiveVolume);
      this._nativeGen = jingleGen;
      this._nativePlaying = true;
      await new Promise(resolve => {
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
          this.native.stop(jingleGen);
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
    } else {
      const el = this.el;
      el.loop = false;
      el.src = this.base + "/../bgm/" + f;
      el.currentTime = 0;
      el.volume = this.effectiveVolume;
      await new Promise(resolve => {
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
