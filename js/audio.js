// Synthesised ballpark sound. No audio files: everything is built from noise
// and oscillators so the game stays a handful of small text files.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.on = true;
    this.cheerGain = null;
  }

  // Browsers only allow audio after a user gesture, so this is called from one.
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.on ? 0.9 : 0;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Constant crowd murmur, with a second layer that swells on big plays.
    const bed = (freq, q, gain) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      return g;
    };
    bed(520, 0.5, 0.05);
    this.cheerGain = bed(1300, 0.45, 0);
  }

  setOn(on) {
    this.on = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.03);
  }

  _burst({ dur, freq, q = 1, gain, type = 'bandpass', attack = 0.002 }) {
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  _tone(freq, dur, gain, type = 'sine', slide = 0, delay = 0) {
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  cheer(level = 1, dur = 2.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = this.cheerGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0.16 * level, t, 0.12);
    g.setTargetAtTime(0, t + dur, 0.7);
  }

  play(name, arg) {
    if (!this.ctx) return;
    switch (name) {
      case 'crack': {
        const p = Math.min(1, Math.max(0.25, ((arg || 35) - 18) / 28));
        this._burst({ dur: 0.07, freq: 2400, q: 0.8, gain: 0.9 * p });
        this._tone(1050, 0.09, 0.55 * p, 'triangle', -700);
        break;
      }
      case 'glove':
        this._burst({ dur: 0.09, freq: 420, q: 0.9, gain: 0.7, type: 'lowpass' });
        break;
      case 'whiff':
        this._burst({ dur: 0.16, freq: 900, q: 2.5, gain: 0.22, attack: 0.05 });
        break;
      case 'bounce':
        this._burst({ dur: 0.05, freq: 260, q: 1, gain: 0.25, type: 'lowpass' });
        break;
      case 'wall':
        this._burst({ dur: 0.14, freq: 180, q: 1, gain: 0.7, type: 'lowpass' });
        break;
      case 'strike':
        this._tone(340, 0.16, 0.2, 'square', -90);
        break;
      case 'ball':
        this._tone(230, 0.12, 0.13, 'square');
        break;
      case 'out':
        this._tone(300, 0.2, 0.16, 'square', -120);
        break;
      case 'charge': {
        // A short organ fanfare for home runs and wins.
        const notes = [392, 523, 659, 784, 659, 784];
        notes.forEach((f, i) => {
          this._tone(f, i === 5 ? 0.5 : 0.14, 0.11, 'square', 0, i * 0.13);
          this._tone(f * 2, i === 5 ? 0.5 : 0.14, 0.04, 'sine', 0, i * 0.13);
        });
        break;
      }
      default:
        break;
    }
  }
}
