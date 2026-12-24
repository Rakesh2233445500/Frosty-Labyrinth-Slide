import * as THREE from 'three';
import { DayNightPhase } from './types';

export interface DayNightPalette {
  phase: DayNightPhase;
  label: string;
  icon: string;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  keyPos: THREE.Vector3;
  rimColor: THREE.Color;
  rimIntensity: number;
  accentRimColor: THREE.Color;
  accentRimIntensity: number;
  iceFloorTint: THREE.Color;
  iceWallTint: THREE.Color;
  iceWallEmissive: THREE.Color;
  iceWallEmissiveIntensity: number;
  auroraStrength: number;
  starStrength: number;
  sunStrength: number;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  exposure: number;
}

const PHASE_PALETTES: DayNightPalette[] = [
  // 0: Crisp Alpine Dawn
  {
    phase: 'dawn',
    label: 'Alpine Dawn',
    icon: '🌅',
    zenith: new THREE.Color(0x1b3362),
    mid: new THREE.Color(0x526b9c),
    horizon: new THREE.Color(0xf09c7d),
    fog: new THREE.Color(0x283e62),
    fogDensity: 0.0072,
    hemiSky: new THREE.Color(0xffd6c2),
    hemiGround: new THREE.Color(0x1b3256),
    hemiIntensity: 1.24,
    keyColor: new THREE.Color(0xffe0be),
    keyIntensity: 2.35,
    keyPos: new THREE.Vector3(18, 17, 10),
    rimColor: new THREE.Color(0x7ae8ff),
    rimIntensity: 0.92,
    accentRimColor: new THREE.Color(0xff9fc2),
    accentRimIntensity: 0.72,
    iceFloorTint: new THREE.Color(0x6ebae8),
    iceWallTint: new THREE.Color(0x7ad6ff),
    iceWallEmissive: new THREE.Color(0x164a7c),
    iceWallEmissiveIntensity: 0.28,
    auroraStrength: 0.22,
    starStrength: 0.25,
    sunStrength: 0.78,
    sunColor: new THREE.Color(0xffb47a),
    sunDir: new THREE.Vector3(0.55, 0.22, -0.82).normalize(),
    exposure: 1.08,
  },
  // 1: Bright Glacial Day
  {
    phase: 'day',
    label: 'Glacial Day',
    icon: '☀️',
    zenith: new THREE.Color(0x1f6fc4),
    mid: new THREE.Color(0x57a9eb),
    horizon: new THREE.Color(0xbce8ff),
    fog: new THREE.Color(0x5da4d8),
    fogDensity: 0.0056,
    hemiSky: new THREE.Color(0xe6f8ff),
    hemiGround: new THREE.Color(0x285684),
    hemiIntensity: 1.48,
    keyColor: new THREE.Color(0xfffdf2),
    keyIntensity: 2.65,
    keyPos: new THREE.Vector3(12, 29, 12),
    rimColor: new THREE.Color(0x72eeff),
    rimIntensity: 0.78,
    accentRimColor: new THREE.Color(0xb4f4ff),
    accentRimIntensity: 0.65,
    iceFloorTint: new THREE.Color(0x72c8f4),
    iceWallTint: new THREE.Color(0x88e2ff),
    iceWallEmissive: new THREE.Color(0x125a94),
    iceWallEmissiveIntensity: 0.24,
    auroraStrength: 0.0,
    starStrength: 0.0,
    sunStrength: 1.0,
    sunColor: new THREE.Color(0xfff7dc),
    sunDir: new THREE.Vector3(0.28, 0.56, -0.78).normalize(),
    exposure: 1.04,
  },
  // 2: Golden Twilight
  {
    phase: 'twilight',
    label: 'Golden Twilight',
    icon: '🌇',
    zenith: new THREE.Color(0x141c48),
    mid: new THREE.Color(0x4b336e),
    horizon: new THREE.Color(0xe67c5c),
    fog: new THREE.Color(0x23224a),
    fogDensity: 0.0076,
    hemiSky: new THREE.Color(0xffb48a),
    hemiGround: new THREE.Color(0x142246),
    hemiIntensity: 1.15,
    keyColor: new THREE.Color(0xffbd82),
    keyIntensity: 2.15,
    keyPos: new THREE.Vector3(-17, 16, 12),
    rimColor: new THREE.Color(0x36f8d4),
    rimIntensity: 1.15,
    accentRimColor: new THREE.Color(0xb874ff),
    accentRimIntensity: 0.85,
    iceFloorTint: new THREE.Color(0x5da4dc),
    iceWallTint: new THREE.Color(0x6ec2f8),
    iceWallEmissive: new THREE.Color(0x163870),
    iceWallEmissiveIntensity: 0.34,
    auroraStrength: 0.62,
    starStrength: 0.58,
    sunStrength: 0.68,
    sunColor: new THREE.Color(0xff8e4a),
    sunDir: new THREE.Vector3(-0.62, 0.16, -0.76).normalize(),
    exposure: 1.06,
  },
  // 3: Deep Starry Night with Shimmering Aurora Borealis
  {
    phase: 'night',
    label: 'Aurora Night',
    icon: '🌌',
    zenith: new THREE.Color(0x030c1e),
    mid: new THREE.Color(0x071d3d),
    horizon: new THREE.Color(0x0e3d5e),
    fog: new THREE.Color(0x05152c),
    fogDensity: 0.0080,
    hemiSky: new THREE.Color(0x9be8ff),
    hemiGround: new THREE.Color(0x091e3c),
    hemiIntensity: 1.12,
    keyColor: new THREE.Color(0xdcf6ff),
    keyIntensity: 2.15,
    keyPos: new THREE.Vector3(13, 26, 11),
    rimColor: new THREE.Color(0x2effc8),
    rimIntensity: 1.42,
    accentRimColor: new THREE.Color(0x8a6eff),
    accentRimIntensity: 0.94,
    iceFloorTint: new THREE.Color(0x4ba8dc),
    iceWallTint: new THREE.Color(0x56c8f8),
    iceWallEmissive: new THREE.Color(0x0a4878),
    iceWallEmissiveIntensity: 0.38,
    auroraStrength: 1.0,
    starStrength: 1.0,
    sunStrength: 0.0,
    sunColor: new THREE.Color(0x9ae8ff),
    sunDir: new THREE.Vector3(0.0, 0.25, -0.96).normalize(),
    exposure: 1.08,
  },
];

export interface BlendedDayNightState {
  /** Continuous cycle position in [0, 4): 0=dawn, 1=day, 2=twilight, 3=night */
  cyclePos: number;
  phase: DayNightPhase;
  label: string;
  icon: string;
  zenith: THREE.Color;
  mid: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  fogDensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  keyColor: THREE.Color;
  keyIntensity: number;
  keyPos: THREE.Vector3;
  rimColor: THREE.Color;
  rimIntensity: number;
  accentRimColor: THREE.Color;
  accentRimIntensity: number;
  iceFloorTint: THREE.Color;
  iceWallTint: THREE.Color;
  iceWallEmissive: THREE.Color;
  iceWallEmissiveIntensity: number;
  auroraStrength: number;
  starStrength: number;
  sunStrength: number;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  exposure: number;
}

export function phaseToCyclePos(phase: DayNightPhase): number {
  switch (phase) {
    case 'dawn':
      return 0;
    case 'day':
      return 1;
    case 'twilight':
      return 2;
    case 'night':
      return 3;
  }
}

export function levelToBaseCyclePos(levelId: number): number {
  // Smoothly progress through Dawn -> Day -> Twilight -> Aurora Night across levels!
  // Level 1 starts at Crisp Alpine Dawn, Level 2 Bright Glacial Day, Level 3 Golden Twilight, Level 4 Aurora Night...
  const idx = Math.max(0, levelId - 1);
  return idx % 4;
}

export function createBlendedDayNightState(): BlendedDayNightState {
  const base = PHASE_PALETTES[3];
  return {
    cyclePos: 3,
    phase: base.phase,
    label: base.label,
    icon: base.icon,
    zenith: base.zenith.clone(),
    mid: base.mid.clone(),
    horizon: base.horizon.clone(),
    fog: base.fog.clone(),
    fogDensity: base.fogDensity,
    hemiSky: base.hemiSky.clone(),
    hemiGround: base.hemiGround.clone(),
    hemiIntensity: base.hemiIntensity,
    keyColor: base.keyColor.clone(),
    keyIntensity: base.keyIntensity,
    keyPos: base.keyPos.clone(),
    rimColor: base.rimColor.clone(),
    rimIntensity: base.rimIntensity,
    accentRimColor: base.accentRimColor.clone(),
    accentRimIntensity: base.accentRimIntensity,
    iceFloorTint: base.iceFloorTint.clone(),
    iceWallTint: base.iceWallTint.clone(),
    iceWallEmissive: base.iceWallEmissive.clone(),
    iceWallEmissiveIntensity: base.iceWallEmissiveIntensity,
    auroraStrength: base.auroraStrength,
    starStrength: base.starStrength,
    sunStrength: base.sunStrength,
    sunColor: base.sunColor.clone(),
    sunDir: base.sunDir.clone(),
    exposure: base.exposure,
  };
}

/**
 * Evaluates the smoothly interpolated day-night palette at `cyclePos` in [0, 4)
 * directly into `out` with zero per-frame allocations.
 */
export function evaluateDayNightCycle(cyclePos: number, out: BlendedDayNightState): BlendedDayNightState {
  const wrapped = ((cyclePos % 4) + 4) % 4;
  const idxA = Math.floor(wrapped) % 4;
  const idxB = (idxA + 1) % 4;
  const rawT = wrapped - Math.floor(wrapped);
  // Smoothstep for organic horizon transitions
  const t = rawT * rawT * (3 - 2 * rawT);

  const a = PHASE_PALETTES[idxA];
  const b = PHASE_PALETTES[idxB];
  const dom = rawT < 0.5 ? a : b;

  out.cyclePos = wrapped;
  out.phase = dom.phase;
  out.label = dom.label;
  out.icon = dom.icon;

  out.zenith.copy(a.zenith).lerp(b.zenith, t);
  out.mid.copy(a.mid).lerp(b.mid, t);
  out.horizon.copy(a.horizon).lerp(b.horizon, t);
  out.fog.copy(a.fog).lerp(b.fog, t);
  out.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);

  out.hemiSky.copy(a.hemiSky).lerp(b.hemiSky, t);
  out.hemiGround.copy(a.hemiGround).lerp(b.hemiGround, t);
  out.hemiIntensity = THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, t);

  out.keyColor.copy(a.keyColor).lerp(b.keyColor, t);
  out.keyIntensity = THREE.MathUtils.lerp(a.keyIntensity, b.keyIntensity, t);
  out.keyPos.copy(a.keyPos).lerp(b.keyPos, t);

  out.rimColor.copy(a.rimColor).lerp(b.rimColor, t);
  out.rimIntensity = THREE.MathUtils.lerp(a.rimIntensity, b.rimIntensity, t);

  out.accentRimColor.copy(a.accentRimColor).lerp(b.accentRimColor, t);
  out.accentRimIntensity = THREE.MathUtils.lerp(a.accentRimIntensity, b.accentRimIntensity, t);

  out.iceFloorTint.copy(a.iceFloorTint).lerp(b.iceFloorTint, t);
  out.iceWallTint.copy(a.iceWallTint).lerp(b.iceWallTint, t);
  out.iceWallEmissive.copy(a.iceWallEmissive).lerp(b.iceWallEmissive, t);
  out.iceWallEmissiveIntensity = THREE.MathUtils.lerp(
    a.iceWallEmissiveIntensity,
    b.iceWallEmissiveIntensity,
    t
  );

  out.auroraStrength = THREE.MathUtils.lerp(a.auroraStrength, b.auroraStrength, t);
  out.starStrength = THREE.MathUtils.lerp(a.starStrength, b.starStrength, t);
  out.sunStrength = THREE.MathUtils.lerp(a.sunStrength, b.sunStrength, t);
  out.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
  out.sunDir.copy(a.sunDir).lerp(b.sunDir, t).normalize();
  out.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, t);

  return out;
}
