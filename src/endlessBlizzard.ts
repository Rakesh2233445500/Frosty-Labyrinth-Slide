import { compileLevel, MAZE_UNIT_RADIUS, mulberry32 } from './levels';
import {
  AbyssHoleDef,
  BreakableIceBlockDef,
  CompiledLevel,
  GemDef,
  IceRampDef,
  LevelDef,
  PowerUpDef,
  RadialWallDef,
  RingDef,
  SpikeHazardDef,
} from './types';

export const BLIZZARD_RING_RADII = [74, 146, 222, MAZE_UNIT_RADIUS]; // 4 concentric rings (3 lanes + center vortex)
export const BLIZZARD_LANE_CENTERS = [110, 184, 261]; // Inner -> Outer lane centers

export interface EndlessBlizzardState {
  active: boolean;
  seed: number;
  sector: number;
  ringsCleared: number;
  distanceMeters: number;
  /** Current collapsing outer abyss radius in canonical units (shrinks from 320 inward!) */
  collapseRadius: number;
  /** Rate at which the outer ring collapses inward (canonical units / sec) */
  collapseSpeed: number;
  /** 0..1 escalating blizzard storm intensity */
  blizzardIntensity: number;
  /** Highest ring index (0=outer, 1=mid, 2=inner) the penguin has crossed in the current sector */
  deepestLaneReached: number;
  /** Elapsed survival time in seconds */
  elapsedSec: number;
  /** Total breakable ice blocks smashed during this run */
  blocksSmashed: number;
  /** Current danger 0..1 when the collapsing blizzard rim is close behind the penguin */
  collapseDanger: number;
}

export function createInitialBlizzardState(seed?: number): EndlessBlizzardState {
  return {
    active: true,
    seed: seed ?? ((Date.now() & 0xffffff) ^ 0x51a7e9),
    sector: 1,
    ringsCleared: 0,
    distanceMeters: 0,
    collapseRadius: MAZE_UNIT_RADIUS + 18,
    collapseSpeed: 10.5,
    blizzardIntensity: 0.38,
    deepestLaneReached: 2, // starts in outer lane (index 2, r=261)
    elapsedSec: 0,
    blocksSmashed: 0,
    collapseDanger: 0,
  };
}

/**
 * Generates an endless blizzard labyrinth sector with:
 * - Guaranteed solvable inward path across 3 concentric rings to the Vortex Gate
 * - Breakable glacial ice blocks (smashable by the Husky Companion!)
 * - Periodic Husky Companion pickups, Ice Shields, Speed Boosts, Gems, Ramps & Hazards
 * - Escalating density and narrower gaps as sector number climbs
 */
export function generateEndlessBlizzardSector(seed: number, sector: number): CompiledLevel {
  const rng = mulberry32((seed ^ (sector * 2654435761)) >>> 0);
  const diff = Math.min(1, (sector - 1) * 0.11);

  const rings: RingDef[] = [];
  const radials: RadialWallDef[] = [];
  const holes: AbyssHoleDef[] = [];
  const ramps: IceRampDef[] = [];
  const spikes: SpikeHazardDef[] = [];
  const gems: GemDef[] = [];
  const powerUps: PowerUpDef[] = [];
  const breakableBlocks: BreakableIceBlockDef[] = [];

  // Choose guaranteed inward gap angles for each of the 3 inner rings
  const gapAngles: number[] = [];
  let prevAngle = -90;
  for (let rIdx = 2; rIdx >= 0; rIdx--) {
    const stepDeg = (rng() < 0.5 ? 1 : -1) * (65 + rng() * 95);
    prevAngle = ((prevAngle + stepDeg + 180) % 360) - 180;
    gapAngles[rIdx] = prevAngle;
  }

  for (let i = 0; i < BLIZZARD_RING_RADII.length; i++) {
    const r = BLIZZARD_RING_RADII[i];
    if (i === BLIZZARD_RING_RADII.length - 1) {
      rings.push({ radius: r, gaps: [] });
    } else {
      const baseWidth = i === 0 ? 68 : i === 1 ? 54 : 48;
      const widthDeg = Math.max(36, Math.round(baseWidth - diff * 10));
      const gaps = [{ centerDeg: Math.round(gapAngles[i]), widthDeg }];
      // Add a secondary shortcut gap on outer/mid rings occasionally (guarded by a breakable ice block!)
      if (i >= 1 && (sector % 2 === 1 || rng() < 0.65)) {
        const altDeg = ((gapAngles[i] + 150 + rng() * 60 + 180) % 360) - 180;
        gaps.push({ centerDeg: Math.round(altDeg), widthDeg: Math.max(34, widthDeg - 4) });
      }
      rings.push({ radius: r, gaps });
    }
  }

  // Place radial divider walls in each lane, avoiding start (-90 deg) and primary gap centers
  const laneBounds: [number, number][] = [
    [BLIZZARD_RING_RADII[0], BLIZZARD_RING_RADII[1]],
    [BLIZZARD_RING_RADII[1], BLIZZARD_RING_RADII[2]],
    [BLIZZARD_RING_RADII[2], BLIZZARD_RING_RADII[3]],
  ];

  const isNearAngle = (a: number, b: number, tol: number): boolean => {
    let d = Math.abs(a - b) % 360;
    if (d > 180) d = 360 - d;
    return d < tol;
  };

  for (let lane = 0; lane < 3; lane++) {
    const [rIn, rOut] = laneBounds[lane];
    const wallCount = lane === 2 ? 2 + (diff > 0.4 ? 1 : 0) : lane === 1 ? 2 : 1 + (diff > 0.5 ? 1 : 0);
    const placed: number[] = [];

    for (let w = 0; w < wallCount; w++) {
      for (let tries = 0; tries < 14; tries++) {
        const ang = Math.round(rng() * 360 - 180);
        if (lane === 2 && isNearAngle(ang, -90, 38)) continue;
        if (isNearAngle(ang, gapAngles[lane], 28)) continue;
        if (lane > 0 && isNearAngle(ang, gapAngles[lane - 1], 24)) continue;
        if (placed.some((p) => isNearAngle(ang, p, 48))) continue;
        placed.push(ang);
        radials.push({ angleDeg: ang, rInner: rIn, rOuter: rOut });
        break;
      }
    }

    // Place 1-2 Breakable Glacial Ice Blocks in each lane (Husky can smash straight through for shortcuts & points!)
    const blockCount = lane === 2 ? 2 : 1;
    for (let b = 0; b < blockCount; b++) {
      for (let tries = 0; tries < 14; tries++) {
        const ang = Math.round(rng() * 360 - 180);
        if (lane === 2 && isNearAngle(ang, -90, 34)) continue;
        if (placed.some((p) => isNearAngle(ang, p, 26))) continue;
        if (breakableBlocks.some((bb) => bb.rInner === rIn && isNearAngle(ang, bb.angleDeg, 38))) continue;
        breakableBlocks.push({
          kind: 'radial',
          angleDeg: ang,
          rInner: rIn,
          rOuter: rOut,
        });
        break;
      }
    }
  }

  // Place Abyss Holes (escalating with sector, never blocking start or gaps)
  const holeCount = Math.min(7, 2 + Math.floor(sector * 0.75));
  for (let h = 0; h < holeCount; h++) {
    const lane = h % 3;
    const laneR = BLIZZARD_LANE_CENTERS[lane];
    for (let tries = 0; tries < 14; tries++) {
      const ang = Math.round(rng() * 360 - 180);
      if (lane === 2 && isNearAngle(ang, -90, 42)) continue;
      if (isNearAngle(ang, gapAngles[lane], 26)) continue;
      if (radials.some((rw) => rw.rInner === laneBounds[lane][0] && isNearAngle(ang, rw.angleDeg, 22))) continue;
      if (holes.some((eh) => eh.radius === laneR && isNearAngle(ang, eh.angleDeg, 36))) continue;
      holes.push({ radius: laneR, angleDeg: ang, holeRadius: 17 });
      break;
    }
  }

  // Place 1-2 patrolling crystal spikes on sector 2+
  if (sector >= 2) {
    const spikeCount = Math.min(3, Math.floor(sector / 2));
    for (let s = 0; s < spikeCount; s++) {
      const lane = (s + 1) % 3;
      const laneR = BLIZZARD_LANE_CENTERS[lane];
      const ang = Math.round(rng() * 360 - 180);
      if (!(lane === 2 && isNearAngle(ang, -90, 45))) {
        spikes.push({
          radius: laneR,
          angleDeg: ang,
          moveArcDeg: 10 + Math.round(diff * 8),
          speed: 1.7 + diff * 0.9,
        });
      }
    }
  }

  // Place 2 Ice Launch Ramps for aerial vaults over collapsing fissures/holes
  ramps.push({ radius: BLIZZARD_LANE_CENTERS[2], angleDeg: Math.round(-25 + rng() * 50) });
  ramps.push({ radius: BLIZZARD_LANE_CENTERS[1], angleDeg: Math.round(120 + rng() * 60) });

  // Place 6 Ice Gems around the 3 lanes
  for (let g = 0; g < 6; g++) {
    const lane = g % 3;
    const laneR = BLIZZARD_LANE_CENTERS[lane];
    const ang = Math.round(((g * 62 + sector * 37) % 360) - 180);
    if (!holes.some((h) => h.radius === laneR && isNearAngle(ang, h.angleDeg, 20))) {
      gems.push({ radius: laneR, angleDeg: ang });
    }
  }

  // Periodic Companion (Husky!) & Power-Up spawns:
  // Always spawn a Husky pickup on Sector 1 and every 2nd sector, plus Speed & Shield!
  if (sector === 1 || sector % 2 === 1) {
    powerUps.push({
      radius: BLIZZARD_LANE_CENTERS[2],
      angleDeg: -50,
      type: 'husky',
    });
  }
  powerUps.push({
    radius: BLIZZARD_LANE_CENTERS[1],
    angleDeg: Math.round(((gapAngles[1] + 55 + 180) % 360) - 180),
    type: sector % 2 === 0 ? 'shield' : 'speed',
  });
  powerUps.push({
    radius: BLIZZARD_LANE_CENTERS[0],
    angleDeg: Math.round(((gapAngles[0] - 65 + 180) % 360) - 180),
    type: sector % 2 === 0 ? 'speed' : 'shield',
  });

  const def: LevelDef = {
    id: 1000 + sector,
    chapter: 'Endless Blizzard',
    name: `Blizzard Sector ${sector}`,
    subtitle: 'Outrun the collapsing ice rings before the storm swallows the labyrinth!',
    initialAngleDeg: 0,
    rings,
    radials,
    start: { radius: BLIZZARD_LANE_CENTERS[2], angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes,
    ramps,
    spikes,
    gems,
    powerUps,
    breakableBlocks,
  };

  return compileLevel(def);
}

/**
 * Computes the escalating collapse speed & blizzard storm intensity for a given sector.
 */
export function getBlizzardSectorPacing(sector: number): {
  collapseSpeed: number;
  blizzardIntensity: number;
  startCollapseRadius: number;
} {
  const s = Math.max(1, sector);
  return {
    collapseSpeed: Math.min(24.0, 9.5 + (s - 1) * 1.45),
    blizzardIntensity: Math.min(1.0, 0.36 + (s - 1) * 0.11),
    startCollapseRadius: MAZE_UNIT_RADIUS + 20,
  };
}
