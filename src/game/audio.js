// Procedural Web Audio API tactical sound synthesizer (zero external audio files needed)

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.volume = 0.72;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);

      // Prebuild 1.5s white noise buffer
      const sr = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, sr * 1.5, sr);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) {
      this.master.gain.value = this.muted ? 0 : this.volume;
    }
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) {
      this.master.gain.value = this.muted ? 0 : this.volume;
    }
  }

  _noiseBurst(duration, freq, q, gainAmt, type = 'bandpass', startOffset = 0) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + startOffset;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.setValueAtTime(q, t);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainAmt), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  _tone(freqStart, freqEnd, duration, gainAmt, type = 'sine', startOffset = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainAmt), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    osc.connect(g);
    g.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playShot(weaponId, distance = 0) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const atten = distance <= 2 ? 1 : Math.max(0.06, 1 / (1 + distance * 0.065));

    switch (weaponId) {
      case 'ak47':
        this._noiseBurst(0.16, 1300, 0.85, 0.55 * atten, 'bandpass');
        this._noiseBurst(0.28, 360, 0.5, 0.35 * atten, 'lowpass', 0.01);
        this._tone(165, 42, 0.11, 0.45 * atten, 'triangle');
        break;
      case 'm4a1':
        this._noiseBurst(0.11, 2100, 1.1, 0.36 * atten, 'bandpass');
        this._noiseBurst(0.16, 540, 0.7, 0.22 * atten, 'lowpass');
        this._tone(210, 68, 0.08, 0.28 * atten, 'triangle');
        break;
      case 'awp':
        // Massive sniper crack + distant canyon echo
        this._noiseBurst(0.32, 950, 0.55, 0.85 * atten, 'lowpass');
        this._noiseBurst(0.18, 2800, 0.9, 0.55 * atten, 'highpass');
        this._tone(145, 28, 0.26, 0.72 * atten, 'sawtooth');
        this._noiseBurst(0.6, 550, 0.6, 0.22 * atten, 'bandpass', 0.14);
        break;
      case 'shotgun':
        // Booming 12-gauge blast + pump rack clack
        this._noiseBurst(0.28, 720, 0.45, 0.82 * atten, 'lowpass');
        this._noiseBurst(0.16, 1900, 0.8, 0.5 * atten, 'bandpass');
        this._tone(125, 32, 0.2, 0.65 * atten, 'sawtooth');
        this._tone(420, 260, 0.055, 0.16 * atten, 'triangle', 0.26);
        this._tone(290, 520, 0.06, 0.16 * atten, 'triangle', 0.36);
        break;
      case 'mp5':
        this._noiseBurst(0.085, 2300, 1.2, 0.28 * atten, 'bandpass');
        this._tone(260, 95, 0.055, 0.22 * atten, 'triangle');
        break;
      case 'deagle':
        this._noiseBurst(0.22, 1100, 0.75, 0.65 * atten, 'bandpass');
        this._tone(185, 38, 0.15, 0.56 * atten, 'sawtooth');
        break;
      case 'knife':
        this._noiseBurst(0.14, 1800, 1.6, 0.2 * atten, 'bandpass');
        break;
      default:
        break;
    }
  }

  playReload() {
    if (this.muted) return;
    this.unlock();
    this._tone(620, 420, 0.045, 0.16, 'square', 0.0);
    this._noiseBurst(0.05, 2400, 2.5, 0.18, 'bandpass', 0.25);
    this._tone(380, 740, 0.055, 0.16, 'triangle', 0.55);
  }

  playHit(headshot = false) {
    if (this.muted) return;
    this.unlock();
    if (headshot) {
      // Iconic CS headshot dink
      this._tone(1950, 1520, 0.09, 0.36, 'sine', 0);
      this._tone(3200, 2400, 0.11, 0.25, 'triangle', 0.01);
    } else {
      this._tone(520, 260, 0.055, 0.22, 'triangle', 0);
    }
  }

  playKill() {
    if (this.muted) return;
    this.unlock();
    this._tone(880, 1175, 0.09, 0.2, 'sine', 0);
    this._tone(1320, 1760, 0.14, 0.18, 'sine', 0.07);
  }

  playHurt() {
    if (this.muted) return;
    this.unlock();
    this._tone(180, 70, 0.12, 0.3, 'triangle');
    this._noiseBurst(0.1, 480, 0.8, 0.22, 'lowpass');
  }

  playFootstep(distance = 0) {
    if (this.muted) return;
    this.unlock();
    const atten = distance <= 1 ? 0.1 : Math.max(0.015, 0.1 / (1 + distance * 0.12));
    this._noiseBurst(0.055, 360 + Math.random() * 160, 1.4, atten, 'bandpass');
  }

  playExplosion(distance = 0) {
    if (this.muted) return;
    this.unlock();
    const atten = Math.max(0.12, 1 / (1 + distance * 0.04));
    this._noiseBurst(0.95, 280, 0.4, 0.9 * atten, 'lowpass');
    this._noiseBurst(0.55, 1100, 0.7, 0.5 * atten, 'bandpass');
    this._tone(95, 22, 0.65, 0.8 * atten, 'sawtooth');
  }

  playBombBeep(urgent = false) {
    if (this.muted) return;
    this.unlock();
    this._tone(urgent ? 2400 : 1920, urgent ? 2400 : 1920, 0.07, 0.18, 'sine');
  }

  // Short C4 keypad press: plastic click + chirp, quieter with distance
  playKeypadBeep(distance = 0) {
    if (this.muted) return;
    this.unlock();
    const atten = Math.max(0.08, 1 / (1 + distance * 0.18));
    this._noiseBurst(0.02, 3800, 2.5, 0.06 * atten, 'bandpass');
    this._tone(1560, 1560, 0.06, 0.12 * atten, 'square', 0.008);
  }

  playPlant() {
    if (this.muted) return;
    this.unlock();
    this._tone(740, 980, 0.09, 0.22, 'square', 0);
    this._tone(980, 1280, 0.12, 0.22, 'square', 0.12);
  }

  playDefuse() {
    if (this.muted) return;
    this.unlock();
    this._tone(520, 780, 0.12, 0.22, 'sine', 0);
    this._tone(780, 1040, 0.18, 0.24, 'sine', 0.12);
  }

  playRoundWin() {
    if (this.muted) return;
    this.unlock();
    this._tone(392, 392, 0.14, 0.18, 'triangle', 0);
    this._tone(523, 523, 0.14, 0.18, 'triangle', 0.12);
    this._tone(659, 659, 0.28, 0.2, 'triangle', 0.24);
  }

  playRoundLoss() {
    if (this.muted) return;
    this.unlock();
    this._tone(330, 311, 0.16, 0.18, 'triangle', 0);
    this._tone(277, 220, 0.34, 0.2, 'triangle', 0.15);
  }

  playClick() {
    if (this.muted) return;
    this.unlock();
    this._tone(950, 620, 0.035, 0.1, 'triangle');
  }

  playPinPull() {
    if (this.muted) return;
    this.unlock();
    this._tone(1850, 2600, 0.045, 0.14, 'triangle', 0);
    this._noiseBurst(0.055, 3200, 3.0, 0.14, 'bandpass', 0.04);
  }

  playThrow() {
    if (this.muted) return;
    this.unlock();
    this._noiseBurst(0.18, 900, 0.9, 0.24, 'bandpass', 0);
    this._tone(280, 120, 0.14, 0.1, 'sine', 0.01);
  }

  playLand(strength = 1) {
    if (this.muted) return;
    this.unlock();
    const s = Math.max(0.25, Math.min(1, strength));
    this._noiseBurst(0.11, 240, 0.9, 0.26 * s, 'lowpass');
    this._tone(110, 48, 0.09, 0.18 * s, 'triangle');
  }
}

export const soundEngine = new SoundEngine();
