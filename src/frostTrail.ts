import * as THREE from 'three';
import { TrailId } from './wardrobe';

const MAX_TRAIL_PARTICLES = 760;

const TRAIL_PALETTES: Record<TrailId, THREE.Color[]> = {
  frost_sparkles: [
    new THREE.Color(0x64f5ff), // icy cyan
    new THREE.Color(0xa6f4ff), // pale frost blue
    new THREE.Color(0xffffff), // pure crystal white
    new THREE.Color(0x82fff2), // shimmering frost mint
  ],
  aurora_ribbon: [
    new THREE.Color(0x22f7b8), // emerald aurora
    new THREE.Color(0x3ce8ff), // glacial cyan
    new THREE.Color(0x7c5cff), // polar violet
    new THREE.Color(0x9effec), // pale mint
  ],
  golden_stars: [
    new THREE.Color(0xffd64d), // solar gold
    new THREE.Color(0xfff099), // champagne starlight
    new THREE.Color(0xffa73b), // warm amber
    new THREE.Color(0xffffff), // star white
  ],
  rainbow_ice: [
    new THREE.Color(0xff5c9e), // frost pink
    new THREE.Color(0xffd24d), // sunny gold
    new THREE.Color(0x4cf7b8), // mint emerald
    new THREE.Color(0x4ce2ff), // crystal cyan
    new THREE.Color(0xa875ff), // ice violet
  ],
  blizzard_flame: [
    new THREE.Color(0xff6b35), // hot coral
    new THREE.Color(0xffba42), // flame gold
    new THREE.Color(0x3ce8ff), // electric azure
    new THREE.Color(0xffffff), // white core
  ],
  prismatic_dust: [
    new THREE.Color(0xffd452), // prism gold
    new THREE.Color(0xc47dff), // cavern amethyst
    new THREE.Color(0x6ef8ff), // glacial diamond
    new THREE.Color(0xfff8d4), // white starlight
  ],
  cavern_aurora: [
    new THREE.Color(0x29ffc6), // bioluminescent jade
    new THREE.Color(0x52d6ff), // glacier cyan
    new THREE.Color(0x92f8ff), // crystal mist
    new THREE.Color(0xfff1a8), // faint gold glint
  ],
  chrono_vortex: [
    new THREE.Color(0x28ffd4), // chrono emerald
    new THREE.Color(0xffd85a), // speedrun gold
    new THREE.Color(0x46e8ff), // electric cyan
    new THREE.Color(0xffffff), // crystal flash
  ],
  bubble_trail: [
    new THREE.Color(0x7ef8ff), // translucent aqua bubble
    new THREE.Color(0xc4fcff), // pearl frost sheen
    new THREE.Color(0x3ad6ff), // glacial lagoon blue
    new THREE.Color(0xb2ffe8), // seafoam mint highlight
  ],
  starlight_ripple: [
    new THREE.Color(0xa68cff), // celestial twilight violet
    new THREE.Color(0x64f0ff), // starlight cyan
    new THREE.Color(0xffe88c), // shimmering star gold
    new THREE.Color(0xffffff), // pure star core
  ],
};

const BOOST_PALETTE = [
  new THREE.Color(0xffe875), // bright solar gold
  new THREE.Color(0x6ef8ff), // electric cyan
  new THREE.Color(0xffffff), // crystal white
];

const CRYSTAL_DUST_PALETTE = [
  new THREE.Color(0xb8fbff), // diamond ice
  new THREE.Color(0x64f2ff), // glacial prism
  new THREE.Color(0xffffff), // pure starlight
  new THREE.Color(0x98ffe8), // aurora ice mist
  new THREE.Color(0xffe994), // subtle prismatic gold glint
];

/**
 * GPU-friendly 3D dazzling frosty particle trail & shimmering ice crystal dust system
 * using THREE.Points with a custom dual-mode GLSL ShaderMaterial:
 *  - kind 0: Luminous 4-point frost ribbon sparkle
 *  - kind 1: Rotating 6-point faceted hexagonal ice crystal dust with prismatic shimmer & swirl
 * Scales particle density cleanly with Graphics Quality (Ultra / High / Balanced).
 */
export class FrostTrailSystem {
  public readonly points: THREE.Points;

  private readonly positions = new Float32Array(MAX_TRAIL_PARTICLES * 3);
  private readonly colors = new Float32Array(MAX_TRAIL_PARTICLES * 3);
  private readonly sizes = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly alphas = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly phases = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly kinds = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly spins = new Float32Array(MAX_TRAIL_PARTICLES);

  private readonly vx = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly vy = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly vz = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly swirl = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly age = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly maxAge = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly baseSize = new Float32Array(MAX_TRAIL_PARTICLES);
  private readonly active = new Uint8Array(MAX_TRAIL_PARTICLES);

  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private cursor = 0;
  private emitAccumulator = 0;
  private dustAccumulator = 0;
  private elapsed = 0;
  private trailStyle: TrailId = 'frost_sparkles';
  private rainbowIdx = 0;
  private qualityMultiplier = 1.0;

  constructor() {
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('aPhase', new THREE.BufferAttribute(this.phases, 1));
    this.geometry.setAttribute('aKind', new THREE.BufferAttribute(this.kinds, 1));
    this.geometry.setAttribute('aSpin', new THREE.BufferAttribute(this.spins, 1));

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        attribute float aPhase;
        attribute float aKind;
        attribute float aSpin;

        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vAlpha;
        varying float vPhase;
        varying float vKind;
        varying float vSpin;

        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vPhase = aPhase;
          vKind = aKind;
          vSpin = aSpin;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPos.z);
          gl_PointSize = clamp(aSize * uPixelRatio * (350.0 / dist), 0.0, 56.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;

        varying vec3 vColor;
        varying float vAlpha;
        varying float vPhase;
        varying float vKind;
        varying float vSpin;

        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float r = length(uv);
          if (r > 0.5) discard;

          float ang = vSpin;
          float ca = cos(ang);
          float sa = sin(ang);
          vec2 ruv = vec2(uv.x * ca - uv.y * sa, uv.x * sa + uv.y * ca);

          float shape;
          vec3 col;

          if (vKind > 0.5) {
            // Shimmering 6-point faceted ice crystal dust / snowflake diamond
            float a = atan(ruv.y, ruv.x);
            float hexRays = pow(abs(cos(a * 3.0)), 10.0);
            float rayMask = exp(-r * 6.0) * hexRays * 1.15;
            float diamond = smoothstep(0.32, 0.04, abs(ruv.x) + abs(ruv.y));
            float halo = smoothstep(0.5, 0.08, r) * 0.42;
            shape = clamp(rayMask + diamond * 0.82 + halo, 0.0, 1.45);

            // Prismatic iridescent shimmer glint
            float shimmer = 0.55 + 0.45 * sin(uTime * 24.0 + vPhase * 2.3);
            vec3 prism = 0.5 + 0.5 * cos(vec3(0.0, 2.1, 4.2) + uTime * 3.5 + vPhase);
            col = mix(vColor, mix(vec3(1.0), prism, 0.35), clamp(diamond * 0.65 + rayMask * 0.45, 0.0, 0.9));
            float alpha = shape * vAlpha * shimmer;
            if (alpha <= 0.01) discard;
            gl_FragColor = vec4(col, alpha);
          } else {
            // 4-point glittering frost ribbon star + soft frosty glow
            float ax = abs(ruv.x);
            float ay = abs(ruv.y);
            float star = exp(-ax * 14.0) * exp(-ay * 3.6) + exp(-ay * 14.0) * exp(-ax * 3.6);
            float core = smoothstep(0.5, 0.0, r);
            shape = clamp(core * 0.58 + star * 0.92, 0.0, 1.4);

            float twinkle = 0.68 + 0.32 * sin(uTime * 19.0 + vPhase);
            float alpha = shape * vAlpha * twinkle;
            if (alpha <= 0.01) discard;

            col = mix(vColor, vec3(1.0), clamp(star * 0.58, 0.0, 0.88));
            gl_FragColor = vec4(col, alpha);
          }
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
  }

  public setQualityMultiplier(mult: number): void {
    this.qualityMultiplier = Math.max(0.35, Math.min(1.0, mult));
    this.material.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
  }

  public setTrailStyle(style: TrailId): void {
    this.trailStyle = TRAIL_PALETTES[style] ? style : 'frost_sparkles';
  }

  public getPrimaryColorHex(): number {
    const pal = TRAIL_PALETTES[this.trailStyle] ?? TRAIL_PALETTES.frost_sparkles;
    return pal[0].getHex();
  }

  public clear(): void {
    this.active.fill(0);
    this.alphas.fill(0);
    this.sizes.fill(0);
    this.emitAccumulator = 0;
    this.dustAccumulator = 0;
    (this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
  }

  private spawnOne(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    size: number,
    life: number,
    boosted: boolean,
    kind: 0 | 1 = 0,
    swirlAmp = 0,
    customColor?: THREE.Color
  ): void {
    const idx = this.cursor;
    const poolLimit = Math.max(240, Math.floor(MAX_TRAIL_PARTICLES * this.qualityMultiplier));
    this.cursor = (this.cursor + 1) % poolLimit;

    this.active[idx] = 1;
    this.age[idx] = 0;
    this.maxAge[idx] = life;
    this.baseSize[idx] = size;
    this.kinds[idx] = kind;
    this.swirl[idx] = swirlAmp;
    this.spins[idx] = Math.random() * Math.PI * 2;

    const i3 = idx * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;

    this.vx[idx] = vx;
    this.vy[idx] = vy;
    this.vz[idx] = vz;

    let col: THREE.Color;
    if (customColor) {
      col = customColor;
    } else if (kind === 1 && !boosted && this.trailStyle === 'frost_sparkles') {
      col = CRYSTAL_DUST_PALETTE[Math.floor(Math.random() * CRYSTAL_DUST_PALETTE.length)];
    } else if (boosted && this.trailStyle === 'frost_sparkles') {
      col = BOOST_PALETTE[Math.floor(Math.random() * BOOST_PALETTE.length)];
    } else {
      const palette = TRAIL_PALETTES[this.trailStyle] ?? TRAIL_PALETTES.frost_sparkles;
      if (this.trailStyle === 'rainbow_ice' || this.trailStyle === 'prismatic_dust') {
        col = palette[this.rainbowIdx % palette.length];
        this.rainbowIdx = (this.rainbowIdx + 1) % palette.length;
      } else {
        col = palette[Math.floor(Math.random() * palette.length)];
      }
    }

    this.colors[i3] = col.r;
    this.colors[i3 + 1] = col.g;
    this.colors[i3 + 2] = col.b;

    this.sizes[idx] = size;
    this.alphas[idx] = 0.96;
    this.phases[idx] = Math.random() * Math.PI * 2;
  }

  /**
   * Emits a dazzling frosty ribbon trail and swirling shimmering ice crystal dust
   * whenever the penguin slides fast or carves across the ice.
   */
  public emitSlidingTrail(
    dt: number,
    x: number,
    y: number,
    z: number,
    velX: number,
    velZ: number,
    speedNorm: number,
    driftIntensity: number,
    boosted: boolean
  ): void {
    if (speedNorm < 0.08 && driftIntensity < 0.15) return;

    const q = this.qualityMultiplier;
    const combined = Math.min(1.8, speedNorm * 1.05 + driftIntensity * 0.85);
    const rate = (26 + combined * 96) * (boosted ? 1.5 : 1.0) * q;
    this.emitAccumulator += rate * dt;

    const spd = Math.hypot(velX, velZ);
    const dirX = spd > 0.001 ? velX / spd : 0;
    const dirZ = spd > 0.001 ? velZ / spd : 1;
    const perpX = -dirZ;
    const perpZ = dirX;

    // 1. Dazzling dual-edge frosty ribbon trail
    let spawned = 0;
    const maxPerStep = Math.max(5, Math.round(14 * q));
    while (this.emitAccumulator >= 1 && spawned < maxPerStep) {
      this.emitAccumulator -= 1;
      spawned++;

      const side = (Math.random() - 0.5) * 2;
      const edgeSpread = 0.22 + driftIntensity * 0.34;
      const backOffset = 0.22 + Math.random() * 0.36;

      const px = x - dirX * backOffset + perpX * side * edgeSpread;
      const py = y + 0.05 + Math.random() * 0.24;
      const pz = z - dirZ * backOffset + perpZ * side * edgeSpread;

      const sprayOut = (0.32 + driftIntensity * 1.65) * side;
      const pvx = -dirX * (0.45 + speedNorm * 1.15) + perpX * sprayOut + (Math.random() - 0.5) * 0.3;
      const pvy = 0.42 + Math.random() * (0.85 + driftIntensity * 1.1);
      const pvz = -dirZ * (0.45 + speedNorm * 1.15) + perpZ * sprayOut + (Math.random() - 0.5) * 0.3;

      const size = (0.58 + Math.random() * 0.68) * (0.85 + combined * 0.48) * (boosted ? 1.28 : 1.0);
      const life = 0.5 + Math.random() * 0.44 + combined * 0.24;

      this.spawnOne(px, py, pz, pvx, pvy, pvz, size, life, boosted, 0, 0.35);
    }

    // 2. Shimmering ice crystal dust (swirling 6-point hexagonal crystal flakes on fast slides!)
    if (speedNorm > 0.28 || boosted || driftIntensity > 0.45) {
      const fastFactor = Math.max(0, (speedNorm - 0.24) / 0.76) + (boosted ? 0.6 : 0) + driftIntensity * 0.35;
      const dustRate = (16 + fastFactor * 52) * q;
      this.dustAccumulator += dustRate * dt;

      let dustSpawned = 0;
      const maxDust = Math.max(3, Math.round(9 * q));
      while (this.dustAccumulator >= 1 && dustSpawned < maxDust) {
        this.dustAccumulator -= 1;
        dustSpawned++;

        const side = (Math.random() - 0.5) * 2;
        const spread = 0.35 + Math.random() * 0.55;
        const back = 0.15 + Math.random() * 0.55;
        const px = x - dirX * back + perpX * side * spread;
        const py = y + 0.16 + Math.random() * 0.58;
        const pz = z - dirZ * back + perpZ * side * spread;

        const pvx = -dirX * (0.3 + speedNorm * 0.75) + perpX * side * (0.65 + Math.random() * 0.75);
        const pvy = 0.55 + Math.random() * 1.15;
        const pvz = -dirZ * (0.3 + speedNorm * 0.75) + perpZ * side * (0.65 + Math.random() * 0.75);

        const size = (0.78 + Math.random() * 0.76) * (boosted ? 1.24 : 1.0);
        const life = 0.75 + Math.random() * 0.62;
        const swirlAmp = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.4);

        this.spawnOne(px, py, pz, pvx, pvy, pvz, size, life, boosted, 1, swirlAmp);
      }
    }
  }

  /**
   * Emits an instant glittering frost burst (e.g. on ramp takeoff, tricks, or gem pickup).
   */
  public emitSparkleBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    boosted = false,
    spreadSpeed = 2.6
  ): void {
    const scaledCount = Math.max(4, Math.round(count * this.qualityMultiplier));
    for (let i = 0; i < scaledCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = spreadSpeed * (0.35 + Math.random() * 0.85);
      const isDust: 0 | 1 = i % 3 === 0 ? 1 : 0;
      this.spawnOne(
        x + (Math.random() - 0.5) * 0.3,
        y + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.3,
        Math.cos(a) * sp,
        0.9 + Math.random() * 2.2,
        Math.sin(a) * sp,
        (isDust ? 0.82 : 0.58) + Math.random() * 0.65,
        (isDust ? 0.72 : 0.48) + Math.random() * 0.42,
        boosted,
        isDust,
        isDust ? (Math.random() - 0.5) * 2.6 : 0
      );
    }
  }

  /**
   * Emits a radial explosion of shimmering 6-point ice crystal dust & glittering frost
   * sparkles around the landing spot whenever the penguin lands a trick!
   */
  public emitTrickLandingBurst(
    x: number,
    y: number,
    z: number,
    comboCount = 1,
    boosted = false
  ): void {
    const q = this.qualityMultiplier;
    const ringCount = Math.max(10, Math.round((18 + Math.min(4, comboCount) * 4) * q));
    const sparkleCount = Math.max(8, Math.round((16 + Math.min(4, comboCount) * 3) * q));

    // 1. Expanding radial ring of swirling shimmering ice crystal dust
    for (let i = 0; i < ringCount; i++) {
      const a = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
      const sp = 2.2 + Math.random() * 1.9 + Math.min(1.2, comboCount * 0.25);
      this.spawnOne(
        x + Math.cos(a) * 0.25,
        y + 0.14 + Math.random() * 0.22,
        z + Math.sin(a) * 0.25,
        Math.cos(a) * sp,
        0.95 + Math.random() * 1.45,
        Math.sin(a) * sp,
        0.95 + Math.random() * 0.75,
        0.82 + Math.random() * 0.52,
        boosted || comboCount >= 2,
        1,
        (i % 2 === 0 ? 1 : -1) * (1.8 + Math.random() * 1.2)
      );
    }

    // 2. High-energy upward fountain of bright frost sparkles
    for (let i = 0; i < sparkleCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.0 + Math.random() * 2.6;
      this.spawnOne(
        x + (Math.random() - 0.5) * 0.35,
        y + 0.12 + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.35,
        Math.cos(a) * sp,
        1.5 + Math.random() * 2.4,
        Math.sin(a) * sp,
        0.65 + Math.random() * 0.65,
        0.55 + Math.random() * 0.42,
        boosted || comboCount >= 2,
        0,
        0.6
      );
    }
  }

  /**
   * Advances all active trail & shimmering crystal dust particles.
   */
  public update(dt: number, worldShiftZ = 0): void {
    this.elapsed += dt;
    this.material.uniforms.uTime.value = this.elapsed;

    const drag = Math.exp(-2.0 * dt);
    const dustDrag = Math.exp(-1.35 * dt);
    for (let i = 0; i < MAX_TRAIL_PARTICLES; i++) {
      if (!this.active[i]) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.maxAge[i]) {
        this.active[i] = 0;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }

      const i3 = i * 3;
      const isDust = this.kinds[i] > 0.5;
      if (isDust) {
        // Gentle buoyant crystal dust with swirling vortex drift & slow spin
        this.vy[i] -= 1.05 * dt;
        this.vx[i] *= dustDrag;
        this.vz[i] *= dustDrag;
        const sw = this.swirl[i];
        const ph = this.phases[i] + this.elapsed * 3.8;
        this.positions[i3] += (this.vx[i] + Math.cos(ph) * sw * 0.32) * dt;
        this.positions[i3 + 1] = Math.max(0.06, this.positions[i3 + 1] + this.vy[i] * dt);
        this.positions[i3 + 2] += (this.vz[i] + Math.sin(ph) * sw * 0.32) * dt + worldShiftZ;
        this.spins[i] += sw * 1.15 * dt;
      } else {
        this.vy[i] -= 2.35 * dt;
        this.vx[i] *= drag;
        this.vz[i] *= drag;
        this.positions[i3] += this.vx[i] * dt;
        this.positions[i3 + 1] = Math.max(0.04, this.positions[i3 + 1] + this.vy[i] * dt);
        this.positions[i3 + 2] += this.vz[i] * dt + worldShiftZ;
        this.spins[i] += 1.2 * dt;
      }

      const t = this.age[i] / this.maxAge[i];
      const fadeIn = Math.min(1, t / 0.1);
      const fadeOut = 1 - t;
      this.alphas[i] = fadeIn * fadeOut * fadeOut * (isDust ? 0.92 : 0.96);
      this.sizes[i] = this.baseSize[i] * (isDust ? 0.45 + 0.65 * Math.sin(t * Math.PI) : 0.25 + 0.75 * fadeOut);
    }

    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aPhase') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aKind') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aSpin') as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
