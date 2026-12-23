// A dark, slow pad with a soft pulse for the demo street: 30 seconds that loop without a seam.
// Every wave fits a whole number of times in the loop, and the echo is run twice round it.
import { mkdirSync, writeFileSync } from "node:fs";
import { random as rng } from "./lib/noise.mjs";

const RATE = 22050, LENGTH = 30, N = RATE * LENGTH, TAU = Math.PI * 2;
/** Chords, one after the other: low open fifths with a second or a ninth on top (notes from A4 = 69). */
const CHORDS = [[38, 45, 52, 57, 60], [34, 41, 50, 57, 60], [31, 43, 50, 53, 58], [33, 45, 50, 52, 57]];
const BEATS = 24;

const hertz = (note) => 440 * 2 ** ((note - 69) / 12);
const whole = (f) => Math.round(f * LENGTH) / LENGTH;
const smooth = (x) => x * x * (3 - 2 * x);

export function music() {
  const dry = new Float64Array(N), out = new Float64Array(N), random = rng(7), part = N / CHORDS.length, fade = RATE * 2.4;
  CHORDS.forEach((notes, c) => {
    for (const note of notes)
      for (const detune of [-0.07, 0.06]) {
        const f = hertz(note + detune);
        for (let h = 1; h <= 9; h++) {
          if (f * h > 2400) break;
          const w = (TAU * whole(f * h)) / RATE, phase = random() * TAU, loud = (0.05 / h ** 1.5) * (note < 44 ? 1.5 : 1), sway = whole(0.07 + random() * 0.12), at = random() * TAU;
          for (let i = -fade; i < part; i++) {
            const n = (((c * part + i) % N) + N) % N;
            const swell = i < 0 ? smooth((i + fade) / fade) : i > part - fade ? smooth((part - i) / fade) : 1;
            // the higher parts come and go, like a filter that opens slowly
            const open = h < 3 ? 1 : 0.45 + 0.45 * Math.sin((TAU * sway * n) / RATE + at);
            dry[n] += Math.sin(w * n + phase) * loud * swell * open;
          }
        }
      }
  });
  // distant air: many quiet waves between 300 and 1500 Hz
  for (let k = 0; k < 90; k++) {
    const w = (TAU * whole(300 + 1200 * random() ** 2)) / RATE, phase = random() * TAU, sway = whole(0.05 + random() * 0.2), at = random() * TAU;
    for (let n = 0; n < N; n++) dry[n] += Math.sin(w * n + phase) * 0.0016 * (1 + Math.sin((TAU * sway * n) / RATE + at));
  }
  // the room: four echoes that feed back, run round the loop twice so that the end runs into the start
  for (const [seconds, back] of [[0.0971, 0.78], [0.1313, 0.76], [0.1777, 0.74], [0.2233, 0.72]]) {
    const line = new Float64Array(Math.round(seconds * RATE));
    let dull = 0, at = 0;
    for (let i = 0; i < N * 2; i++) {
      const n = i % N, old = line[at];
      dull += (old - dull) * 0.35;
      line[at] = dry[n] + dull * back;
      if (i >= N) out[n] += old * 0.22;
      at = (at + 1) % line.length;
    }
  }
  for (let n = 0; n < N; n++) out[n] += dry[n] * 0.6;
  // the pulse: a low knock on every beat, the second one softer; its tail may pass the end of the loop
  for (let b = 0; b < BEATS; b++) {
    const start = Math.round((b * N) / BEATS), low = hertz(CHORDS[Math.floor((b * CHORDS.length) / BEATS)][0]), loud = b % 2 ? 0.13 : 0.24;
    let phase = 0;
    for (let i = 0; i < RATE * 1.1; i++) {
      const t = i / RATE;
      phase += (TAU * (low + 34 * Math.exp(-t * 28))) / RATE;
      out[(start + i) % N] += Math.sin(phase) * loud * Math.min(1, t * 160) * Math.exp(-t * 4.2) * (1 - t / 1.1);
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  const wav = Buffer.alloc(44 + N * 2);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + N * 2, 4); wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write("data", 36); wav.writeUInt32LE(N * 2, 40);
  for (let n = 0; n < N; n++) wav.writeInt16LE(Math.round((out[n] / peak) * 0.7 * 32767), 44 + n * 2);
  const dir = new URL("../../../../examples/demo-world/public/assets/audio/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL("night-street.wav", dir), wav);
  return `${(wav.length / 1e6).toFixed(2)} MB`;
}
