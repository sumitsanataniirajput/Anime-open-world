// Web Audio: synthesized SFX, ambience and a music bus. Optional /assets/audio/*.mp3 beds are
// loaded when present and skipped silently when absent (none ship - see ASSETS.md).
import type { Element } from "./data";

export class GameAudio {
  private ctx: AudioContext | null = null;
  private sfxGain!: GainNode;
  private musicGain!: GainNode;
  private ambGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private current = "";
  private source: AudioBufferSourceNode | null = null;
  private chirpAt = 0;
  music = 0.5;
  sfx = 0.7;

  resume() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.sfxGain = ctx.createGain();
      this.musicGain = ctx.createGain();
      this.ambGain = ctx.createGain();
      for (const g of [this.sfxGain, this.musicGain, this.ambGain]) g.connect(ctx.destination);
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const wind = ctx.createBufferSource();
      wind.buffer = this.noise;
      wind.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = "lowpass";
      this.windFilter.frequency.value = 300;
      wind.connect(this.windFilter).connect(this.ambGain);
      wind.start();
      this.setVolumes(this.music, this.sfx);
    }
    void this.ctx.resume();
  }

  setVolumes(music: number, sfx: number) {
    this.music = music;
    this.sfx = sfx;
    if (!this.ctx) return;
    this.musicGain.gain.value = music * 0.45;
    this.sfxGain.gain.value = sfx;
    this.ambGain.gain.value = sfx * 0.05;
  }

  async play(track: "town" | "battle" | "boss") {
    if (!this.ctx || this.current === track) return;
    this.current = track;
    let p = this.buffers.get(track);
    if (!p) {
      p = fetch(`/assets/audio/${track}.mp3`).then((r) => r.arrayBuffer()).then((b) => this.ctx!.decodeAudioData(b)).catch(() => null);
      this.buffers.set(track, p);
    }
    const buf = await p;
    if (!buf || this.current !== track || !this.ctx) return;
    this.source?.stop();
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(this.musicGain);
    s.start();
    this.source = s;
  }

  ambience(rain: boolean, nearSea: number, night: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const wave = nearSea * (0.5 + 0.5 * Math.sin(t * 0.8));
    this.windFilter.frequency.setTargetAtTime(rain ? 3500 : 260 + wave * 900 + Math.sin(t * 0.21) * 90, t, 0.4);
    this.ambGain.gain.setTargetAtTime(this.sfx * (rain ? 0.12 : 0.05 + wave * 0.1), t, 0.4);
    if (!rain && t > this.chirpAt) {
      this.chirpAt = t + 2 + Math.random() * 5;
      if (night) for (let i = 0; i < 5; i++) this.tone(4200, 4200, 0.03, "sine", 0.015, i * 0.07);
      else for (let i = 0; i < 3; i++) this.tone(2400 + Math.random() * 900, 3200, 0.09, "sine", 0.025, i * 0.12);
    }
  }

  tone(from: number, to: number, dur: number, type: OscillatorType = "sine", vol = 0.2, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.sfxGain);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  burst(freq: number, dur: number, vol = 0.3, type: BiquadFilterType = "bandpass", to = freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.sfxGain);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  swing(heavy = false) { this.burst(heavy ? 600 : 1400, heavy ? 0.3 : 0.16, 0.35, "bandpass", heavy ? 2400 : 4200); }
  hit(crit = false) { this.burst(900, 0.12, 0.5, "lowpass", 100); this.tone(crit ? 520 : 200, 60, 0.14, "square", 0.12); if (crit) this.tone(1600, 800, 0.2, "triangle", 0.15); }
  parry() { this.tone(2200, 1800, 0.35, "triangle", 0.3); this.tone(3300, 3000, 0.25, "sine", 0.2); }
  dodge() { this.burst(400, 0.22, 0.25, "bandpass", 1600); }
  jump() { this.tone(300, 620, 0.12, "sine", 0.1); }
  pickup() { this.tone(880, 1320, 0.1, "sine", 0.15); this.tone(1320, 1760, 0.14, "sine", 0.12, 0.08); }
  level() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, f, 0.3, "triangle", 0.2, i * 0.1)); }
  hurt() { this.tone(240, 90, 0.2, "sawtooth", 0.16); }
  element(e: Element, big = false) {
    const k = big ? 2 : 1;
    if (e === "fire") { this.burst(300, 0.6 * k, 0.6, "lowpass", 1800); }
    else if (e === "water") { this.burst(700, 0.5 * k, 0.45, "bandpass", 250); this.tone(500, 180, 0.4, "sine", 0.2); }
    else if (e === "ice") { for (let i = 0; i < 6 * k; i++) this.tone(2000 + Math.random() * 2500, 1500, 0.2, "triangle", 0.08, i * 0.04); }
    else if (e === "lightning") { this.burst(3000, 0.35 * k, 0.6, "highpass", 800); this.tone(120, 40, 0.4 * k, "sawtooth", 0.25); }
    else if (e === "wind") { this.burst(300, 0.8 * k, 0.5, "bandpass", 2600); }
    else if (e === "earth") { this.tone(90, 30, 0.6 * k, "square", 0.3); this.burst(200, 0.5 * k, 0.6, "lowpass", 60); }
    else if (e === "light") { [880, 1108, 1318, 1760].forEach((f, i) => this.tone(f, f * 1.01, 0.5 * k, "sine", 0.12, i * 0.05)); }
    else { this.tone(70, 260, 0.7 * k, "sawtooth", 0.18); this.burst(150, 0.6 * k, 0.4, "bandpass", 700); }
  }
  roar() { this.tone(160, 45, 1.3, "sawtooth", 0.3); this.burst(500, 1.3, 0.5, "lowpass", 90); }
  dispose() { this.source?.stop(); void this.ctx?.close(); this.ctx = null; }
}
