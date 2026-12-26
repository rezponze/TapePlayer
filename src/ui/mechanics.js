// Synthesised deck noises: key clunks and the motor whirr heard while winding.
class Mechanics {
  constructor() { this.enabled = true; }

  start() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.5;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  burst(at, { freq, q, gain, decay }) {
    const { ctx } = this;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq * (0.94 + Math.random() * 0.12);
    filter.Q.value = q;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(gain, at);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    src.connect(filter).connect(amp).connect(this.out);
    src.start(at, Math.random());
    src.stop(at + decay);
  }

  thump(at, freq, gain, decay) {
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.frequency.setValueAtTime(freq, at);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, at + decay);
    amp.gain.setValueAtTime(gain, at);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    osc.connect(amp).connect(this.out);
    osc.start(at);
    osc.stop(at + decay);
  }

  // Going down: click, then the heavier latch. Coming up: one lighter spring snap.
  press() {
    if (!this.enabled) return;
    const t = this.start().currentTime + 0.002;
    this.burst(t, { freq: 2600, q: 1.2, gain: 0.5, decay: 0.022 });
    this.burst(t + 0.034, { freq: 1100, q: 0.9, gain: 1.1, decay: 0.05 });
    this.thump(t + 0.034, 150, 0.8, 0.09);
  }

  release() {
    if (!this.enabled) return;
    const t = this.start().currentTime + 0.002;
    this.burst(t, { freq: 1900, q: 1, gain: 0.7, decay: 0.035 });
    this.thump(t, 210, 0.35, 0.05);
  }

  // amount: 0 is silent, 1 is full winding speed. Called every frame.
  whirr(amount) {
    if (!this.enabled) amount = 0;
    if (!this.motor) {
      if (amount <= 0) return;
      this.buildMotor();
    }
    const t = this.ctx.currentTime;
    const { osc, hum, hiss, band, gain } = this.motor;
    gain.gain.setTargetAtTime(amount > 0 ? 0.1 + amount * 0.16 : 0, t, 0.05);
    osc.frequency.setTargetAtTime(90 + amount * 330, t, 0.06);
    hum.frequency.setTargetAtTime(45 + amount * 165, t, 0.06);
    band.frequency.setTargetAtTime(700 + amount * 2300, t, 0.06);
    hiss.gain.setTargetAtTime(0.5 + amount * 0.6, t, 0.06);
  }

  buildMotor() {
    const ctx = this.start();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.out);

    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 1300;
    low.connect(gain);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.22;
    osc.connect(oscGain).connect(low);
    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    const humGain = ctx.createGain();
    humGain.gain.value = 0.4;
    hum.connect(humGain).connect(low);

    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 0.8;
    const hiss = ctx.createGain();
    src.connect(band).connect(hiss).connect(gain);

    // A slow flutter keeps the motor from sounding like a pure tone.
    const flutter = ctx.createOscillator();
    flutter.frequency.value = 11;
    const depth = ctx.createGain();
    depth.gain.value = 7;
    flutter.connect(depth).connect(osc.frequency);

    [osc, hum, src, flutter].forEach((n) => n.start());
    this.motor = { osc, hum, hiss, band, gain };
  }
}
