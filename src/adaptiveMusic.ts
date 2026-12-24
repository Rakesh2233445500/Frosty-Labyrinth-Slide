/**
 * Procedural Web Audio API Dynamic Adaptive Soundtrack for Frosty Labyrinth Slide.
 *
 * Smoothly crossfades and layers between:
 *  - Layer A (Ambient Cavern Echoes): Lush detuned crystalline pads, soft echoing
 *    ice wind chimes, and deep glacial resonance when exploring slowly.
 *  - Layer B (Upbeat Driving Beats): Punchy synth bassline, crisp percussion (kick,
 *    snare/clap, shimmering 16th hi-hats), and sparkling arpeggios that fade in and
 *    intensify during high-speed ice slides and trick combos.
 */
export class AdaptiveSoundtrack {
  private readonly ctx: AudioContext;
  private readonly outGain: GainNode;
  private readonly ambientGain: GainNode;
  private readonly upbeatGain: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly echoSend: GainNode;
  private readonly noiseBuffer: AudioBuffer;

  private active = false;
  private intensity = 0; // smoothed 0..1
  private nextStepTime = 0;
  private stepIndex = 0;
  private readonly bpm = 124;
  private readonly stepDuration = 60 / 124 / 4; // 16th note (~0.12097s)

  // D Dorian / Arctic minor 4-bar progression: Dm9 -> Bbmaj7 -> Cadd9 -> Am7
  private readonly chords: {
    bass: number;
    pad: number[];
    arp: number[];
  }[] = [
    {
      // Dm9
      bass: 73.42, // D2
      pad: [293.66, 349.23, 440.0, 523.25], // D4, F4, A4, C5
      arp: [293.66, 349.23, 440.0, 523.25, 659.25, 523.25, 440.0, 349.23],
    },
    {
      // Bbmaj7
      bass: 58.27, // Bb1
      pad: [233.08, 293.66, 349.23, 440.0], // Bb3, D4, F4, A4
      arp: [233.08, 293.66, 349.23, 440.0, 587.33, 440.0, 349.23, 293.66],
    },
    {
      // Cadd9
      bass: 65.41, // C2
      pad: [261.63, 329.63, 392.0, 587.33], // C4, E4, G4, D5
      arp: [261.63, 329.63, 392.0, 523.25, 587.33, 523.25, 392.0, 329.63],
    },
    {
      // Am7
      bass: 55.0, // A1
      pad: [220.0, 261.63, 329.63, 392.0], // A3, C4, E4, G4
      arp: [220.0, 261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 261.63],
    },
  ];

  // Crystalline pentatonic wind-chime frequencies (D5..A6)
  private readonly chimeNotes = [587.33, 698.46, 880.0, 1046.5, 1174.66, 1318.51, 1760.0];

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.outGain = ctx.createGain();
    this.outGain.gain.value = 0.0;
    this.outGain.connect(destination);

    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.72;
    this.ambientGain.connect(this.outGain);

    this.upbeatGain = ctx.createGain();
    this.upbeatGain.gain.value = 0.0;
    this.upbeatGain.connect(this.outGain);

    // Stereo icy cavern ping-pong echo for pads, chimes & arps
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0.42;

    this.delayL = ctx.createDelay(1.0);
    this.delayL.delayTime.value = this.stepDuration * 3; // dotted 8th echo
    this.delayR = ctx.createDelay(1.0);
    this.delayR.delayTime.value = this.stepDuration * 4; // quarter echo

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'bandpass';
    echoFilter.frequency.value = 1850;
    echoFilter.Q.value = 0.75;

    const echoFeedback = ctx.createGain();
    echoFeedback.gain.value = 0.36;

    const echoOut = ctx.createGain();
    echoOut.gain.value = 0.48;

    this.echoSend.connect(this.delayL);
    this.delayL.connect(echoFilter);
    echoFilter.connect(echoOut);
    echoFilter.connect(this.delayR);
    this.delayR.connect(echoFeedback);
    echoFeedback.connect(this.delayL);
    this.delayR.connect(echoOut);
    echoOut.connect(this.outGain);

    // Reusable short white-noise buffer for crisp hi-hats and snare/clap
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.35);
    this.noiseBuffer = ctx.createBuffer(1, len, sr);
    const ch = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
  }

  public getIntensity(): number {
    return this.intensity;
  }

  /**
   * Advances the lookahead step sequencer and smoothly crossfades layers based on
   * gameplay intensity (0 = ambient cavern echoes, 1 = upbeat driving beats).
   */
  public update(targetIntensity: number, isActive: boolean, dt: number): void {
    const now = this.ctx.currentTime;
    const clampedTarget = Math.max(0, Math.min(1, targetIntensity));

    if (!isActive || this.ctx.state !== 'running') {
      if (this.active) {
        this.active = false;
        this.outGain.gain.setTargetAtTime(0, now, 0.14);
      }
      this.intensity = Math.max(0, this.intensity - dt * 1.2);
      return;
    }

    if (!this.active) {
      this.active = true;
      this.nextStepTime = now + 0.04;
      this.outGain.gain.setTargetAtTime(0.42, now, 0.22);
    }

    // Fast attack when accelerating or landing combos; smooth release when slowing down
    const rate = clampedTarget > this.intensity ? 2.6 : 0.78;
    this.intensity += (clampedTarget - this.intensity) * Math.min(1, dt * rate);

    // Smooth crossfade curves:
    // Ambient stays rich at low intensity and settles warmly underneath at high intensity
    const ambVol = 0.78 - this.intensity * 0.34;
    // Upbeat beats fade in above 0.14 intensity and bloom to full energy
    const beatDrive = Math.max(0, Math.min(1, (this.intensity - 0.14) / 0.68));
    const upVol = beatDrive * beatDrive * 0.88;

    this.ambientGain.gain.setTargetAtTime(ambVol, now, 0.08);
    this.upbeatGain.gain.setTargetAtTime(upVol, now, 0.08);

    // Schedule steps up to 140ms ahead for rock-solid musical timing
    const scheduleAhead = 0.14;
    if (this.nextStepTime < now - 0.25) {
      // Recover cleanly after tab suspension
      this.nextStepTime = now + 0.03;
    }

    while (this.nextStepTime < now + scheduleAhead) {
      this.scheduleStep(this.stepIndex, this.nextStepTime, this.intensity);
      this.nextStepTime += this.stepDuration;
      this.stepIndex = (this.stepIndex + 1) % 64; // 4-bar loop (64 sixteenth notes)
    }
  }

  private scheduleStep(step: number, time: number, intensity: number): void {
    const bar = Math.floor(step / 16); // 0..3
    const stepInBar = step % 16; // 0..15
    const chord = this.chords[bar];

    // === LAYER A: AMBIENT CAVERN ECHOES ===
    // 1. Lush crystalline ice pad on beat 1 of each bar
    if (stepInBar === 0) {
      this.triggerCavernPad(chord.pad, time, this.stepDuration * 16.5);
    }

    // 2. Echoing crystalline wind chimes on sparse atmospheric subdivisions
    if (stepInBar === 2 || stepInBar === 7 || stepInBar === 11 || stepInBar === 14) {
      const chance = intensity < 0.4 ? 0.58 : 0.28;
      if (this.pseudoRand(step * 17 + bar * 31) < chance) {
        const noteIdx = (step * 3 + bar * 5) % this.chimeNotes.length;
        this.triggerIceChime(this.chimeNotes[noteIdx], time, 0.075);
      }
    }

    // === LAYER B: UPBEAT DRIVING BEATS ===
    if (intensity < 0.15) return;

    const beatEnergy = Math.max(0, Math.min(1, (intensity - 0.14) / 0.68));

    // 3. Punchy 4-on-the-floor kick drum (+ occasional syncopated pickup at high energy)
    if (stepInBar % 4 === 0 || (beatEnergy > 0.65 && stepInBar === 14)) {
      const kickAccent = stepInBar % 4 === 0 ? 1.0 : 0.65;
      this.triggerKick(time, 0.34 * kickAccent);
    }

    // 4. Crisp icy rim-clap / snare on beats 2 & 4
    if (stepInBar === 4 || stepInBar === 12) {
      this.triggerSnare(time, 0.16 * (0.6 + 0.4 * beatEnergy));
    }

    // 5. Shimmering hi-hats (8ths at medium speed, energetic 16ths at high speed)
    if (stepInBar % 2 === 0 || beatEnergy > 0.48) {
      const isOffbeat = stepInBar % 4 === 2;
      const is16th = stepInBar % 2 === 1;
      const hatVol = isOffbeat ? 0.095 : is16th ? 0.045 * beatEnergy : 0.055;
      this.triggerHiHat(time, hatVol, isOffbeat ? 0.075 : 0.032);
    }

    // 6. Driving synth octave bassline (syncopated energetic arctic groove)
    const bassPattern = [1, 0, 2, 0, 1, 0, 2, 1, 1, 0, 2, 0, 1, 2, 0, 2];
    const bassHit = bassPattern[stepInBar];
    if (bassHit > 0) {
      const freq = bassHit === 2 ? chord.bass * 2 : chord.bass;
      this.triggerSynthBass(freq, time, this.stepDuration * 1.4, beatEnergy);
    }

    // 7. Sparkling crystalline arpeggio (8ths at mid energy, dazzling 16ths at high speed/combos)
    if (beatEnergy > 0.25 && (stepInBar % 2 === 0 || beatEnergy > 0.58)) {
      const arpNote = chord.arp[stepInBar % chord.arp.length];
      const octaveUp = beatEnergy > 0.72 && stepInBar % 4 === 3 ? 2.0 : 1.0;
      this.triggerCrystalArp(arpNote * octaveUp, time, beatEnergy);
    }
  }

  private pseudoRand(seed: number): number {
    const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  private triggerCavernPad(freqs: number[], time: number, dur: number): void {
    try {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620 + this.intensity * 480, time);
      filter.Q.value = 1.2;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(0.075, time + 0.55);
      env.gain.setValueAtTime(0.068, time + dur - 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      filter.connect(env);
      env.connect(this.ambientGain);
      env.connect(this.echoSend);

      for (let i = 0; i < freqs.length; i++) {
        const osc = this.ctx.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freqs[i], time);
        osc.detune.setValueAtTime((i - 1.5) * 5.5, time);
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.04);
      }
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerIceChime(freq: number, time: number, vol: number): void {
    try {
      const osc = this.ctx.createOscillator();
      const overtone = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const overGain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2.003, time);
      overGain.gain.value = 0.25;

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.014);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 1.15);

      osc.connect(env);
      overtone.connect(overGain);
      overGain.connect(env);
      env.connect(this.ambientGain);
      env.connect(this.echoSend);

      osc.start(time);
      overtone.start(time);
      osc.stop(time + 1.2);
      overtone.stop(time + 1.2);
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerKick(time: number, vol: number): void {
    try {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(138, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.095);

      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.006);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.22);

      osc.connect(env);
      env.connect(this.upbeatGain);
      osc.start(time);
      osc.stop(time + 0.24);
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerSnare(time: number, vol: number): void {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(2200, time);
      hp.Q.value = 1.1;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.005);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.13);

      src.connect(hp);
      hp.connect(env);
      env.connect(this.upbeatGain);

      src.start(time);
      src.stop(time + 0.15);
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerHiHat(time: number, vol: number, dur: number): void {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(7200, time);

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.003);
      env.gain.exponentialRampToValueAtTime(0.001, time + dur);

      src.connect(hp);
      hp.connect(env);
      env.connect(this.upbeatGain);

      src.start(time);
      src.stop(time + dur + 0.02);
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerSynthBass(freq: number, time: number, dur: number, energy: number): void {
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, time);

      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const cutoff = 280 + energy * 760;
      lp.frequency.setValueAtTime(cutoff * 1.45, time);
      lp.frequency.exponentialRampToValueAtTime(Math.max(160, cutoff * 0.55), time + dur);
      lp.Q.value = 3.2;

      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(0.16, time + 0.01);
      env.gain.exponentialRampToValueAtTime(0.001, time + dur);

      osc.connect(lp);
      lp.connect(env);
      env.connect(this.upbeatGain);

      osc.start(time);
      osc.stop(time + dur + 0.02);
    } catch {
      // Ignore scheduling errors
    }
  }

  private triggerCrystalArp(freq: number, time: number, energy: number): void {
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'lowpass';
      bp.frequency.setValueAtTime(1600 + energy * 2400, time);

      const env = this.ctx.createGain();
      const peak = 0.065 + energy * 0.055;
      env.gain.setValueAtTime(0.001, time);
      env.gain.linearRampToValueAtTime(peak, time + 0.008);
      env.gain.exponentialRampToValueAtTime(0.001, time + 0.16);

      osc.connect(bp);
      bp.connect(env);
      env.connect(this.upbeatGain);
      env.connect(this.echoSend);

      osc.start(time);
      osc.stop(time + 0.18);
    } catch {
      // Ignore scheduling errors
    }
  }
}
