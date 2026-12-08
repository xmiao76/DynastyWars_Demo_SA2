// Original synthesized audio: no external files, no licenses to clear.
// Windup/contact/hazard/pickup/victory cues + stage & boss music loops.
// Starts after user interaction; M toggles mute (persisted).

export class AudioMan {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private step = 0;
  muted = false;
  private mode: 'stage' | 'boss' | 'off' = 'off';

  constructor() {
    try {
      this.muted = localStorage.getItem('rca1:muted') === '1';
    } catch { this.muted = false; }
  }

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.35;
      this.musicGain.connect(this.master);
    } catch { this.ctx = null; }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try { localStorage.setItem('rca1:muted', this.muted ? '1' : '0'); } catch { /* ignore */ }
    if (this.master && this.ctx) {
      this.master.gain.setValueAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime);
    }
    return this.muted;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide !== 0) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, filterFreq: number, delay = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'lowpass'; flt.frequency.value = filterFreq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(t0);
  }

  swing(): void { this.noise(0.12, 0.25, 3000); }
  arrow(): void { this.tone(900, 0.15, 'sine', 0.2, 900); }
  hit(): void { this.noise(0.1, 0.5, 1800); this.tone(180, 0.1, 'square', 0.25, -60); }
  knockdown(): void { this.noise(0.25, 0.5, 900); this.tone(120, 0.25, 'sawtooth', 0.3, -70); }
  defeat(): void { this.tone(220, 0.3, 'sawtooth', 0.3, -150); this.noise(0.3, 0.4, 700); }
  hurt(): void { this.tone(300, 0.18, 'square', 0.35, -140); }
  pickup(): void { this.tone(660, 0.12, 'sine', 0.35); this.tone(880, 0.15, 'sine', 0.35, 0, 0.1); }
  barrel(): void { this.noise(0.6, 0.8, 500); this.tone(80, 0.5, 'sine', 0.6, -40); }
  mast(): void { this.noise(0.8, 0.6, 400); this.tone(60, 0.7, 'sawtooth', 0.4, -20); }
  grab(): void { this.tone(150, 0.12, 'square', 0.3, 40); }
  throwSfx(): void { this.noise(0.2, 0.4, 2000); this.tone(250, 0.2, 'sawtooth', 0.25, 150); }
  cleave(): void { this.tone(140, 0.35, 'sawtooth', 0.45, 220); this.noise(0.3, 0.5, 2500); }
  guardBurst(): void { this.tone(100, 0.4, 'square', 0.4, 200); }
  volley(): void { this.tone(1200, 0.1, 'sine', 0.2, 600); }
  uiMove(): void { this.tone(520, 0.06, 'sine', 0.25); }
  uiSelect(): void { this.tone(660, 0.1, 'sine', 0.3); this.tone(990, 0.12, 'sine', 0.3, 0, 0.08); }
  victory(): void {
    const seq = [523, 659, 784, 1047, 784, 1047];
    seq.forEach((f, i) => this.tone(f, 0.25, 'triangle', 0.4, 0, i * 0.16));
  }
  gameOver(): void {
    const seq = [392, 330, 262, 196];
    seq.forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.35, 0, i * 0.22));
  }

  startMusic(mode: 'stage' | 'boss'): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.stopMusic();
    // Pentatonic stage theme vs driving boss ostinato, stepped on 8th notes.
    const stageMelody = [262, 294, 330, 392, 440, 392, 330, 294, 262, 294, 330, 330, 392, 440, 523, 440];
    const bossMelody = [196, 196, 233, 196, 262, 233, 196, 174, 196, 196, 233, 262, 294, 262, 233, 196];
    const bpm = mode === 'boss' ? 168 : 112;
    const stepDur = 60 / bpm / 2;
    this.step = 0;
    const tick = (): void => {
      if (!this.ctx || this.mode === 'off') return;
      const mel = this.mode === 'boss' ? bossMelody : stageMelody;
      const f = mel[this.step % mel.length];
      this.tone(f, stepDur * 0.9, this.mode === 'boss' ? 'sawtooth' : 'triangle', 0.16);
      if (this.step % 2 === 0) {
        const root = this.mode === 'boss' ? 98 : 131;
        this.tone(root, stepDur * 1.6, 'sine', 0.22);
      }
      if (this.step % 4 === 2) this.noise(0.05, 0.08, 6000);
      this.step++;
    };
    tick();
    this.musicTimer = window.setInterval(tick, stepDur * 1000);
  }

  stopMusic(): void {
    if (this.musicTimer !== null) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }

  setMusicOff(): void { this.mode = 'off'; this.stopMusic(); }
}

export const audio = new AudioMan();
