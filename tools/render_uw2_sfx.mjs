// tools/render_uw2_sfx.mjs — 离线渲染本篇 OPL3 FM 音效并统一归一化本篇 + 外传 WAV 响度
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";

const ROOT = process.cwd();
const RATE = 22050;
const PIT_HZ = 1193182;
const IRQ_DIV = 4096;
const OPL_HZ = 49716;
const IRQ_HZ = PIT_HZ / IRQ_DIV; // ~291.304 Hz
const TARGET_RMS = 0.12;
const PEAK_CEILING = 0.55;

const entryPath = path.join(ROOT, "tools/work/render_uw2_sfx_entry.ts");
const bundlePath = path.join(ROOT, "tools/work/render_uw2_sfx_bundle.mjs");
fs.mkdirSync(path.dirname(entryPath), { recursive: true });
fs.writeFileSync(
  entryPath,
  `export { OPL3 } from "../../web/src/platform/opl.ts";\nexport { FmDriver, SFX_VOICES } from "../../web/src/platform/sfx.ts";\n`,
  "utf8",
);
buildSync({
  entryPoints: [entryPath],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: bundlePath,
});

const { OPL3, FmDriver, SFX_VOICES } = await import("file://" + bundlePath.replace(/\\/g, "/"));

function renderVoiceRaw(addr, note, { mode, totalSec, offAtSec = 0 }) {
  const chip = new OPL3(RATE);
  const drv = new FmDriver((r, v) => chip.write(r, v));
  drv.init();

  const cmds = [
    [0, { ah: 5, al: 0, addr }],
    [0, { ah: 6, al: 0, dl: note }],
  ];
  if (mode === "timed" && offAtSec > 0) {
    const offIrq = Math.round(offAtSec * IRQ_HZ);
    cmds.push([offIrq, { ah: 5, al: 0, addr: 0 }]);
    cmds.push([offIrq, { ah: 7, al: 0 }]);
    cmds.push([offIrq, { ah: 7, al: 1 }]);
  }

  const totalSamples = Math.ceil(totalSec * RATE);
  const floatSamples = new Float64Array(totalSamples);
  const b = [0, 0, 0, 0];
  let acc = 0;
  let irq = 0;
  let k = 0;

  const tick = () => {
    while (k < cmds.length && cmds[k][0] <= irq) {
      const q = cmds[k++][1];
      const d = q.ah === 5 && q.addr ? SFX_VOICES[q.addr] : null;
      drv.int66(q.ah, q.al, q.dl ?? 0, q.addr || 0, d || null);
    }
    acc += PIT_HZ;
    if (acc >= IRQ_DIV * OPL_HZ) {
      acc -= IRQ_DIV * OPL_HZ;
      drv.irq0();
      irq++;
    }
  };

  for (let i = 0; i < totalSamples; i++) {
    chip.generateResampled(b, tick);
    floatSamples[i] = b[0] / 32768;
  }

  if (mode === "loop") {
    const skip = Math.round(0.35 * RATE);
    const bodyLen = Math.round(3.0 * RATE);
    const xfadeLen = Math.round(0.35 * RATE);
    const out = new Float64Array(bodyLen);
    for (let i = 0; i < bodyLen; i++) {
      out[i] = floatSamples[skip + i];
    }
    for (let i = 0; i < xfadeLen; i++) {
      const t = i / xfadeLen;
      const tailSample = floatSamples[skip + bodyLen + i];
      out[i] = out[i] * t + tailSample * (1 - t);
    }
    return out;
  }

  // One-shot / timed: trim trailing silence < 0.0015, keep 40ms tail + 15ms fade-out
  let lastNonSilent = floatSamples.length - 1;
  while (lastNonSilent > 0 && Math.abs(floatSamples[lastNonSilent]) < 0.0015) {
    lastNonSilent--;
  }
  const tailSamples = Math.round(0.04 * RATE);
  const endIdx = Math.min(floatSamples.length, Math.max(Math.round(0.08 * RATE), lastNonSilent + tailSamples));
  const out = floatSamples.slice(0, endIdx);
  const fadeSamples = Math.min(out.length, Math.round(0.015 * RATE));
  for (let i = 0; i < fadeSamples; i++) {
    const idx = out.length - fadeSamples + i;
    out[idx] *= 1 - (i + 1) / fadeSamples;
  }
  return out;
}

function encodeWav16(channels, sampleRate) {
  const numCh = channels.length;
  const nFrames = channels[0].length;
  const dataBytes = nFrames * numCh * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(numCh, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numCh * 2, 28);
  buf.writeUInt16LE(numCh * 2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataBytes, 40);
  let off = 44;
  for (let i = 0; i < nFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-32767, Math.min(32767, Math.round(channels[c][i] * 32767)));
      buf.writeInt16LE(s, off);
      off += 2;
    }
  }
  return buf;
}

function decodeWav(buf) {
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("Invalid RIFF/WAVE header");
  }
  let pos = 12;
  let numCh = 1;
  let sampleRate = RATE;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const sz = buf.readUInt32LE(pos + 4);
    if (id === "fmt ") {
      const fmt = buf.readUInt16LE(pos + 8);
      if (fmt !== 1) throw new Error(`Unsupported WAV format ${fmt}`);
      numCh = buf.readUInt16LE(pos + 10);
      sampleRate = buf.readUInt32LE(pos + 12);
      bitsPerSample = buf.readUInt16LE(pos + 22);
    } else if (id === "data") {
      dataStart = pos + 8;
      dataSize = sz;
      break;
    }
    pos += 8 + sz + (sz & 1);
  }
  if (dataStart < 0) throw new Error("Missing data chunk");
  const bytesPerSample = bitsPerSample / 8;
  const nFrames = Math.floor(Math.min(dataSize, buf.length - dataStart) / (numCh * bytesPerSample));
  const channels = Array.from({ length: numCh }, () => new Float64Array(nFrames));
  let p = dataStart;
  for (let i = 0; i < nFrames; i++) {
    for (let c = 0; c < numCh; c++) {
      if (bitsPerSample === 8) {
        channels[c][i] = (buf.readUInt8(p) - 128) / 128;
        p += 1;
      } else if (bitsPerSample === 16) {
        channels[c][i] = buf.readInt16LE(p) / 32768;
        p += 2;
      } else {
        throw new Error(`Unsupported bitsPerSample: ${bitsPerSample}`);
      }
    }
  }
  return { channels, sampleRate, bitsPerSample };
}

function measureAndNormalize(channels, sampleRate) {
  const numCh = channels.length;
  const nFrames = channels[0].length;
  if (nFrames === 0) throw new Error("Empty audio");

  // DC offset removal per channel
  for (let c = 0; c < numCh; c++) {
    const ch = channels[c];
    let sum = 0;
    for (let i = 0; i < nFrames; i++) sum += ch[i];
    const mean = sum / nFrames;
    for (let i = 0; i < nFrames; i++) ch[i] -= mean;
  }

  // Peak & 20ms frame RMS
  let peak = 0;
  let totalSq = 0;
  const frameLen = Math.max(1, Math.round(0.02 * sampleRate));
  const frameRmsList = [];
  for (let start = 0; start < nFrames; start += frameLen) {
    const end = Math.min(nFrames, start + frameLen);
    let sq = 0;
    for (let i = start; i < end; i++) {
      for (let c = 0; c < numCh; c++) {
        const v = channels[c][i];
        const av = Math.abs(v);
        if (av > peak) peak = av;
        sq += v * v;
        totalSq += v * v;
      }
    }
    const cnt = (end - start) * numCh;
    frameRmsList.push(Math.sqrt(sq / cnt));
  }

  const maxFrameRms = Math.max(...frameRmsList);
  const activeFrames = frameRmsList.filter(r => r >= 0.1 * maxFrameRms);
  const activeRms = activeFrames.length > 0
    ? Math.sqrt(activeFrames.reduce((a, b) => a + b * b, 0) / activeFrames.length)
    : Math.sqrt(totalSq / (nFrames * numCh));

  let scale = 1;
  if (activeRms > 1e-6 && peak > 1e-6) {
    scale = Math.min(TARGET_RMS / activeRms, PEAK_CEILING / peak);
  }
  for (let c = 0; c < numCh; c++) {
    const ch = channels[c];
    for (let i = 0; i < nFrames; i++) ch[i] *= scale;
  }
  return {
    durationSec: nFrames / sampleRate,
    activeRms: activeRms * scale,
    peak: peak * scale,
  };
}

const UW2_SPECS = [
  { addr: 0x0bc0, note: 0x30, mode: "oneshot", totalSec: 3.0 },
  { addr: 0x0bd6, note: 0x30, mode: "oneshot", totalSec: 3.0 },
  { addr: 0x0bec, note: 0x24, mode: "oneshot", totalSec: 3.0 },
  { addr: 0x0c02, note: 0x30, mode: "loop", totalSec: 4.5 },
  { addr: 0x0c18, note: 0x3c, mode: "oneshot", totalSec: 3.0 },
  { addr: 0x0c2e, note: 0x3c, mode: "timed", totalSec: 1.8, offAtSec: 1.2 },
  { addr: 0x0c44, note: 0x30, mode: "timed", totalSec: 2.3, offAtSec: 1.7 },
  { addr: 0x0c5a, note: 0x30, mode: "loop", totalSec: 4.5 },
  { addr: 0x0c70, note: 0x30, mode: "oneshot", totalSec: 3.0 },
];

const uw2OutDir = path.join(ROOT, "web/bgm/sfx");
fs.mkdirSync(uw2OutDir, { recursive: true });

const report = [];
for (const spec of UW2_SPECS) {
  const hex = spec.addr.toString(16).padStart(4, "0");
  const outPath = path.join(uw2OutDir, `uw2_${hex}.wav`);
  const raw = renderVoiceRaw(spec.addr, spec.note, spec);
  const channels = [raw];
  const stats = measureAndNormalize(channels, RATE);
  fs.writeFileSync(outPath, encodeWav16(channels, RATE));
  report.push({ file: `sfx/uw2_${hex}.wav`, ...stats, rate: RATE, ch: 1 });
}

const gaidenDir = path.join(ROOT, "web/bgm/gaiden/sfx");
const gaidenFiles = fs.readdirSync(gaidenDir).filter(f => /^gd_sfx_\d+\.wav$/i.test(f)).sort();
for (const f of gaidenFiles) {
  const full = path.join(gaidenDir, f);
  const { channels, sampleRate } = decodeWav(fs.readFileSync(full));
  const stats = measureAndNormalize(channels, sampleRate);
  fs.writeFileSync(full, encodeWav16(channels, sampleRate));
  report.push({ file: `gaiden/sfx/${f}`, ...stats, rate: sampleRate, ch: channels.length });
}

console.log("Normalized WAV SFX summary:");
for (const r of report) {
  console.log(
    `  ${r.file.padEnd(28)} dur=${r.durationSec.toFixed(2)}s rate=${r.rate} ch=${r.ch} activeRMS=${r.activeRms.toFixed(3)} peak=${r.peak.toFixed(3)}`,
  );
}
