// A fake AudioContext that writes down what would be heard.
import { vi } from "vitest";

export interface Heard { wave: string; freq: number; q?: number; at: number; dur: number; gain: number; volume: number; cut: boolean }

export function fakeAudio() {
  const contexts: FakeContext[] = [];
  const sounds: { master: { gain: { value: number }; cut: boolean }; heard: Heard[] }[] = [];
  const param = () => ({ value: 1, peak: 0, setValueAtTime(v: number) { this.value = v; }, exponentialRampToValueAtTime(v: number) { this.peak = Math.max(this.peak, v); } });
  class Node {
    to?: Node;
    connect(to: Node) { this.to = to; return to; }
  }
  class Gain extends Node {
    gain = param();
    cut = false;
    disconnect() { this.cut = true; }
  }
  class Source extends Node {
    type = "noise";
    buffer: unknown = null;
    frequency = { value: 0, setValueAtTime(v: number) { this.value = v; } };
    at = 0;
    start(at: number) { this.at = at; }
    stop(end: number) {
      const filter = this.to as Filter | Gain;
      const band = filter instanceof Filter ? filter : undefined;
      const envelope = (band ? band.to : filter) as Gain;
      const master = envelope.to as Gain;
      let sound = sounds.find((s) => s.master === master);
      if (!sound) sounds.push((sound = { master, heard: [] }));
      sound.heard.push({
        wave: this.type, freq: band ? band.frequency.value : this.frequency.value, q: band?.Q.value,
        at: round(this.at), dur: round(end - 0.02 - this.at), gain: envelope.gain.peak, volume: round(master.gain.value), cut: false,
      });
    }
  }
  class Filter extends Node {
    type = "";
    frequency = { value: 0 };
    Q = { value: 0 };
  }
  class FakeContext {
    state = "running";
    currentTime = 0;
    sampleRate = 48_000;
    destination = new Node();
    resume = vi.fn(async () => { this.state = "running"; });
    constructor() { contexts.push(this); }
    createGain = () => new Gain();
    createOscillator = () => new Source();
    createBufferSource = () => new Source();
    createBiquadFilter = () => new Filter();
    createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  }
  vi.stubGlobal("AudioContext", FakeContext);
  const name = (s: (typeof sounds)[number]) => (s.heard[0]!.wave === "square" ? "buzz" : "tap");
  return {
    contexts,
    sounds,
    /** What was actually heard: a sound taken back is not in it. */
    heard: () => sounds.filter((s) => !s.master.cut).map(name),
  };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
