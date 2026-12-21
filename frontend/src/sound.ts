// Tiny 8-bit sound effects made with the Web Audio API: no audio files, off by default.
import { getPrefs } from "./prefs";

type Note = [frequency: number, seconds: number];

const SOUNDS: Record<string, { wave: OscillatorType; notes: Note[]; volume: number }> = {
  click: { wave: "square", notes: [[880, 0.04]], volume: 0.05 },
  send: { wave: "square", notes: [[523, 0.05], [784, 0.07]], volume: 0.05 },
  success: { wave: "square", notes: [[523, 0.07], [659, 0.07], [784, 0.07], [1047, 0.14]], volume: 0.05 },
  unsure: { wave: "triangle", notes: [[392, 0.1], [330, 0.16]], volume: 0.08 },
  wrong: { wave: "sawtooth", notes: [[180, 0.14]], volume: 0.04 },
  flip: { wave: "triangle", notes: [[660, 0.05], [990, 0.05]], volume: 0.07 },
  dive: { wave: "square", notes: [[784, 0.08], [659, 0.08], [523, 0.08], [392, 0.08], [262, 0.18]], volume: 0.05 },
};

let context: AudioContext | null = null;

export function play(name: keyof typeof SOUNDS) {
  if (!getPrefs().sound) return;
  try {
    context ??= new AudioContext();
    const sound = SOUNDS[name];
    let at = context.currentTime;
    for (const [frequency, seconds] of sound.notes) {
      const osc = context.createOscillator();
      const gain = context.createGain();
      osc.type = sound.wave;
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(sound.volume, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      osc.connect(gain).connect(context.destination);
      osc.start(at);
      osc.stop(at + seconds);
      at += seconds * 0.9;
    }
  } catch {
    // Audio is a nicety; never let it break the app.
  }
}
