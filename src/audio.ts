import { AdaptiveSoundtrack } from './adaptiveMusic';

/**
 * Pure Web Audio API Sound Engine for Frosty Labyrinth Slide 3D.
 * Handles looping arctic BGM, procedural Dynamic Adaptive Soundtrack
 * (ambient cavern echoes <-> upbeat driving beats), decoded WAV SFX,
 * and a dynamic real-time Wind Whoosh + Icy Cavern Echo synthesizer.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private adaptiveMusic: AdaptiveSoundtrack | null = null;
  private adaptiveActive = false;
  private buffers = new Map<string, AudioBuffer>();
  private bgmMazeAudio: HTMLAudioElement | null = null;
  private bgmSnowboardAudio: HTMLAudioElement | null = null;
  private bgmMode: 'maze' | 'snowboard' = 'maze';
  private muted = false;
  private systemPaused = false;
  private unlocked = false;
  private loadingStarted = false;

  // Dynamic Wind Whoosh + Icy Echo nodes
  private windReady = false;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windEchoSend: GainNode | null = null;
  private echoDelayL: DelayNode | null = null;
  private echoDelayR: DelayNode | null = null;
  private echoToneFilter: BiquadFilterNode | null = null;
  private echoFeedbackGain: GainNode | null = null;
  // Ambient Blizzard Howl + LFO gust modulation
  private blizzardFilter: BiquadFilterNode | null = null;
  private blizzardGain: GainNode | null = null;
  private blizzardLfoGain: GainNode | null = null;
  // Subtle harmonic ice-wind whistle for high-speed glides & blizzards
  private whistleOsc: OscillatorNode | null = null;
  private whistleGain: GainNode | null = null;
  // Subtle hollow icy draft near abyss edges
  private abyssFilter: BiquadFilterNode | null = null;
  private abyssGain: GainNode | null = null;
  // Continuous Avalanche Rumble nodes
  private rumbleFilter: BiquadFilterNode | null = null;
  private rumbleGain: GainNode | null = null;
  // Ambient Secret Ice Cave resonance & subterranean shimmer nodes
  private cavernResFilter: BiquadFilterNode | null = null;
  private cavernResGain: GainNode | null = null;
  private cavernPadOsc: OscillatorNode | null = null;
  private cavernPadGain: GainNode | null = null;
  // Frozen Canyon dynamic howling wind (dual resonant formant filters + slow gust LFO)
  private canyonHowlFilter1: BiquadFilterNode | null = null;
  private canyonHowlFilter2: BiquadFilterNode | null = null;
  private canyonHowlGain: GainNode | null = null;
  private canyonHowlLfoGain: GainNode | null = null;
  private lastIceCreakAt = 0;
  private canyonAudioIntensity = 0;
  private cavernDepth = 0;
  // Ethereal Aurora Borealis wind-chime ambient soundscape
  private auroraChimeBus: GainNode | null = null;
  private auroraPadOsc: OscillatorNode | null = null;
  private auroraPadGain: GainNode | null = null;
  private auroraChimeLevel = 0;
  private auroraChimeTimer = 0.6;
  private auroraLastNoteIdx = -1;
  private lastWhooshBurstAt = 0;
  private lastBumpAt = 0;
  private lastSlideAt = 0;
  private lastBarrierSlideAt = 0;
  private lastCavernEchoAt = 0;
  private prevSpeed = 0;
  private visibilityListenerBound: (() => void) | null = null;

  private readonly sfxManifest: Record<string, string> = {
    sfx_wall_bump: 'assets/audio/sfx_wall_bump.wav',
    sfx_ice_slide: 'assets/audio/sfx_ice_slide.wav',
    sfx_abyss_fall: 'assets/audio/sfx_abyss_fall.wav',
    sfx_gem_pickup: 'assets/audio/sfx_gem_pickup.wav',
    sfx_shield_pickup: 'assets/audio/sfx_shield_pickup.wav',
    sfx_shield_break: 'assets/audio/sfx_shield_break.wav',
    sfx_speed_pickup: 'assets/audio/sfx_speed_pickup.wav',
    sfx_level_complete: 'assets/audio/sfx_level_complete.wav',
    sfx_ui_click: 'assets/audio/sfx_ui_click.wav',
  };

  constructor(initialMuted: boolean) {
    this.muted = initialMuted;
    this.visibilityListenerBound = () => {
      if (
        document.visibilityState === 'visible' &&
        this.unlocked &&
        !this.muted &&
        !this.systemPaused
      ) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        this.syncBgmPlayback(false);
      }
    };
    document.addEventListener('visibilitychange', this.visibilityListenerBound);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);
      this.adaptiveMusic = new AdaptiveSoundtrack(this.ctx, this.masterGain);
      this.setupWindAndEchoGraph();
      if (!this.loadingStarted) {
        this.loadingStarted = true;
        this.preloadAllSfx().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private async preloadAllSfx(): Promise<void> {
    if (!this.ctx) return;
    const entries = Object.entries(this.sfxManifest);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          if (!this.ctx) return;
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch {
          // Ignore missing/decode errors in headless environments
        }
      })
    );
  }

  /**
   * Builds a multi-layered procedural arctic audio graph:
   * - Velocity-reactive pink-noise wind whoosh
   * - Shimmering dual-tap icy cavern echo feedback network
   * - LFO-swept ambient blizzard howl
   * - Subtle crystalline high-speed wind whistle
   * - Hollow abyss-edge draft & low-end avalanche rumble
   */
  private setupWindAndEchoGraph(): void {
    if (!this.ctx || !this.masterGain || this.windReady) return;
    try {
      const sr = this.ctx.sampleRate;
      const len = sr * 3;
      const noiseBuf = this.ctx.createBuffer(1, len, sr);
      const data = noiseBuf.getChannelData(0);

      // Paul Kellet pink-noise approximation for silky arctic wind
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
        b6 = white * 0.115926;
      }

      const src = this.ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      // 1. Sweeping resonant bandpass filter for whooshing arctic wind
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 340;
      filter.Q.value = 1.9;

      const gain = this.ctx.createGain();
      gain.gain.value = 0.0;

      // 2. Dual-tap icy cavern echo network with dynamic tone & feedback
      const echoSend = this.ctx.createGain();
      echoSend.gain.value = 0.42;

      const delay1 = this.ctx.createDelay(1.0);
      delay1.delayTime.value = 0.175;
      const delay2 = this.ctx.createDelay(1.0);
      delay2.delayTime.value = 0.31;

      const echoTone = this.ctx.createBiquadFilter();
      echoTone.type = 'bandpass';
      echoTone.frequency.value = 1450;
      echoTone.Q.value = 0.95;

      const feedback = this.ctx.createGain();
      feedback.gain.value = 0.34;

      const echoOut = this.ctx.createGain();
      echoOut.gain.value = 0.58;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      // Echo routing
      gain.connect(echoSend);
      echoSend.connect(delay1);
      delay1.connect(echoTone);
      echoTone.connect(echoOut);
      echoTone.connect(delay2);
      delay2.connect(feedback);
      feedback.connect(delay1);
      delay2.connect(echoOut);
      echoOut.connect(this.masterGain);

      // 3. Swirling ambient blizzard howl with slow gust LFO
      const blizzardFilter = this.ctx.createBiquadFilter();
      blizzardFilter.type = 'bandpass';
      blizzardFilter.frequency.value = 520;
      blizzardFilter.Q.value = 3.1;

      const blizzardGain = this.ctx.createGain();
      blizzardGain.gain.value = 0.0;

      const blizzardLfo = this.ctx.createOscillator();
      blizzardLfo.type = 'sine';
      blizzardLfo.frequency.value = 0.27;
      const blizzardLfoGain = this.ctx.createGain();
      blizzardLfoGain.gain.value = 210;
      blizzardLfo.connect(blizzardLfoGain);
      blizzardLfoGain.connect(blizzardFilter.frequency);
      blizzardLfo.start();

      src.connect(blizzardFilter);
      blizzardFilter.connect(blizzardGain);
      blizzardGain.connect(this.masterGain);
      blizzardGain.connect(echoSend);

      // 4. Subtle crystalline high-speed wind whistle (feeds into icy echo)
      const whistleOsc = this.ctx.createOscillator();
      whistleOsc.type = 'sine';
      whistleOsc.frequency.value = 640;
      const whistleGain = this.ctx.createGain();
      whistleGain.gain.value = 0.0;
      whistleOsc.connect(whistleGain);
      whistleGain.connect(echoSend);
      whistleGain.connect(this.masterGain);
      whistleOsc.start();

      // 5. Hollow subterranean icy draft when sliding near abyss edges
      const abyssFilter = this.ctx.createBiquadFilter();
      abyssFilter.type = 'bandpass';
      abyssFilter.frequency.value = 185;
      abyssFilter.Q.value = 4.2;
      const abyssGain = this.ctx.createGain();
      abyssGain.gain.value = 0.0;
      src.connect(abyssFilter);
      abyssFilter.connect(abyssGain);
      abyssGain.connect(this.masterGain);
      abyssGain.connect(echoSend);

      // 6. Deep rumbling avalanche branch sharing the pink-noise loop
      const rumbleFilter = this.ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 110;
      rumbleFilter.Q.value = 1.4;

      const rumbleGain = this.ctx.createGain();
      rumbleGain.gain.value = 0.0;

      src.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(this.masterGain);

      // 7. Atmospheric Secret Ice Cave ambient resonance (hollow glacial shimmer + soft sub-harmonic pad)
      const cavernResFilter = this.ctx.createBiquadFilter();
      cavernResFilter.type = 'bandpass';
      cavernResFilter.frequency.value = 280;
      cavernResFilter.Q.value = 5.5;
      const cavernResGain = this.ctx.createGain();
      cavernResGain.gain.value = 0.0;
      src.connect(cavernResFilter);
      cavernResFilter.connect(cavernResGain);
      cavernResGain.connect(this.masterGain);
      cavernResGain.connect(echoSend);

      const cavernPadOsc = this.ctx.createOscillator();
      cavernPadOsc.type = 'sine';
      cavernPadOsc.frequency.value = 146.83; // D3 glacial cavern fundamental
      const cavernPadGain = this.ctx.createGain();
      cavernPadGain.gain.value = 0.0;
      cavernPadOsc.connect(cavernPadGain);
      cavernPadGain.connect(this.masterGain);
      cavernPadGain.connect(echoSend);
      cavernPadOsc.start();

      // 8. Frozen Canyon dynamic howling wind (dual resonant formant wind pipes + eerie gust LFO)
      const canyonHowlFilter1 = this.ctx.createBiquadFilter();
      canyonHowlFilter1.type = 'bandpass';
      canyonHowlFilter1.frequency.value = 360;
      canyonHowlFilter1.Q.value = 6.8;

      const canyonHowlFilter2 = this.ctx.createBiquadFilter();
      canyonHowlFilter2.type = 'bandpass';
      canyonHowlFilter2.frequency.value = 780;
      canyonHowlFilter2.Q.value = 8.2;

      const canyonHowlGain = this.ctx.createGain();
      canyonHowlGain.gain.value = 0.0;

      const canyonHowlLfo = this.ctx.createOscillator();
      canyonHowlLfo.type = 'sine';
      canyonHowlLfo.frequency.value = 0.19;
      const canyonHowlLfoGain = this.ctx.createGain();
      canyonHowlLfoGain.gain.value = 145;
      canyonHowlLfo.connect(canyonHowlLfoGain);
      canyonHowlLfoGain.connect(canyonHowlFilter1.frequency);
      canyonHowlLfoGain.connect(canyonHowlFilter2.frequency);
      canyonHowlLfo.start();

      src.connect(canyonHowlFilter1);
      src.connect(canyonHowlFilter2);
      canyonHowlFilter1.connect(canyonHowlGain);
      canyonHowlFilter2.connect(canyonHowlGain);
      canyonHowlGain.connect(this.masterGain);
      canyonHowlGain.connect(echoSend);

      // 9. Ethereal Aurora Borealis wind-chime bus & crystal air shimmer pad
      const auroraChimeBus = this.ctx.createGain();
      auroraChimeBus.gain.value = 0.0;
      auroraChimeBus.connect(this.masterGain);
      auroraChimeBus.connect(delay1);

      const auroraPadOsc = this.ctx.createOscillator();
      auroraPadOsc.type = 'sine';
      auroraPadOsc.frequency.value = 587.33; // D5 ethereal overtone shimmer
      const auroraPadGain = this.ctx.createGain();
      auroraPadGain.gain.value = 0.0;
      auroraPadOsc.connect(auroraPadGain);
      auroraPadGain.connect(auroraChimeBus);
      auroraPadOsc.start();

      src.start();

      this.windFilter = filter;
      this.windGain = gain;
      this.windEchoSend = echoSend;
      this.echoDelayL = delay1;
      this.echoDelayR = delay2;
      this.echoToneFilter = echoTone;
      this.echoFeedbackGain = feedback;
      this.blizzardFilter = blizzardFilter;
      this.blizzardGain = blizzardGain;
      this.blizzardLfoGain = blizzardLfoGain;
      this.whistleOsc = whistleOsc;
      this.whistleGain = whistleGain;
      this.abyssFilter = abyssFilter;
      this.abyssGain = abyssGain;
      this.rumbleFilter = rumbleFilter;
      this.rumbleGain = rumbleGain;
      this.cavernResFilter = cavernResFilter;
      this.cavernResGain = cavernResGain;
      this.cavernPadOsc = cavernPadOsc;
      this.cavernPadGain = cavernPadGain;
      this.canyonHowlFilter1 = canyonHowlFilter1;
      this.canyonHowlFilter2 = canyonHowlFilter2;
      this.canyonHowlGain = canyonHowlGain;
      this.canyonHowlLfoGain = canyonHowlLfoGain;
      this.auroraChimeBus = auroraChimeBus;
      this.auroraPadOsc = auroraPadOsc;
      this.auroraPadGain = auroraPadGain;
      this.windReady = true;
    } catch {
      this.windReady = false;
    }
  }

  private ensureBgmElement(mode: 'maze' | 'snowboard'): HTMLAudioElement | null {
    if (mode === 'snowboard') {
      if (!this.bgmSnowboardAudio) {
        try {
          const audio = new Audio('assets/audio/bgm_snowboard.mp3');
          audio.loop = true;
          audio.volume = this.muted ? 0 : 0.38;
          this.bgmSnowboardAudio = audio;
        } catch {
          this.bgmSnowboardAudio = null;
        }
      }
      return this.bgmSnowboardAudio;
    }
    if (!this.bgmMazeAudio) {
      try {
        const audio = new Audio('assets/audio/bgm_frost.mp3');
        audio.loop = true;
        audio.volume = this.muted ? 0 : 0.3;
        this.bgmMazeAudio = audio;
      } catch {
        this.bgmMazeAudio = null;
      }
    }
    return this.bgmMazeAudio;
  }

  private syncBgmPlayback(restartActive = false): void {
    const active = this.ensureBgmElement(this.bgmMode);
    const inactive = this.bgmMode === 'snowboard' ? this.bgmMazeAudio : this.bgmSnowboardAudio;
    // Duck static maze MP3 when the procedural adaptive labyrinth soundtrack is active
    const useAdaptive = this.bgmMode === 'maze' && this.adaptiveActive;
    const activeVol = this.bgmMode === 'snowboard' ? 0.38 : useAdaptive ? 0.0 : 0.3;

    if (inactive && !inactive.paused) {
      inactive.pause();
    }
    if (active) {
      active.volume = this.muted || this.systemPaused ? 0 : activeVol;
      if (this.muted || this.systemPaused || !this.unlocked || useAdaptive) {
        if (!active.paused) active.pause();
      } else {
        if (restartActive) {
          try {
            active.currentTime = 0;
          } catch {
            // Ignore seek before metadata ready
          }
        }
        if (active.paused) {
          active.play().catch(() => {});
        }
      }
    }
  }

  /**
   * Drives the procedural Web Audio API dynamic adaptive soundtrack for labyrinth play:
   * smoothly crossfades from Ambient Cavern Echoes (intensity ~0) to Upbeat Driving Beats
   * (intensity ~1) during high-speed ice slides and trick combos.
   */
  public updateAdaptiveMusic(intensity: number, active: boolean, dt: number): void {
    const shouldRun =
      active && this.bgmMode === 'maze' && !this.muted && !this.systemPaused && this.unlocked;
    if (this.adaptiveActive !== (active && this.bgmMode === 'maze')) {
      this.adaptiveActive = active && this.bgmMode === 'maze';
      this.syncBgmPlayback(false);
    }
    if (this.adaptiveMusic) {
      this.adaptiveMusic.update(intensity, shouldRun, dt);
    }
  }

  public getMusicIntensity(): number {
    return this.adaptiveMusic ? this.adaptiveMusic.getIntensity() : 0;
  }

  /**
   * Switches smoothly between the calm arctic labyrinth soundtrack and the
   * upbeat, high-energy Snowboard Descent race soundtrack.
   */
  public setBgmMode(mode: 'maze' | 'snowboard', restartIfSame = false): void {
    const changed = this.bgmMode !== mode;
    this.bgmMode = mode;
    if (changed || restartIfSame) {
      this.syncBgmPlayback(mode === 'snowboard');
    }
  }

  public unlockAndStartBgm(): void {
    const ctx = this.ensureContext();
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (this.systemPaused) {
      return;
    }
    if (ctx && ctx.state === 'suspended' && !this.muted) {
      ctx.resume().catch(() => {});
    }
    this.syncBgmPlayback(false);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(val ? 0 : 1, this.ctx.currentTime, 0.03);
    }
    if (!val && !this.systemPaused && this.unlocked && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.syncBgmPlayback(false);
  }

  public setSystemAudioEnabled(enabled: boolean): void {
    this.setMuted(!enabled);
  }

  public setSystemPaused(paused: boolean): void {
    this.systemPaused = paused;
    if (paused) {
      if (this.adaptiveMusic) {
        this.adaptiveMusic.update(0, false, 0);
      }
      if (this.bgmMazeAudio && !this.bgmMazeAudio.paused) {
        this.bgmMazeAudio.pause();
      }
      if (this.bgmSnowboardAudio && !this.bgmSnowboardAudio.paused) {
        this.bgmSnowboardAudio.pause();
      }
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else {
      if (this.unlocked && !this.muted && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.syncBgmPlayback(false);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlockAndStartBgm();
      this.playClick();
    }
    return this.muted;
  }

  /**
   * Updates the continuous arctic wind whoosh, icy cavern echoes, ambient blizzard howl,
   * carving pitch shimmer, and abyss-edge draft based on live speed and environment.
   */
  public updateSlideWind(
    speed: number,
    speedBoostActive: boolean,
    active: boolean,
    opts?: {
      carveIntensity?: number;
      blizzardIntensity?: number;
      abyssProximity?: number;
    }
  ): void {
    if (!this.windReady || !this.ctx || !this.windFilter || !this.windGain || !this.windEchoSend) {
      this.prevSpeed = speed;
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted || !this.unlocked) {
      this.windGain.gain.setTargetAtTime(0, now, 0.08);
      this.blizzardGain?.gain.setTargetAtTime(0, now, 0.12);
      this.whistleGain?.gain.setTargetAtTime(0, now, 0.08);
      this.abyssGain?.gain.setTargetAtTime(0, now, 0.08);
      this.prevSpeed = 0;
      return;
    }

    const carve = Math.max(0, Math.min(1, opts?.carveIntensity ?? 0));
    const blizzard = Math.max(0, Math.min(1, opts?.blizzardIntensity ?? 0));
    const abyss = Math.max(0, Math.min(1, opts?.abyssProximity ?? 0));

    // Normalized fast-slide factor (kicks in smoothly above 95 units/sec)
    const norm = Math.max(0, Math.min(1, (speed - 95) / 365));
    const boostMult = speedBoostActive ? 1.38 : 1.0;

    // 1. Main wind whoosh: cutoff & resonance sweep higher with speed, carving & boost
    const targetFreq = (300 + norm * norm * 1200 + carve * 420 + blizzard * 260) * boostMult;
    const targetQ = 1.5 + norm * 2.1 + carve * 1.1;
    const baseWindGain = norm > 0.02 ? Math.min(0.34, norm * norm * 0.25 * boostMult) : 0;
    const carveWindBonus = carve * norm * 0.09;
    const targetGain = Math.min(0.38, baseWindGain + carveWindBonus);

    this.windFilter.frequency.setTargetAtTime(Math.min(3400, targetFreq), now, 0.055);
    this.windFilter.Q.setTargetAtTime(targetQ, now, 0.07);
    this.windGain.gain.setTargetAtTime(targetGain, now, 0.065);

    // 2. Dynamic icy cavern echo send, tone brightness & feedback tail (deepens inside Secret Ice Caves)
    const cav = this.cavernDepth;
    const targetEchoSend = Math.min(0.92, 0.24 + norm * 0.44 + blizzard * 0.2 + cav * 0.34 + (speedBoostActive ? 0.14 : 0));
    this.windEchoSend.gain.setTargetAtTime(targetEchoSend, now, 0.08);
    if (this.echoToneFilter) {
      const echoHz = 1150 + norm * 1050 + carve * 320 + blizzard * 280 - cav * 220;
      this.echoToneFilter.frequency.setTargetAtTime(Math.max(700, echoHz), now, 0.09);
    }
    if (this.echoFeedbackGain) {
      const fb = Math.min(0.68, 0.28 + norm * 0.18 + blizzard * 0.1 + cav * 0.22);
      this.echoFeedbackGain.gain.setTargetAtTime(fb, now, 0.1);
    }
    if (this.echoDelayL && this.echoDelayR) {
      // Slightly tighter, shimmerier echoes at high speeds; wider cavernous taps inside secret ice caves
      const d1 = 0.19 - norm * 0.045 + cav * 0.09;
      const d2 = 0.33 - norm * 0.065 + cav * 0.15;
      this.echoDelayL.delayTime.setTargetAtTime(d1, now, 0.12);
      this.echoDelayR.delayTime.setTargetAtTime(d2, now, 0.12);
    }

    // 3. Ambient blizzard howl layer (swells dramatically during Blinding Blizzard & fast boosts)
    if (this.blizzardFilter && this.blizzardGain && this.blizzardLfoGain) {
      const stormLevel = Math.max(blizzard, speedBoostActive ? 0.38 : norm * 0.16);
      const blizFreq = 420 + stormLevel * 540 + norm * 280 + carve * 180;
      const blizGain = stormLevel > 0.05 ? Math.min(0.24, stormLevel * (0.09 + blizzard * 0.14)) : 0;
      this.blizzardFilter.frequency.setTargetAtTime(blizFreq, now, 0.12);
      this.blizzardGain.gain.setTargetAtTime(blizGain, now, 0.14);
      this.blizzardLfoGain.gain.setTargetAtTime(140 + blizzard * 260 + norm * 90, now, 0.15);
    }

    // 4. Subtle crystalline wind whistle at high velocity / blizzard gusts
    if (this.whistleOsc && this.whistleGain) {
      const whistleDrive = Math.max(0, norm - 0.35) * 1.4 + blizzard * 0.45 + (speedBoostActive ? 0.25 : 0);
      const whistleHz = 540 + norm * 520 + carve * 190 + blizzard * 140;
      const whistleVol = Math.min(0.042, Math.max(0, whistleDrive * 0.022));
      this.whistleOsc.frequency.setTargetAtTime(whistleHz, now, 0.07);
      this.whistleGain.gain.setTargetAtTime(whistleVol, now, 0.09);
    }

    // 5. Hollow abyss-edge draft when gliding close to an abyss rim
    if (this.abyssFilter && this.abyssGain) {
      const abyssVol = abyss > 0.12 ? Math.min(0.18, abyss * abyss * 0.18) : 0;
      const abyssHz = 140 + abyss * 150;
      this.abyssFilter.frequency.setTargetAtTime(abyssHz, now, 0.06);
      this.abyssGain.gain.setTargetAtTime(abyssVol, now, 0.06);
    }

    // Trigger a crisp wind whoosh + icy echo burst on rapid acceleration or hard carving
    const accel = speed - this.prevSpeed;
    const burstCooldown = blizzard > 0.6 ? 620 : 780;
    if (
      (speed > 205 && (accel > 30 || (speed > 315 && performance.now() - this.lastWhooshBurstAt > burstCooldown))) ||
      (carve > 0.72 && speed > 210 && performance.now() - this.lastWhooshBurstAt > 560)
    ) {
      this.playWindWhooshBurst(Math.min(1, (speed - 150) / 330 + carve * 0.25 + blizzard * 0.2));
    }

    if (speed > 130) {
      this.playSlideShimmer(speed);
    }

    this.prevSpeed = speed;
  }

  /**
   * Plays a crisp, sculpted wind whoosh & icy harmonic echo burst when
   * whipping quickly across the icy rings or activating Speed Boost.
   */
  public playWindWhooshBurst(intensity = 0.7): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastWhooshBurstAt < 340) return;
    this.lastWhooshBurstAt = nowMs;

    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const dur = 0.48;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        ch[i] = (Math.random() * 2 - 1) * 0.5;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 3.2;
      bp.frequency.setValueAtTime(420, now);
      bp.frequency.exponentialRampToValueAtTime(1600 + intensity * 650, now + 0.14);
      bp.frequency.exponentialRampToValueAtTime(360, now + dur);

      const env = ctx.createGain();
      const peak = 0.14 + intensity * 0.16;
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.09);
      env.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      if (this.echoDelayL) {
        env.connect(this.echoDelayL);
      }

      src.start(now);
      src.stop(now + dur + 0.02);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  private playBuffer(key: string, volume = 0.55, rate = 1.0): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    const buf = this.buffers.get(key);
    if (!buf) return;
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      const g = this.ctx.createGain();
      g.gain.value = volume;
      src.connect(g);
      g.connect(this.masterGain);
      src.start();
    } catch {
      // Ignore playback errors
    }
  }

  public playWallBump(intensity: number): void {
    const now = performance.now();
    if (now - this.lastBumpAt < 90) return;
    this.lastBumpAt = now;
    const vol = Math.min(0.55, 0.14 + intensity * 0.42);
    const rate = 0.92 + Math.random() * 0.18;
    this.playBuffer('sfx_wall_bump', vol, rate);
  }

  public playSlideShimmer(speed: number): void {
    const now = performance.now();
    if (now - this.lastSlideAt < 340) return;
    this.lastSlideAt = now;
    const vol = Math.min(0.2, ((speed - 110) / 300) * 0.18);
    const rate = 0.92 + Math.min(0.4, speed / 560);
    this.playBuffer('sfx_ice_slide', vol, rate);
  }

  public playAbyssFall(): void {
    this.playBuffer('sfx_abyss_fall', 0.62);
  }

  public playGemPickup(): void {
    this.playBuffer('sfx_gem_pickup', 0.54, 0.96 + Math.random() * 0.14);
  }

  public playShieldPickup(): void {
    this.playBuffer('sfx_shield_pickup', 0.58);
  }

  public playShieldBreak(): void {
    this.playBuffer('sfx_shield_break', 0.68);
  }

  public playSpeedPickup(): void {
    this.playBuffer('sfx_speed_pickup', 0.58);
    this.playWindWhooshBurst(1.0);
  }

  public playLevelComplete(): void {
    this.playBuffer('sfx_level_complete', 0.65);
  }

  public playSnowboardJump(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain);
      gain.connect(this.masterGain);
      if (this.echoDelayL) {
        gain.connect(this.echoDelayL);
      }
      osc.start(now);
      osc.stop(now + 0.2);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Updates continuous low-frequency avalanche rumble based on proximity danger [0..1].
   */
  public updateAvalancheRumble(danger01: number, active: boolean): void {
    if (!this.windReady || !this.ctx || !this.rumbleFilter || !this.rumbleGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted || !this.unlocked) {
      this.rumbleGain.gain.setTargetAtTime(0, now, 0.1);
      return;
    }
    const d = Math.max(0, Math.min(1, danger01));
    // Always keep a subtle distant snow roar during chase, swelling dramatically when close
    const targetGain = 0.06 + d * d * 0.42;
    const targetFreq = 85 + d * 195;
    this.rumbleGain.gain.setTargetAtTime(targetGain, now, 0.08);
    this.rumbleFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
  }

  /**
   * Plays a crisp ascending crystalline chime scaled by the active trick combo count.
   */
  public playTrickCombo(comboCount: number): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const clamped = Math.max(1, Math.min(8, comboCount));
      // Pentatonic pitch ladder that climbs exhilaratingly with each combo
      const semitones = [0, 2, 4, 7, 9, 12, 14, 16];
      const baseHz = 523.25 * Math.pow(2, semitones[clamped - 1] / 12);
      const notes = [baseHz, baseHz * 1.25, baseHz * 1.5];

      notes.forEach((freq, idx) => {
        const start = now + idx * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        if (this.echoDelayL) {
          gain.connect(this.echoDelayL);
        }
        osc.start(start);
        osc.stop(start + 0.26);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Smoothly drives subtle ambient cavern resonance & subterranean echo depth
   * while the penguin glides inside a Secret Ice Cave alcove or Aurora Prism Cavern.
   */
  public updateCavernAmbience(inCavern: boolean, depth01 = 1.0): void {
    const targetDepth = inCavern ? Math.max(0.25, Math.min(1, depth01)) : 0;
    this.cavernDepth = targetDepth;
    if (!this.windReady || !this.ctx || !this.cavernResGain || !this.cavernPadGain || !this.cavernResFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!inCavern || this.muted || !this.unlocked) {
      this.cavernResGain.gain.setTargetAtTime(0, now, 0.22);
      this.cavernPadGain.gain.setTargetAtTime(0, now, 0.28);
      return;
    }
    this.cavernResFilter.frequency.setTargetAtTime(240 + targetDepth * 140, now, 0.2);
    this.cavernResGain.gain.setTargetAtTime(0.055 + targetDepth * 0.065, now, 0.22);
    this.cavernPadGain.gain.setTargetAtTime(0.018 + targetDepth * 0.022, now, 0.28);
    if (this.cavernPadOsc) {
      const shimmerHz = 146.83 + Math.sin(now * 0.85) * 1.4;
      this.cavernPadOsc.frequency.setTargetAtTime(shimmerHz, now, 0.15);
    }
  }

  /**
   * Plays an atmospheric multi-tap cavern echo whoosh & hollow crystal overtone
   * when sliding across the threshold into a Secret Ice Cave.
   */
  public playCavernEntryEcho(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastCavernEchoAt < 950) return;
    this.lastCavernEchoAt = nowMs;

    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // 1. Hollow subterranean air swell swept through resonant bandpass into cavern echo
      const dur = 0.85;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        ch[i] = (Math.random() * 2 - 1) * 0.45;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 5.2;
      bp.frequency.setValueAtTime(580, now);
      bp.frequency.exponentialRampToValueAtTime(240, now + dur);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.16, now + 0.12);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noiseSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      if (this.echoDelayL) nGain.connect(this.echoDelayL);
      if (this.echoDelayR) nGain.connect(this.echoDelayR);
      noiseSrc.start(now);
      noiseSrc.stop(now + dur + 0.02);

      // 2. Repeating ice-cavern harmonic ping (3 diminishing echo taps)
      const baseNotes = [440.0, 659.25, 880.0];
      for (let tap = 0; tap < 3; tap++) {
        const tapStart = now + tap * 0.21;
        const tapVol = 0.095 * Math.pow(0.56, tap);
        baseNotes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq * (1 + tap * 0.004), tapStart + idx * 0.032);
          g.gain.setValueAtTime(0.001, tapStart + idx * 0.032);
          g.gain.linearRampToValueAtTime(tapVol, tapStart + idx * 0.032 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, tapStart + idx * 0.032 + 0.65);
          osc.connect(g);
          g.connect(this.masterGain!);
          if (this.echoDelayL) g.connect(this.echoDelayL);
          osc.start(tapStart + idx * 0.032);
          osc.stop(tapStart + idx * 0.032 + 0.68);
        });
      }
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a crisp, shimmering crystal chime using bell-like inharmonic crystal partials
   * routed through the glacial echo network (for rare gems, relics, and cavern pickups).
   */
  public playCrystalChime(tier: 'gem' | 'rare' | 'relic' = 'rare'): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const fundamentals =
        tier === 'relic'
          ? [783.99, 1046.5, 1318.51, 1567.98, 2093.0, 2637.02]
          : tier === 'rare'
            ? [880.0, 1174.66, 1479.98, 1760.0, 2349.32]
            : [1046.5, 1567.98, 2093.0];

      const stepGap = tier === 'gem' ? 0.03 : 0.045;
      const decay = tier === 'relic' ? 0.85 : tier === 'rare' ? 0.64 : 0.34;
      const baseVol = tier === 'relic' ? 0.13 : tier === 'rare' ? 0.115 : 0.075;

      fundamentals.forEach((freq, idx) => {
        const start = now + idx * stepGap;
        // Fundamental crystal sine + shimmering high partial (2.756x bell-crystal overtone)
        const partials: [number, number][] = [
          [1.0, baseVol],
          [2.756, baseVol * 0.32],
        ];
        for (const [ratio, vol] of partials) {
          const f = freq * ratio;
          if (f > 9500) continue;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, start);
          gain.gain.setValueAtTime(0.0008, start);
          gain.gain.linearRampToValueAtTime(vol, start + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0008, start + decay / (ratio > 1.5 ? 1.55 : 1.0));
          osc.connect(gain);
          gain.connect(this.masterGain!);
          if (this.echoDelayL) gain.connect(this.echoDelayL);
          osc.start(start);
          osc.stop(start + decay + 0.03);
        }
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a dramatic glacial shatter + resonant discovery chord when a movable
   * glacial wall slides/shatters open to reveal a Secret Bonus Ice Cave.
   */
  public playSecretCaveOpen(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playBuffer('sfx_shield_break', 0.45, 0.78);
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const chord = [293.66, 440.0, 587.33, 880.0, 1174.66]; // D major/open fifth cavern shimmer
      chord.forEach((freq, idx) => {
        const start = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.95);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        if (this.echoDelayL) gain.connect(this.echoDelayL);
        osc.start(start);
        osc.stop(start + 1.0);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a radiant golden crystal chime fanfare when collecting a rare cave gem or exclusive outfit relic.
   */
  public playRareTreasure(isRelic = false): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playBuffer('sfx_gem_pickup', 0.5, isRelic ? 1.24 : 1.16);
    this.playCrystalChime(isRelic ? 'relic' : 'rare');
  }

  /**
   * Plays a tactile glacial ice-scrape & low stone-ice resonance when pushing
   * or triggering a Movable Glacial Barrier in Frozen Canyon levels.
   */
  public playBarrierSlide(intensity = 0.7): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBarrierSlideAt < 240) return;
    this.lastBarrierSlideAt = nowMs;

    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const dur = 0.28;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        ch[i] = (Math.random() * 2 - 1) * 0.55;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.6;
      bp.frequency.setValueAtTime(220 + intensity * 140, now);
      bp.frequency.exponentialRampToValueAtTime(480 + intensity * 260, now + dur);

      const g = ctx.createGain();
      const peak = Math.min(0.24, 0.08 + intensity * 0.14);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(peak, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      if (this.echoDelayL) g.connect(this.echoDelayL);
      src.start(now);
      src.stop(now + dur + 0.02);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a crisp ascending crystal chime when collecting a Time-Crystal Checkpoint
   * or earning a stage-clear time bonus in Ice Slide Time Attack.
   */
  public playTimeBonus(isStageBonus = false): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const notes = isStageBonus
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : [659.25, 880.0, 1174.66, 1318.5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.042;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(isStageBonus ? 0.17 : 0.14, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        if (this.echoDelayL) gain.connect(this.echoDelayL);
        osc.start(start);
        osc.stop(start + 0.36);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a subtle urgent crystalline pulse when the Time Attack timer is critically low.
   */
  public playTimerUrgentTick(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(987.77, now);
      osc.frequency.exponentialRampToValueAtTime(740.0, now + 0.08);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a resonant harmonic crystal-plate activation chord when opening a switch gate.
   */
  public playSwitchActivate(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const notes = [392.0, 587.33, 783.99, 1174.66];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.15, start + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
        osc.connect(gain);
        gain.connect(this.masterGain!);
        if (this.echoDelayL) gain.connect(this.echoDelayL);
        osc.start(start);
        osc.stop(start + 0.58);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays an adorable synthesized cheerful penguin squawk / chirp using a
   * formant-filtered dual oscillator with playful pitch warble.
   */
  public playPenguinSquawk(variant = 0): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const pitchShift = variant % 2 === 0 ? 1.0 : 1.12;
      // Playful two-syllable "kwek-kwek!" penguin cheer
      const chirps: { offset: number; dur: number; fStart: number; fPeak: number; fEnd: number }[] = [
        { offset: 0, dur: 0.13, fStart: 540 * pitchShift, fPeak: 820 * pitchShift, fEnd: 620 * pitchShift },
        { offset: 0.155, dur: 0.17, fStart: 620 * pitchShift, fPeak: 960 * pitchShift, fEnd: 740 * pitchShift },
      ];

      for (const ch of chirps) {
        const start = now + ch.offset;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sawtooth';
        osc2.type = 'triangle';

        osc1.frequency.setValueAtTime(ch.fStart, start);
        osc1.frequency.exponentialRampToValueAtTime(ch.fPeak, start + ch.dur * 0.45);
        osc1.frequency.exponentialRampToValueAtTime(ch.fEnd, start + ch.dur);

        osc2.frequency.setValueAtTime(ch.fStart * 1.5, start);
        osc2.frequency.exponentialRampToValueAtTime(ch.fPeak * 1.5, start + ch.dur * 0.45);
        osc2.frequency.exponentialRampToValueAtTime(ch.fEnd * 1.5, start + ch.dur);

        // Nasal vocal formant bandpass filter for authentic bird-chirp character
        const formant = ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.Q.value = 3.8;
        formant.frequency.setValueAtTime(1150 * pitchShift, start);
        formant.frequency.exponentialRampToValueAtTime(2100 * pitchShift, start + ch.dur * 0.5);
        formant.frequency.exponentialRampToValueAtTime(1400 * pitchShift, start + ch.dur);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, start);
        env.gain.linearRampToValueAtTime(0.24, start + 0.018);
        env.gain.exponentialRampToValueAtTime(0.001, start + ch.dur);

        osc1.connect(formant);
        osc2.connect(formant);
        formant.connect(env);
        env.connect(this.masterGain);
        if (this.echoDelayL) env.connect(this.echoDelayL);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + ch.dur + 0.02);
        osc2.stop(start + ch.dur + 0.02);
      }
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a playful icy belly-slide swoop + happy mini-chirp for the Slide emote.
   */
  public playEmoteSlide(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playBuffer('sfx_ice_slide', 0.34, 1.24);
    this.playWindWhooshBurst(0.62);
    this.playPenguinSquawk(1);
  }

  /**
   * Plays an exuberant celebratory flip arpeggio + joyful penguin squawk.
   */
  public playEmoteFlip(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playTrickCombo(4);
    this.playPenguinSquawk(0);
  }

  /**
   * Drives Frozen Canyon dynamic howling wind & subtle creaking ice sound effects,
   * intensifying in the windiest sections, during active gusts, and near chasms / moving bridges.
   */
  public updateCanyonAmbience(
    active: boolean,
    opts?: {
      windGustIntensity?: number;
      chasmProximity?: number;
      onMovingBridge?: boolean;
      canyonWindiness?: number;
    }
  ): void {
    const gust = Math.max(0, Math.min(1, opts?.windGustIntensity ?? 0));
    const chasm = Math.max(0, Math.min(1, opts?.chasmProximity ?? 0));
    const onBridge = Boolean(opts?.onMovingBridge);
    const windiness = Math.max(0.25, Math.min(1, opts?.canyonWindiness ?? 0.55));
    const targetIntensity = active
      ? Math.max(0, Math.min(1, windiness * 0.34 + gust * 0.56 + chasm * 0.22 + (onBridge ? 0.14 : 0)))
      : 0;
    this.canyonAudioIntensity = targetIntensity;

    if (
      !this.windReady ||
      !this.ctx ||
      !this.canyonHowlFilter1 ||
      !this.canyonHowlFilter2 ||
      !this.canyonHowlGain ||
      !this.canyonHowlLfoGain
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!active || this.muted || !this.unlocked) {
      this.canyonHowlGain.gain.setTargetAtTime(0, now, 0.16);
      return;
    }

    // Dual-formant canyon howl rises in pitch, resonance & volume in windiest sections and gusts
    const howlDrive = Math.min(1, windiness * 0.32 + gust * 0.72 + chasm * 0.16);
    const f1 = 270 + howlDrive * 360 + gust * 140;
    const f2 = 620 + howlDrive * 520 + gust * 220;
    const gain = Math.min(0.26, 0.035 + howlDrive * 0.17 + gust * 0.065);
    this.canyonHowlFilter1.frequency.setTargetAtTime(f1, now, 0.12);
    this.canyonHowlFilter2.frequency.setTargetAtTime(f2, now, 0.12);
    this.canyonHowlLfoGain.gain.setTargetAtTime(110 + howlDrive * 240 + gust * 120, now, 0.15);
    this.canyonHowlGain.gain.setTargetAtTime(gain, now, 0.14);

    // Subtle organic creaking ice groans when near deep chasms, crossing narrow bridges, or in fierce gusts
    const creakDrive = Math.max(chasm, onBridge ? 0.78 : 0, gust * 0.82);
    if (creakDrive > 0.22) {
      const nowMs = performance.now();
      const minGapMs = Math.max(850, 2650 - creakDrive * 1650);
      if (nowMs - this.lastIceCreakAt > minGapMs) {
        this.lastIceCreakAt = nowMs;
        this.playIceCreak(creakDrive, onBridge);
      }
    }
  }

  public getCanyonAudioIntensity(): number {
    return this.canyonAudioIntensity;
  }

  /**
   * Synthesizes a subtle, atmospheric creaking glacial ice groan & crystal micro-fracture ticks.
   */
  public playIceCreak(intensity = 0.6, onBridge = false): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const clamped = Math.max(0.15, Math.min(1, intensity));

      // 1. Deep resonant glacial stress groan (FM-modulated triangle through narrow bandpass)
      const dur = 0.34 + Math.random() * 0.24;
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      carrier.type = 'sawtooth';
      mod.type = 'sine';

      const baseHz = (onBridge ? 175 : 128) + Math.random() * 85;
      carrier.frequency.setValueAtTime(baseHz, now);
      carrier.frequency.exponentialRampToValueAtTime(baseHz * (0.76 + Math.random() * 0.48), now + dur);
      mod.frequency.setValueAtTime(18 + clamped * 26, now);
      modGain.gain.setValueAtTime(32 + clamped * 45, now);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(onBridge ? 480 : 320, now);
      bp.Q.value = 6.2;

      const env = ctx.createGain();
      const peak = Math.min(0.15, 0.045 + clamped * 0.085);
      env.gain.setValueAtTime(0.0008, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.06);
      env.gain.exponentialRampToValueAtTime(0.0008, now + dur);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(bp);
      bp.connect(env);
      env.connect(this.masterGain);
      if (this.echoDelayL) env.connect(this.echoDelayL);

      carrier.start(now);
      mod.start(now);
      carrier.stop(now + dur + 0.02);
      mod.stop(now + dur + 0.02);

      // 2. Crisp high-frequency crystal tension ticks
      const tickCount = clamped > 0.65 ? 3 : 2;
      for (let t = 0; t < tickCount; t++) {
        const tStart = now + 0.04 + t * (0.075 + Math.random() * 0.05);
        const tickOsc = ctx.createOscillator();
        const tickGain = ctx.createGain();
        tickOsc.type = 'triangle';
        const tickHz = 1550 + Math.random() * 1400;
        tickOsc.frequency.setValueAtTime(tickHz, tStart);
        tickOsc.frequency.exponentialRampToValueAtTime(tickHz * 0.62, tStart + 0.035);
        tickGain.gain.setValueAtTime(0.0008, tStart);
        tickGain.gain.linearRampToValueAtTime(0.032 + clamped * 0.03, tStart + 0.004);
        tickGain.gain.exponentialRampToValueAtTime(0.0008, tStart + 0.042);
        tickOsc.connect(tickGain);
        tickGain.connect(this.masterGain);
        if (this.echoDelayR) tickGain.connect(this.echoDelayR);
        tickOsc.start(tStart);
        tickOsc.stop(tStart + 0.05);
      }
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a joyful celebratory victory chime & sparkle cascade for level/time-attack clears.
   */
  public playVictoryCelebration(isBossDefeat = false): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playLevelComplete();
    this.playPenguinSquawk(isBossDefeat ? 1 : 0);
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const notes = isBossDefeat
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0]
        : [523.25, 659.25, 783.99, 1046.5, 1318.51];
      notes.forEach((freq, idx) => {
        const start = now + 0.06 + idx * 0.055;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(isBossDefeat ? 0.16 : 0.12, start + 0.014);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.48);
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(start);
        osc.stop(start + 0.52);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays an ominous crystalline wind-up resonance when the Frost Elemental telegraphs a boulder throw.
   */
  public playBossTelegraph(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(310, now + 0.45);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 680;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      if (this.echoDelayL) g.connect(this.echoDelayL);
      osc.start(now);
      osc.stop(now + 0.54);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays a booming glacial heave & ice-hurl whoosh when the Frost Elemental launches ice boulders.
   */
  public playBossThrow(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playWindWhooshBurst(0.9);
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.28);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.35);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays a dramatic crystal-armor shatter + resonant sub-boom when a crystal pillar strikes the Frost Elemental.
   */
  public playBossHit(remainingHp: number): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playBuffer('sfx_shield_break', 0.65, 0.72 + (3 - remainingHp) * 0.1);
    this.playCrystalChime('rare');
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const boom = ctx.createOscillator();
      const bg = ctx.createGain();
      boom.type = 'sine';
      boom.frequency.setValueAtTime(135, now);
      boom.frequency.exponentialRampToValueAtTime(42, now + 0.42);
      bg.gain.setValueAtTime(0.001, now);
      bg.gain.linearRampToValueAtTime(0.32, now + 0.015);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
      boom.connect(bg);
      bg.connect(this.masterGain);
      boom.start(now);
      boom.stop(now + 0.48);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays an epic multi-layered crystalline shatter explosion + triumphant chord on Frost Elemental defeat!
   */
  public playBossDefeat(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    this.playBuffer('sfx_shield_break', 0.75, 0.62);
    this.playCrystalChime('relic');
    this.playWindWhooshBurst(1.0);
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Deep seismic shatter drop
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(150, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.75);
      sg.gain.setValueAtTime(0.001, now);
      sg.gain.linearRampToValueAtTime(0.36, now + 0.02);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
      sub.connect(sg);
      sg.connect(this.masterGain);
      sub.start(now);
      sub.stop(now + 0.85);

      // Radiant portal-unlock chord
      const notes = [261.63, 392.0, 523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const start = now + 0.14 + idx * 0.06;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx < 2 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.16, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(start);
        osc.stop(start + 0.94);
      });
    } catch {
      // Ignore
    }
  }

  /**
   * Plays a cute, cheerful arctic husky pup yip/bark when mounting or summoning the companion.
   */
  public playHuskyBark(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Double playful yip with formant bandpass sweep
      [0, 0.14].forEach((offset, idx) => {
        const t0 = now + offset;
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        const base = idx === 0 ? 310 : 370;
        osc.frequency.setValueAtTime(base, t0);
        osc.frequency.exponentialRampToValueAtTime(base * 1.58, t0 + 0.045);
        osc.frequency.exponentialRampToValueAtTime(base * 0.88, t0 + 0.11);

        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(980 + idx * 160, t0);
        bp.Q.value = 3.2;

        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.22, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);

        osc.connect(bp);
        bp.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(t0);
        osc.stop(t0 + 0.13);
      });
    } catch {
      // Ignore audio scheduling errors
    }
  }

  /**
   * Plays a crunchy, crystalline glacial shatter SFX when the Husky smashes through an ice block!
   */
  public playIceSmash(): void {
    this.playBuffer('sfx_shield_break', 0.52, 1.16 + Math.random() * 0.16);
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      // Low crunch thump
      const sub = ctx.createOscillator();
      const sg = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(165, now);
      sub.frequency.exponentialRampToValueAtTime(48, now + 0.18);
      sg.gain.setValueAtTime(0.001, now);
      sg.gain.linearRampToValueAtTime(0.28, now + 0.012);
      sg.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      sub.connect(sg);
      sg.connect(this.masterGain);
      sub.start(now);
      sub.stop(now + 0.22);

      // Sparkling shattered ice shard tinkles
      const freqs = [1568, 2093, 2637, 3136];
      freqs.forEach((f, idx) => {
        const t0 = now + 0.02 + idx * 0.028;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f * (0.94 + Math.random() * 0.12), t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.11, t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(t0);
        osc.stop(t0 + 0.17);
      });
    } catch {
      // Ignore
    }
  }

  /**
   * Plays a deep icy crack & rumble when an Endless Blizzard ring fractures behind the penguin.
   */
  public playBlizzardCollapse(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.42);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(380, now);
      lp.frequency.exponentialRampToValueAtTime(95, now + 0.42);

      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.24, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.48);
    } catch {
      // Ignore
    }
  }

  /**
   * Smoothly fades in an ethereal, crystalline wind-chime ambient soundscape
   * whenever the dynamic day-night cycle brings the Aurora Borealis into the sky,
   * and gently fades it out as dawn approaches.
   */
  public updateAuroraWindChimes(auroraStrength: number, active: boolean, dt: number): void {
    const rawTarget = active ? Math.max(0, Math.min(1, (auroraStrength - 0.18) / 0.82)) : 0;
    const smoothRate = rawTarget > this.auroraChimeLevel ? 0.55 : 0.45;
    this.auroraChimeLevel += (rawTarget - this.auroraChimeLevel) * Math.min(1, dt * smoothRate);

    if (!this.windReady || !this.ctx || !this.auroraChimeBus || !this.auroraPadGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (this.muted || !this.unlocked || this.auroraChimeLevel < 0.01) {
      this.auroraChimeBus.gain.setTargetAtTime(0, now, 0.35);
      this.auroraPadGain.gain.setTargetAtTime(0, now, 0.45);
      return;
    }

    const level = this.auroraChimeLevel;
    this.auroraChimeBus.gain.setTargetAtTime(level * 0.72, now, 0.65);
    this.auroraPadGain.gain.setTargetAtTime(level * 0.018, now, 0.9);
    if (this.auroraPadOsc) {
      const shimmerHz = 587.33 + Math.sin(now * 0.42) * 3.2;
      this.auroraPadOsc.frequency.setTargetAtTime(shimmerHz, now, 0.25);
    }

    // Gently schedule airy crystalline wind-chime tones in a D Lydian / pentatonic halo
    this.auroraChimeTimer -= dt;
    if (this.auroraChimeTimer <= 0) {
      const baseInterval = 1.65 - level * 0.75; // ~0.9s..1.65s between delicate chimes
      this.auroraChimeTimer = Math.max(0.55, baseInterval + (Math.random() - 0.35) * 0.95);
      this.triggerAuroraChimeNote(level);
      // Occasional soft cascading double-chime breeze
      if (Math.random() < 0.32 * level) {
        window.setTimeout(() => {
          if (!this.muted && this.unlocked && this.auroraChimeLevel > 0.1) {
            this.triggerAuroraChimeNote(this.auroraChimeLevel * 0.78);
          }
        }, 190 + Math.floor(Math.random() * 160));
      }
    }
  }

  public getAuroraChimeLevel(): number {
    return this.auroraChimeLevel;
  }

  private triggerAuroraChimeNote(level: number): void {
    if (!this.ctx || !this.auroraChimeBus || this.muted || !this.unlocked) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Ethereal D Lydian / crystal wind-chime frequencies (D5..A6)
      const scaleHz = [587.33, 659.25, 739.99, 880.0, 987.77, 1108.73, 1174.66, 1318.51, 1479.98, 1760.0];
      let idx = Math.floor(Math.random() * scaleHz.length);
      if (idx === this.auroraLastNoteIdx) {
        idx = (idx + 2) % scaleHz.length;
      }
      this.auroraLastNoteIdx = idx;
      const baseHz = scaleHz[idx] * (0.996 + Math.random() * 0.008);
      const decay = 2.1 + Math.random() * 1.6;
      const peak = (0.045 + Math.random() * 0.03) * Math.max(0.25, level);

      // Pure crystal fundamental
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(baseHz, now);

      // Shimmering metallic wind-chime overtone partial (~2.756x tubular bell mode)
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(baseHz * 2.756, now);

      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.linearRampToValueAtTime(peak, now + 0.022);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(peak * 0.24, now + 0.012);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + decay * 0.45);

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(this.auroraChimeBus);
      g2.connect(this.auroraChimeBus);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + decay + 0.06);
      osc2.stop(now + decay * 0.48 + 0.04);
    } catch {
      // Ignore audio scheduling errors
    }
  }

  // ---- Cozy Ice Fishing SFX ----

  public playFishingCast(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.28);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.32);
    } catch {
      // Ignore
    }
  }

  public playFishingSplash(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      // Plop sine sweep
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.11);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      if (this.echoDelayL) g.connect(this.echoDelayL);
      osc.start(now);
      osc.stop(now + 0.18);
    } catch {
      // Ignore
    }
  }

  public playFishingNibble(isBite = false): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const notes = isBite ? [587.33, 880.0, 1174.66] : [440, 523.25];
      notes.forEach((f, i) => {
        const t0 = now + i * 0.05;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = isBite ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(isBite ? 0.19 : 0.09, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + (isBite ? 0.24 : 0.14));
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(t0);
        osc.stop(t0 + 0.26);
      });
    } catch {
      // Ignore
    }
  }

  public playFishingReelHit(perfect: boolean): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const freqs = perfect ? [783.99, 1046.5, 1567.98] : [659.25, 880.0];
      freqs.forEach((f, i) => {
        const t0 = now + i * 0.035;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(perfect ? 0.18 : 0.14, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(t0);
        osc.stop(t0 + 0.3);
      });
    } catch {
      // Ignore
    }
  }

  public playFishingCatch(rarity: 'common' | 'uncommon' | 'rare' | 'legendary'): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const chord =
        rarity === 'legendary'
          ? [587.33, 739.99, 880.0, 1108.73, 1174.66, 1479.98]
          : rarity === 'rare'
            ? [523.25, 659.25, 783.99, 1046.5, 1318.51]
            : [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((f, i) => {
        const t0 = now + i * 0.065;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i >= chord.length - 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.17, t0 + 0.018);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.65);
        osc.connect(g);
        g.connect(this.masterGain!);
        if (this.echoDelayL) g.connect(this.echoDelayL);
        osc.start(t0);
        osc.stop(t0 + 0.68);
      });
    } catch {
      // Ignore
    }
  }

  public playFishingEscape(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.25);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.14, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    } catch {
      // Ignore
    }
  }

  /**
   * Crisp DSLR-style camera shutter click for Photo Mode captures.
   */
  public playCameraShutter(): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.masterGain) return;
    try {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const dur = 0.09;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < ch.length; i++) {
        const t = i / ch.length;
        const env = (t < 0.22 ? Math.exp(-t * 28) : 0) + (t > 0.42 ? Math.exp(-(t - 0.42) * 32) * 0.7 : 0);
        ch[i] = (Math.random() * 2 - 1) * env;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1400;
      const g = ctx.createGain();
      g.gain.value = 0.34;
      src.connect(hp);
      hp.connect(g);
      g.connect(this.masterGain);
      src.start(now);
    } catch {
      // Ignore
    }
  }

  public playClick(): void {
    this.playBuffer('sfx_ui_click', 0.48);
  }

  public destroy(): void {
    if (this.visibilityListenerBound) {
      document.removeEventListener('visibilitychange', this.visibilityListenerBound);
      this.visibilityListenerBound = null;
    }
    if (this.bgmMazeAudio) {
      this.bgmMazeAudio.pause();
      this.bgmMazeAudio = null;
    }
    if (this.bgmSnowboardAudio) {
      this.bgmSnowboardAudio.pause();
      this.bgmSnowboardAudio = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
