import {
  AbyssHoleDef,
  ArcSegment,
  CaveOutfitReward,
  CompiledChasm,
  CompiledCrystalSwitch,
  CompiledLevel,
  CompiledMovableBarrier,
  CompiledOutfitRelic,
  CompiledPowerUp,
  CompiledRamp,
  CompiledRareGem,
  CompiledRotatingPlatform,
  CompiledSecretCave,
  CompiledSpike,
  CompiledSwitchGate,
  CompiledTimeCrystal,
  CompiledTimedBarrier,
  CompiledWindGustZone,
  GemDef,
  IceRampDef,
  LevelDef,
  PowerUpDef,
  RadialSegment,
  RadialWallDef,
  RareGemDef,
  RingDef,
  RingGap,
  SecretCaveDef,
  SpikeHazardDef,
  TimeCrystalDef,
  TimedBarrierDef,
} from './types';

export const MAZE_UNIT_RADIUS = 300;
export const PENGUIN_RADIUS = 15;
export const WALL_HALF_THICK = 6;
export const PORTAL_RADIUS = 28;
export const SECRET_CAVE_DEFAULT_OUTER_RADIUS = 372;
export const SECRET_CAVE_DEFAULT_WIDTH_DEG = 23;

const DEG2RAD = Math.PI / 180;

/**
 * Campaign levels that contain a hidden Secret Bonus Ice Cave behind a movable glacial wall.
 */
export const SECRET_CAVE_REWARDS_BY_LEVEL: Record<
  number,
  { rareGems: RareGemDef[]; outfitReward?: CaveOutfitReward }
> = {
  3: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 5 }],
    outfitReward: { category: 'hat', itemId: 'crystal_tiara', label: 'Crystal Tiara' },
  },
  7: {
    rareGems: [
      { radius: 338, angleOffsetDeg: -5.4, value: 5 },
      { radius: 346, angleOffsetDeg: 5.4, value: 10 },
    ],
  },
  12: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 5 }],
    outfitReward: { category: 'scarf', itemId: 'glacier_velvet', label: 'Glacier Velvet' },
  },
  18: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 5 }],
    outfitReward: { category: 'trail', itemId: 'prismatic_dust', label: 'Prismatic Dust' },
  },
  25: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 10 }],
    outfitReward: { category: 'hat', itemId: 'aurora_antlers', label: 'Aurora Antlers' },
  },
  33: {
    rareGems: [
      { radius: 338, angleOffsetDeg: -5.5, value: 10 },
      { radius: 346, angleOffsetDeg: 5.5, value: 10 },
    ],
  },
  41: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 10 }],
    outfitReward: { category: 'scarf', itemId: 'starlight_shawl', label: 'Starlight Shawl' },
  },
  49: {
    rareGems: [{ radius: 342, angleOffsetDeg: -5.2, value: 10 }],
    outfitReward: { category: 'trail', itemId: 'cavern_aurora', label: 'Cavern Aurora' },
  },
  54: {
    rareGems: [
      { radius: 338, angleOffsetDeg: -5.5, value: 10 },
      { radius: 346, angleOffsetDeg: 5.5, value: 10 },
    ],
  },
};

function normRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r;
}

/**
 * Splits a full 360-degree ring into solid arc segments outside the specified gaps.
 */
function buildRingArcs(radius: number, gaps: { centerDeg: number; widthDeg: number }[]): ArcSegment[] {
  if (gaps.length === 0) {
    return [{ radius, startRad: 0, endRad: Math.PI * 2 }];
  }

  const intervals: [number, number][] = [];
  for (const g of gaps) {
    const half = g.widthDeg * 0.5 * DEG2RAD;
    const c = normRad(g.centerDeg * DEG2RAD);
    const s = c - half;
    const e = c + half;
    if (s < 0) {
      intervals.push([s + Math.PI * 2, Math.PI * 2]);
      intervals.push([0, e]);
    } else if (e > Math.PI * 2) {
      intervals.push([s, Math.PI * 2]);
      intervals.push([0, e - Math.PI * 2]);
    } else {
      intervals.push([s, e]);
    }
  }

  intervals.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const iv of intervals) {
    if (merged.length === 0 || iv[0] > merged[merged.length - 1][1]) {
      merged.push([iv[0], iv[1]]);
    } else {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], iv[1]);
    }
  }

  const arcs: ArcSegment[] = [];
  let cursor = 0;
  for (const [gs, ge] of merged) {
    if (gs - cursor > 0.01) {
      arcs.push({ radius, startRad: cursor, endRad: gs });
    }
    cursor = ge;
  }
  if (Math.PI * 2 - cursor > 0.01) {
    arcs.push({ radius, startRad: cursor, endRad: Math.PI * 2 });
  }

  if (arcs.length >= 2 && arcs[0].startRad === 0 && Math.abs(arcs[arcs.length - 1].endRad - Math.PI * 2) < 0.001) {
    const last = arcs.pop()!;
    arcs[0] = {
      radius,
      startRad: last.startRad,
      endRad: arcs[0].endRad + Math.PI * 2,
    };
  }

  return arcs;
}

export function polarToXY(radius: number, angleDeg: number): { x: number; y: number } {
  const rad = angleDeg * DEG2RAD;
  return { x: Math.cos(rad) * radius, y: Math.sin(rad) * radius };
}

export function compileLevel(def: LevelDef): CompiledLevel {
  const caveDefs = def.secretCaves ?? [];
  const caveGaps: RingGap[] = caveDefs.map((c) => ({
    centerDeg: c.angleDeg,
    widthDeg: c.widthDeg ?? SECRET_CAVE_DEFAULT_WIDTH_DEG,
  }));

  const arcs: ArcSegment[] = [];
  for (const ring of def.rings) {
    const gaps =
      Math.abs(ring.radius - MAZE_UNIT_RADIUS) < 0.5 && caveGaps.length > 0
        ? [...ring.gaps, ...caveGaps]
        : ring.gaps;
    arcs.push(...buildRingArcs(ring.radius, gaps));
  }

  const radials: RadialSegment[] = def.radials.map((rw) => {
    const angleRad = rw.angleDeg * DEG2RAD;
    const c = Math.cos(angleRad);
    const s = Math.sin(angleRad);
    return {
      angleRad,
      rInner: rw.rInner,
      rOuter: rw.rOuter,
      x1: c * rw.rInner,
      y1: s * rw.rInner,
      x2: c * rw.rOuter,
      y2: s * rw.rOuter,
    };
  });

  // Compile Secret Bonus Ice Caves (back arc + side walls + movable glacial gate + rare treasures)
  const secretCaves: CompiledSecretCave[] = caveDefs.map((c) => {
    const widthDeg = c.widthDeg ?? SECRET_CAVE_DEFAULT_WIDTH_DEG;
    const outerRadius = c.outerRadius ?? SECRET_CAVE_DEFAULT_OUTER_RADIUS;
    const innerRadius = MAZE_UNIT_RADIUS;
    const spanRad = widthDeg * DEG2RAD;
    const angleRad = normRad(c.angleDeg * DEG2RAD);
    const startRad = normRad((c.angleDeg - widthDeg * 0.5) * DEG2RAD);
    const endRad = startRad + spanRad;

    // Back enclosing arc wall of the secret cave pocket
    arcs.push({
      radius: outerRadius,
      startRad,
      endRad,
    });

    // Two radial side walls connecting the outer ring (r=300) to the cave back wall (r=outerRadius)
    for (const sideAngle of [startRad, normRad(endRad)]) {
      const cs = Math.cos(sideAngle);
      const sn = Math.sin(sideAngle);
      radials.push({
        angleRad: sideAngle,
        rInner: innerRadius,
        rOuter: outerRadius,
        x1: cs * innerRadius,
        y1: sn * innerRadius,
        x2: cs * outerRadius,
        y2: sn * outerRadius,
      });
    }

    const rareGems: CompiledRareGem[] = c.rareGems.map((rg) => {
      const p = polarToXY(rg.radius, c.angleDeg + rg.angleOffsetDeg);
      return { x: p.x, y: p.y, value: rg.value, collected: false };
    });

    let outfitRelic: CompiledOutfitRelic | null = null;
    if (c.outfitReward) {
      const op = polarToXY(344, c.angleDeg + 5.2);
      outfitRelic = {
        x: op.x,
        y: op.y,
        category: c.outfitReward.category,
        itemId: c.outfitReward.itemId,
        label: c.outfitReward.label,
        collected: false,
      };
    }

    const gateCenter = polarToXY(innerRadius, c.angleDeg);
    return {
      angleRad,
      startRad,
      endRad,
      innerRadius,
      outerRadius,
      gateX: gateCenter.x,
      gateY: gateCenter.y,
      gateArc: { radius: innerRadius, startRad, endRad },
      opened: false,
      openAnim: 0,
      lingerTimer: 0,
      rareGems,
      outfitRelic,
    };
  });

  const holes = def.holes.map((h) => {
    const p = polarToXY(h.radius, h.angleDeg);
    return { x: p.x, y: p.y, r: h.holeRadius };
  });

  const gems = def.gems.map((g) => {
    const p = polarToXY(g.radius, g.angleDeg);
    return { x: p.x, y: p.y, collected: false };
  });

  const ramps: CompiledRamp[] = (def.ramps ?? []).map((rm) => {
    const p = polarToXY(rm.radius, rm.angleDeg);
    return {
      x: p.x,
      y: p.y,
      angleRad: rm.angleDeg * DEG2RAD,
      boostPower: rm.boostPower ?? 1.0,
      cooldown: 0,
    };
  });

  const spikes: CompiledSpike[] = (def.spikes ?? []).map((sp, idx) => {
    const baseAngleRad = sp.angleDeg * DEG2RAD;
    return {
      baseRadius: sp.radius,
      baseAngleRad,
      moveArcRad: (sp.moveArcDeg ?? 12) * DEG2RAD,
      speed: sp.speed ?? 1.85,
      phase: idx * 1.7,
      x: Math.cos(baseAngleRad) * sp.radius,
      y: Math.sin(baseAngleRad) * sp.radius,
      r: 14,
    };
  });

  const powerUps: CompiledPowerUp[] = (def.powerUps ?? []).map((pu) => {
    const p = polarToXY(pu.radius, pu.angleDeg);
    return { x: p.x, y: p.y, type: pu.type, collected: false };
  });

  const breakableBlocks = (def.breakableBlocks ?? []).map((bb) => {
    const angleRad = bb.angleDeg * DEG2RAD;
    const cs = Math.cos(angleRad);
    const sn = Math.sin(angleRad);
    const midR = (bb.rInner + bb.rOuter) * 0.5;
    return {
      angleRad,
      rInner: bb.rInner,
      rOuter: bb.rOuter,
      x1: cs * bb.rInner,
      y1: sn * bb.rInner,
      x2: cs * bb.rOuter,
      y2: sn * bb.rOuter,
      cx: cs * midR,
      cy: sn * midR,
      broken: false,
    };
  });

  const crystalSwitches: CompiledCrystalSwitch[] = (def.crystalSwitches ?? []).map((sw) => {
    const p = polarToXY(sw.radius, sw.angleDeg);
    return { id: sw.id, x: p.x, y: p.y, color: sw.color, activated: false };
  });

  const compileGateOrBarrierGeom = (item: {
    kind: 'arc' | 'radial';
    radius?: number;
    centerDeg?: number;
    widthDeg?: number;
    angleDeg?: number;
    rInner?: number;
    rOuter?: number;
  }): { arc?: ArcSegment; radial?: RadialSegment } => {
    if (item.kind === 'arc') {
      const r = item.radius ?? 156;
      const wDeg = item.widthDeg ?? 44;
      const cDeg = item.centerDeg ?? 0;
      const startRad = normRad((cDeg - wDeg * 0.5) * DEG2RAD);
      const endRad = startRad + wDeg * DEG2RAD;
      return { arc: { radius: r, startRad, endRad } };
    }
    const angleRad = normRad((item.angleDeg ?? 0) * DEG2RAD);
    const rInner = item.rInner ?? 84;
    const rOuter = item.rOuter ?? 156;
    const cs = Math.cos(angleRad);
    const sn = Math.sin(angleRad);
    return {
      radial: {
        angleRad,
        rInner,
        rOuter,
        x1: cs * rInner,
        y1: sn * rInner,
        x2: cs * rOuter,
        y2: sn * rOuter,
      },
    };
  };

  const switchGates: CompiledSwitchGate[] = (def.switchGates ?? []).map((sg) => {
    const geom = compileGateOrBarrierGeom(sg);
    return {
      switchId: sg.switchId,
      kind: sg.kind,
      arc: geom.arc,
      radial: geom.radial,
      color: sg.color,
      opened: false,
      openAnim: 0,
    };
  });

  const timedBarriers: CompiledTimedBarrier[] = (def.timedBarriers ?? []).map((tb) => {
    const geom = compileGateOrBarrierGeom(tb);
    return {
      kind: tb.kind,
      arc: geom.arc,
      radial: geom.radial,
      periodSec: Math.max(2.0, tb.periodSec),
      openFraction: Math.max(0.25, Math.min(0.85, tb.openFraction)),
      phaseOffsetSec: tb.phaseOffsetSec ?? 0,
      isOpen: false,
      openAmount: 0,
      warningClose: false,
    };
  });

  const timeCrystals: CompiledTimeCrystal[] = (def.timeCrystals ?? []).map((tc) => {
    const p = polarToXY(tc.radius, tc.angleDeg);
    return { x: p.x, y: p.y, bonusSec: tc.bonusSec, collected: false };
  });

  const chasms: CompiledChasm[] = (def.chasms ?? []).map((ch) => {
    const spanRad = Math.max(10, Math.min(180, ch.widthDeg)) * DEG2RAD;
    const centerRad = normRad(ch.centerDeg * DEG2RAD);
    const startRad = normRad((ch.centerDeg - ch.widthDeg * 0.5) * DEG2RAD);
    const endRad = startRad + spanRad;
    return {
      rInner: ch.rInner,
      rOuter: ch.rOuter,
      startRad,
      endRad,
      centerRad,
      spanRad,
    };
  });

  const rotatingPlatforms: CompiledRotatingPlatform[] = (def.rotatingPlatforms ?? []).map((rp) => {
    const baseAngleRad = normRad(rp.initialAngleDeg * DEG2RAD);
    const oscArcRad = (rp.oscillateArcDeg ?? 0) * DEG2RAD;
    return {
      radius: rp.radius,
      radialHalfWidth: rp.radialHalfWidth ?? 34,
      widthRad: (rp.widthDeg ?? 36) * DEG2RAD,
      baseAngleRad,
      angleRad: baseAngleRad,
      angularSpeedRad: rp.angularSpeedRad,
      oscillateArcRad: oscArcRad,
      oscillateSpeed: rp.oscillateSpeed ?? 1.25,
      phaseOffsetRad: rp.phaseOffsetRad ?? 0,
      currentAngularVel: rp.angularSpeedRad,
      isNarrow: Boolean(rp.isNarrow || oscArcRad > 0),
    };
  });

  const windGusts: CompiledWindGustZone[] = (def.windGusts ?? []).map((wg) => {
    const spanRad = Math.max(12, Math.min(180, wg.widthDeg)) * DEG2RAD;
    const centerRad = normRad(wg.centerDeg * DEG2RAD);
    const startRad = normRad((wg.centerDeg - wg.widthDeg * 0.5) * DEG2RAD);
    const endRad = startRad + spanRad;
    const pushAngleRad = wg.pushAngleDeg * DEG2RAD;
    return {
      rInner: wg.rInner,
      rOuter: wg.rOuter,
      startRad,
      endRad,
      centerRad,
      spanRad,
      pushAngleRad,
      pushDirX: Math.cos(pushAngleRad),
      pushDirY: Math.sin(pushAngleRad),
      force: wg.force,
      periodSec: Math.max(2.4, wg.periodSec),
      activeFraction: Math.max(0.25, Math.min(0.85, wg.activeFraction)),
      phaseOffsetSec: wg.phaseOffsetSec ?? 0,
      gustStrength: 0,
      telegraphing: false,
    };
  });

  const movableBarriers: CompiledMovableBarrier[] = (def.movableBarriers ?? []).map((mb) => {
    const minRad = mb.minAngleDeg * DEG2RAD;
    const maxRad = mb.maxAngleDeg * DEG2RAD;
    const lo = Math.min(minRad, maxRad);
    const hi = Math.max(minRad, maxRad);
    const startRad = Math.max(lo, Math.min(hi, mb.startAngleDeg * DEG2RAD));
    const cs = Math.cos(startRad);
    const sn = Math.sin(startRad);
    return {
      rInner: mb.rInner,
      rOuter: mb.rOuter,
      minAngleRad: lo,
      maxAngleRad: hi,
      angleRad: startRad,
      angularVel: 0,
      triggerSwitchId: mb.triggerSwitchId,
      triggeredOpen: false,
      x1: cs * mb.rInner,
      y1: sn * mb.rInner,
      x2: cs * mb.rOuter,
      y2: sn * mb.rOuter,
    };
  });

  const boss = def.boss
    ? {
        name: def.boss.name,
        hp: def.boss.maxHp,
        maxHp: def.boss.maxHp,
        phase: 1 as 1 | 2 | 3,
        defeated: false,
        staggerTimer: 0,
        throwAnimTimer: 0,
        attackCooldown: 1.9,
        facingRad: -Math.PI * 0.5,
        boulderIntervalSec: def.boss.boulderIntervalSec,
        boulderSpeed: def.boss.boulderSpeed,
        nodes: def.boss.nodes.map((n) => {
          const p = polarToXY(n.radius, n.angleDeg);
          return {
            id: n.id,
            x: p.x,
            y: p.y,
            color: n.color,
            activated: false,
            beamTimer: 0,
          };
        }),
        telegraphs: [],
        boulders: [],
        nextBoulderId: 1,
      }
    : null;

  return {
    def,
    arcs,
    radials,
    holes,
    ramps,
    spikes,
    gems,
    powerUps,
    breakableBlocks,
    secretCaves,
    crystalSwitches,
    switchGates,
    timedBarriers,
    timeCrystals,
    chasms,
    rotatingPlatforms,
    movableBarriers,
    windGusts,
    boss,
    startLocal: polarToXY(def.start.radius, def.start.angleDeg),
    portalLocal: polarToXY(def.portal.radius, def.portal.angleDeg),
  };
}

/**
 * Handcrafted Chapter 1 (Levels 1-5): Gentle, iconic introductory labyrinths.
 */
const HANDCRAFTED_LEVELS: LevelDef[] = [
  {
    id: 1,
    chapter: 'Frosty Awakening',
    name: 'Frosty Awakening',
    subtitle: 'Rotate the ice rings, ride your Husky pup to smash ice blocks, and launch off ramps!',
    initialAngleDeg: 0,
    rings: [
      { radius: 100, gaps: [{ centerDeg: -90, widthDeg: 68 }] },
      { radius: 200, gaps: [{ centerDeg: 90, widthDeg: 52 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -135, rInner: 200, rOuter: 300 },
      { angleDeg: 140, rInner: 100, rOuter: 200 },
    ],
    breakableBlocks: [
      { kind: 'radial', angleDeg: 18, rInner: 200, rOuter: 300 },
      { kind: 'radial', angleDeg: -15, rInner: 100, rOuter: 200 },
    ],
    start: { radius: 250, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [{ radius: 250, angleDeg: 175, holeRadius: 20 }],
    ramps: [
      { radius: 250, angleDeg: 45 },
      { radius: 150, angleDeg: -120 },
    ],
    gems: [
      { radius: 250, angleDeg: 0 },
      { radius: 150, angleDeg: 35 },
      { radius: 150, angleDeg: -45 },
    ],
    powerUps: [
      { radius: 250, angleDeg: -52, type: 'husky' },
      { radius: 250, angleDeg: -18, type: 'speed' },
      { radius: 250, angleDeg: 120, type: 'shield' },
    ],
  },
  {
    id: 2,
    chapter: 'Frosty Awakening',
    name: 'Glacial Spiral',
    subtitle: 'Control your momentum around frozen dead ends and smash glacial barriers with Husky!',
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: 0, widthDeg: 66 }] },
      { radius: 156, gaps: [{ centerDeg: -140, widthDeg: 50 }] },
      { radius: 228, gaps: [{ centerDeg: 45, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -130, rInner: 228, rOuter: 300 },
      { angleDeg: 85, rInner: 156, rOuter: 228 },
      { angleDeg: -178, rInner: 84, rOuter: 156 },
    ],
    breakableBlocks: [
      { kind: 'radial', angleDeg: 5, rInner: 228, rOuter: 300 },
      { kind: 'radial', angleDeg: -60, rInner: 156, rOuter: 228 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 264, angleDeg: 120, holeRadius: 19 },
      { radius: 192, angleDeg: 150, holeRadius: 19 },
      { radius: 120, angleDeg: -75, holeRadius: 18 },
    ],
    ramps: [
      { radius: 264, angleDeg: 75 },
      { radius: 192, angleDeg: -85 },
    ],
    gems: [
      { radius: 264, angleDeg: -15 },
      { radius: 192, angleDeg: -35 },
      { radius: 120, angleDeg: 105 },
      { radius: 120, angleDeg: 45 },
    ],
    powerUps: [
      { radius: 264, angleDeg: -46, type: 'husky' },
      { radius: 264, angleDeg: 25, type: 'shield' },
      { radius: 192, angleDeg: 18, type: 'speed' },
    ],
  },
  {
    id: 3,
    chapter: 'Frosty Awakening',
    name: 'Crystal Crossroads',
    subtitle: 'Pick the safe icy branch and launch over hazards',
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: -75, widthDeg: 66 }] },
      { radius: 156, gaps: [{ centerDeg: 90, widthDeg: 50 }] },
      {
        radius: 228,
        gaps: [
          { centerDeg: 0, widthDeg: 42 },
          { centerDeg: 180, widthDeg: 42 },
        ],
      },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 55, rInner: 156, rOuter: 228 },
      { angleDeg: -130, rInner: 156, rOuter: 228 },
      { angleDeg: 145, rInner: 84, rOuter: 156 },
      { angleDeg: -25, rInner: 84, rOuter: 156 },
    ],
    breakableBlocks: [
      { kind: 'radial', angleDeg: -55, rInner: 228, rOuter: 300 },
      { kind: 'radial', angleDeg: 10, rInner: 156, rOuter: 228 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 264, angleDeg: 90, holeRadius: 19 },
      { radius: 192, angleDeg: 28, holeRadius: 18 },
      { radius: 192, angleDeg: -50, holeRadius: 18 },
      { radius: 120, angleDeg: 15, holeRadius: 18 },
      { radius: 120, angleDeg: -135, holeRadius: 18 },
    ],
    ramps: [
      { radius: 264, angleDeg: 145 },
      { radius: 192, angleDeg: -10 },
    ],
    gems: [
      { radius: 264, angleDeg: -140 },
      { radius: 192, angleDeg: 135 },
      { radius: 120, angleDeg: 65 },
      { radius: 120, angleDeg: -115 },
      { radius: 264, angleDeg: -25 },
    ],
    powerUps: [
      { radius: 264, angleDeg: 35, type: 'shield' },
      { radius: 192, angleDeg: -95, type: 'speed' },
      { radius: 120, angleDeg: 112, type: 'shield' },
    ],
    secretCaves: [
      {
        angleDeg: -42,
        ...SECRET_CAVE_REWARDS_BY_LEVEL[3],
      },
    ],
  },
  {
    id: 4,
    chapter: 'Frosty Awakening',
    name: 'Polar Vortex',
    subtitle: 'Four crystalline rings with ramps and patrolling ice spikes',
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: -60, widthDeg: 74 }] },
      { radius: 130, gaps: [{ centerDeg: 150, widthDeg: 54 }] },
      { radius: 188, gaps: [{ centerDeg: -30, widthDeg: 46 }] },
      { radius: 246, gaps: [{ centerDeg: 110, widthDeg: 42 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 155, rInner: 246, rOuter: 300 },
      { angleDeg: -78, rInner: 188, rOuter: 246 },
      { angleDeg: 25, rInner: 130, rOuter: 188 },
      { angleDeg: -155, rInner: 130, rOuter: 188 },
      { angleDeg: 105, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: -155, holeRadius: 17 },
      { radius: 273, angleDeg: 185, holeRadius: 17 },
      { radius: 217, angleDeg: 165, holeRadius: 17 },
      { radius: 217, angleDeg: -125, holeRadius: 17 },
      { radius: 159, angleDeg: 65, holeRadius: 17 },
      { radius: 101, angleDeg: 15, holeRadius: 16 },
      { radius: 101, angleDeg: 75, holeRadius: 16 },
    ],
    ramps: [
      { radius: 273, angleDeg: 72 },
      { radius: 159, angleDeg: 18 },
    ],
    spikes: [
      { radius: 217, angleDeg: -20, moveArcDeg: 12, speed: 1.7 },
    ],
    gems: [
      { radius: 273, angleDeg: 25 },
      { radius: 217, angleDeg: 40 },
      { radius: 159, angleDeg: -95 },
      { radius: 101, angleDeg: -140 },
      { radius: 101, angleDeg: -95 },
    ],
    powerUps: [
      { radius: 273, angleDeg: -22, type: 'speed' },
      { radius: 217, angleDeg: 98, type: 'shield' },
      { radius: 159, angleDeg: -45, type: 'speed' },
    ],
  },
  {
    id: 5,
    chapter: 'Frosty Awakening',
    name: 'Abyssal Crown',
    subtitle: 'Master the opening frozen labyrinth!',
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: 90, widthDeg: 74 }] },
      { radius: 130, gaps: [{ centerDeg: -80, widthDeg: 54 }] },
      { radius: 188, gaps: [{ centerDeg: -110, widthDeg: 46 }] },
      { radius: 246, gaps: [{ centerDeg: 135, widthDeg: 42 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -135, rInner: 246, rOuter: 300 },
      { angleDeg: 170, rInner: 188, rOuter: 246 },
      { angleDeg: -148, rInner: 188, rOuter: 246 },
      { angleDeg: -150, rInner: 130, rOuter: 188 },
      { angleDeg: 50, rInner: 130, rOuter: 188 },
      { angleDeg: -125, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: 180, holeRadius: 17 },
      { radius: 273, angleDeg: -162, holeRadius: 17 },
      { radius: 217, angleDeg: -175, holeRadius: 17 },
      { radius: 217, angleDeg: -128, holeRadius: 16 },
      { radius: 159, angleDeg: 120, holeRadius: 17 },
      { radius: 159, angleDeg: 85, holeRadius: 17 },
      { radius: 159, angleDeg: -170, holeRadius: 16 },
      { radius: 101, angleDeg: -155, holeRadius: 16 },
      { radius: 101, angleDeg: 155, holeRadius: 16 },
    ],
    ramps: [
      { radius: 273, angleDeg: 88 },
      { radius: 217, angleDeg: -48 },
    ],
    spikes: [
      { radius: 159, angleDeg: -75, moveArcDeg: 12, speed: 1.9 },
    ],
    gems: [
      { radius: 273, angleDeg: 35 },
      { radius: 217, angleDeg: 15 },
      { radius: 159, angleDeg: -15 },
      { radius: 101, angleDeg: 10 },
      { radius: 101, angleDeg: 55 },
    ],
    powerUps: [
      { radius: 273, angleDeg: -18, type: 'shield' },
      { radius: 217, angleDeg: 75, type: 'speed' },
      { radius: 159, angleDeg: 22, type: 'shield' },
    ],
  },
];

// Deterministic PRNG (Mulberry32)
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SeededLabyrinthOptions {
  seed: number;
  id: number;
  chapter: string;
  name: string;
  subtitle: string;
  /** Difficulty 0..1 controlling wall density, abyss holes, and ring gaps */
  difficulty: number;
  ringRadii: number[];
  sectors: number;
}

interface ChapterTheme {
  name: string;
  prefixes: string[];
  nouns: string[];
  subtitles: string[];
}

const CHAPTERS: ChapterTheme[] = [
  {
    name: 'Glacier Drift',
    prefixes: ['Shivering', 'Crystalline', 'Frosted', 'Silver', 'Drifting', 'Sparkling', 'Glacial', 'Chilled', 'Polar', 'Crisp'],
    nouns: ['Spiral', 'Hollow', 'Drift', 'Passage', 'Basin', 'Orbit', 'Loop', 'Channel', 'Shelf', 'Bend'],
    subtitles: [
      'Carve smooth arcs through shifting glacier lanes',
      'Watch the frost pockets tucked behind each divider',
      'Carry your sliding inertia through the inner gate',
    ],
  },
  {
    name: 'Aurora Pass',
    prefixes: ['Aurora', 'Emerald', 'Boreal', 'Shimmering', 'Twilight', 'Astral', 'Radiant', 'Luminous', 'Prism', 'Celestial'],
    nouns: ['Pass', 'Ribbon', 'Conduit', 'Crossings', 'Vortex', 'Arc', 'Gallery', 'Sanctum', 'Switchback', 'Corridor'],
    subtitles: [
      'Four frozen rings demand steady timing and clean lines',
      'Use Ice Shields to shrug off treacherous abyss traps',
      'Chain Speed Boosts along the long outer curves',
    ],
  },
  {
    name: 'Permafrost Spire',
    prefixes: ['Permafrost', 'Obsidian', 'Shattered', 'Jagged', 'Frozen', 'Rime', 'Subzero', 'Icicle', 'Glistening', 'Deep'],
    nouns: ['Spire', 'Labyrinth', 'Citadel', 'Vault', 'Crucible', 'Trench', 'Maze', 'Fortress', 'Chasm', 'Ring'],
    subtitles: [
      'Tighter switchbacks and deeper abysses await',
      'Feather your rotations to avoid overshooting narrow gates',
      'Spot the safe route before committing to a fast glide',
    ],
  },
  {
    name: 'Blizzard Core',
    prefixes: ['Blizzard', 'Tempest', 'Howling', 'Whiteout', 'Arctic', 'Cyclone', 'Gale', 'Storm', 'Winter', 'Flurry'],
    nouns: ['Core', 'Eye', 'Whirlpool', 'Gauntlet', 'Maelstrom', 'Helix', 'Circuit', 'Chamber', 'Turbine', 'Vortex'],
    subtitles: [
      'Five concentric rings of pure arctic precision',
      'Every turn counts — master your sliding momentum',
      'Thread narrow crystalline gates through the storm',
    ],
  },
  {
    name: 'Abyssal Zenith',
    prefixes: ['Abyssal', 'Sovereign', 'Eternal', 'Mythic', 'Cryo', 'Imperial', 'Apex', 'Infinite', 'Starlit', 'Absolute'],
    nouns: ['Zenith', 'Crown', 'Dominion', 'Orrery', 'Sanctuary', 'Throne', 'Nexus', 'Pinnacle', 'Eternity', 'Horizon'],
    subtitles: [
      'Grandmaster five-ring ice labyrinth — stay sharp!',
      'Navigate dense abyss fields with razor-clean glides',
      'Only true penguin navigators conquer the Zenith',
    ],
  },
];

export interface LevelDifficultyInfo {
  stars: number; // 1..5
  tierLabel: string;
  ringsCount: number;
}

export function getLevelDifficultyInfo(levelId: number): LevelDifficultyInfo {
  const lvl = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, levelId - 1))];
  const ringsCount = lvl ? Math.max(1, lvl.rings.length - 1) : 3;
  if (levelId <= 5) return { stars: 1, tierLabel: 'Novice', ringsCount };
  if (levelId <= 15) return { stars: 2, tierLabel: 'Glacier', ringsCount };
  if (levelId <= 25) return { stars: 3, tierLabel: 'Aurora', ringsCount };
  if (levelId <= 35) return { stars: 4, tierLabel: 'Permafrost', ringsCount };
  if (levelId <= 45) return { stars: 4, tierLabel: 'Blizzard', ringsCount };
  return { stars: 5, tierLabel: 'Zenith', ringsCount };
}

/**
 * Generates a mathematically verified solvable polar labyrinth for levels 6..55.
 * Uses a spanning tree from the center portal outward, then selectively adds
 * radial walls & abyss holes ONLY where a BFS confirms a clear hole-free path remains!
 */
function generateProceduralLevel(id: number): LevelDef {
  const progress = (id - 6) / 49; // 0.0 at L6 -> 1.0 at L55

  const chapterIdx = Math.min(CHAPTERS.length - 1, Math.floor((id - 6) / 10));
  const chapter = CHAPTERS[chapterIdx];
  const localIdx = (id - 6) % 10;
  const name = `${chapter.prefixes[localIdx]} ${chapter.nouns[(localIdx * 3 + chapterIdx) % chapter.nouns.length]}`;
  const subtitle = chapter.subtitles[id % chapter.subtitles.length];

  // Ring layout progression:
  // L6..15: 3 lanes (4 rings including outer)
  // L16..35: 4 lanes (5 rings including outer)
  // L36..55: 5 lanes (6 rings including outer)
  let ringRadii: number[];
  let sectors: number;
  if (id <= 15) {
    ringRadii = [84, 156, 228, 300];
    sectors = id <= 10 ? 12 : 14;
  } else if (id <= 35) {
    ringRadii = [72, 130, 188, 246, 300];
    sectors = id <= 25 ? 12 : 14;
  } else {
    ringRadii = [60, 108, 156, 204, 252, 300];
    sectors = id <= 45 ? 14 : 16;
  }

  return generateSeededLabyrinth({
    seed: id * 2654435761 + 97531,
    id,
    chapter: chapter.name,
    name,
    subtitle,
    difficulty: progress,
    ringRadii,
    sectors,
  });
}

/**
 * Generates a mathematically verified solvable polar labyrinth from any deterministic seed.
 * Uses a spanning tree from the center portal outward, then selectively adds
 * radial walls & abyss holes ONLY where a BFS confirms a clear hole-free path remains.
 */
export function generateSeededLabyrinth(opts: SeededLabyrinthOptions): LevelDef {
  const { seed, id, chapter: chapterName, name, subtitle, difficulty: progress, ringRadii, sectors } = opts;
  const rand = mulberry32(seed);

  const numLanes = ringRadii.length - 1;
  const sectorDeg = 360 / sectors;
  const laneMidRadii: number[] = [];
  for (let l = 0; l < numLanes; l++) {
    laneMidRadii.push((ringRadii[l] + ringRadii[l + 1]) * 0.5);
  }

  // Cell graph: lane l in [0..numLanes-1], sector s in [0..sectors-1]
  // Plus virtual portal node (-1) connected to lane 0 via portalGateSector
  const portalGateSector = Math.floor(rand() * sectors);

  // Spanning tree edges:
  // ringOpen[l][s] = true means ring l (inner wall of lane l) has a gap at sector s
  // radialWall[l][s] = true means there is a radial divider between (l, (s-1+sectors)%sectors) and (l, s)
  const ringOpen: boolean[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => false)
  );
  const radialWall: boolean[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => true)
  );

  // Open portal gate on innermost ring (ring 0)
  ringOpen[0][portalGateSector] = true;

  // Randomized DFS spanning tree over all (l, s) cells starting at (0, portalGateSector)
  const visited: boolean[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => false)
  );
  const stack: { l: number; s: number }[] = [{ l: 0, s: portalGateSector }];
  visited[0][portalGateSector] = true;

  // Higher difficulty biases DFS deeper for longer, trickier winding switchbacks
  const dfsBias = 0.72 + progress * 0.2;

  while (stack.length > 0) {
    const pickIdx = rand() < dfsBias ? stack.length - 1 : Math.floor(rand() * stack.length);
    const cur = stack[pickIdx];
    const neighbors: { l: number; s: number; kind: 'ccw' | 'cw' | 'in' | 'out' }[] = [];

    const sPrev = (cur.s - 1 + sectors) % sectors;
    const sNext = (cur.s + 1) % sectors;
    if (!visited[cur.l][sPrev]) neighbors.push({ l: cur.l, s: sPrev, kind: 'ccw' });
    if (!visited[cur.l][sNext]) neighbors.push({ l: cur.l, s: sNext, kind: 'cw' });
    if (cur.l > 0 && !visited[cur.l - 1][cur.s]) neighbors.push({ l: cur.l - 1, s: cur.s, kind: 'in' });
    if (cur.l < numLanes - 1 && !visited[cur.l + 1][cur.s]) neighbors.push({ l: cur.l + 1, s: cur.s, kind: 'out' });

    if (neighbors.length === 0) {
      stack.splice(pickIdx, 1);
      continue;
    }

    // Bias toward angular movement so rings feel like true circular tracks with staggered gates
    const weighted: typeof neighbors = [];
    for (const n of neighbors) {
      weighted.push(n);
      if (n.kind === 'ccw' || n.kind === 'cw') {
        weighted.push(n);
        weighted.push(n);
        if (progress > 0.35) weighted.push(n);
      }
    }
    const next = weighted[Math.floor(rand() * weighted.length)];
    visited[next.l][next.s] = true;

    if (next.kind === 'ccw') {
      radialWall[cur.l][cur.s] = false;
    } else if (next.kind === 'cw') {
      radialWall[cur.l][next.s] = false;
    } else if (next.kind === 'in') {
      ringOpen[cur.l][cur.s] = true;
    } else if (next.kind === 'out') {
      ringOpen[next.l][next.s] = true;
    }
    stack.push({ l: next.l, s: next.s });
  }

  // Open extra radial passages so early lanes stay breezy while higher levels grow tighter & trickier
  const extraRadialOpenChance = Math.max(0.28, 0.74 - progress * 0.44);
  for (let l = 0; l < numLanes; l++) {
    let wallCount = 0;
    for (let s = 0; s < sectors; s++) {
      if (radialWall[l][s]) {
        if (rand() < extraRadialOpenChance) {
          radialWall[l][s] = false;
        } else {
          wallCount++;
        }
      }
    }
    // Keep at least 1-2 radial dividers per lane so rings require real rotation puzzles
    const minWalls = progress > 0.55 ? 2 : 1;
    let attempts = 0;
    while (wallCount < minWalls && attempts < sectors) {
      attempts++;
      const sp = Math.floor(rand() * sectors);
      if (!radialWall[l][sp]) {
        radialWall[l][sp] = true;
        if (isGraphConnected(numLanes, sectors, ringOpen, radialWall, portalGateSector)) {
          wallCount++;
        } else {
          radialWall[l][sp] = false;
        }
      }
    }
  }

  // Keep ring gaps sparse and clean (2 gaps early -> 1 tricky gap on higher levels)
  for (let l = 1; l < numLanes; l++) {
    const openSectors: number[] = [];
    for (let s = 0; s < sectors; s++) {
      if (ringOpen[l][s]) openSectors.push(s);
    }
    // Prefer removing gaps aligned directly with the inner ring's gap so drops aren't trivial
    openSectors.sort((a, b) => {
      const aAligned = ringOpen[l - 1][a] ? 0 : 1;
      const bAligned = ringOpen[l - 1][b] ? 0 : 1;
      return aAligned - bAligned;
    });

    const extraGapChance = Math.max(0.08, 0.65 - progress * 0.58);
    const maxGaps = progress < 0.2 ? 2 : 1 + (rand() < extraGapChance ? 1 : 0);
    while (openSectors.length > maxGaps) {
      const s = openSectors.shift()!;
      ringOpen[l][s] = false;
      if (!isGraphConnected(numLanes, sectors, ringOpen, radialWall, portalGateSector)) {
        ringOpen[l][s] = true;
      }
    }
  }

  // Ensure connectivity after any extra radial wall placement
  for (let l = 0; l < numLanes; l++) {
    for (let s = 0; s < sectors; s++) {
      if (radialWall[l][s]) {
        if (!isGraphConnected(numLanes, sectors, ringOpen, radialWall, portalGateSector)) {
          radialWall[l][s] = false;
        }
      }
    }
  }

  // Compute BFS distances from (0, portalGateSector) to pick a rewarding outer-lane start cell
  const dist = computeDistances(numLanes, sectors, ringOpen, radialWall, 0, portalGateSector);
  let startSector = 0;
  let bestDist = -1;
  const outerLane = numLanes - 1;
  for (let s = 0; s < sectors; s++) {
    if (dist[outerLane][s] > bestDist) {
      bestDist = dist[outerLane][s];
      startSector = s;
    }
  }

  // Place abyss holes on non-start cells while guaranteeing a hole-free solvable path exists!
  // Smoothly ramps from 5 holes at L6 up to 18 holes at L55
  const targetHoles = Math.min(18, Math.floor(5 + progress * 13.5));
  const holeBlocked: boolean[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => false)
  );
  const holes: AbyssHoleDef[] = [];
  const candidateCells: { l: number; s: number }[] = [];
  for (let l = 0; l < numLanes; l++) {
    for (let s = 0; s < sectors; s++) {
      if (l === outerLane && s === startSector) continue;
      if (l === 0 && s === portalGateSector) continue;
      // Avoid placing a hole directly adjacent to the start cell in the same lane
      if (l === outerLane && (s === (startSector + 1) % sectors || s === (startSector - 1 + sectors) % sectors)) {
        continue;
      }
      candidateCells.push({ l, s });
    }
  }
  // Shuffle candidates
  for (let i = candidateCells.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [candidateCells[i], candidateCells[j]] = [candidateCells[j], candidateCells[i]];
  }

  const holeRadius = numLanes >= 5 ? 14.5 : numLanes === 4 ? 16.5 : 18;
  for (const c of candidateCells) {
    if (holes.length >= targetHoles) break;
    // Don't place two holes right next to each other in the same lane
    const prevS = (c.s - 1 + sectors) % sectors;
    const nextS = (c.s + 1) % sectors;
    if (holeBlocked[c.l][prevS] || holeBlocked[c.l][nextS]) continue;

    // Tentatively place hole and verify a safe path still exists from start to portal
    holeBlocked[c.l][c.s] = true;
    if (hasSafePath(numLanes, sectors, ringOpen, radialWall, holeBlocked, outerLane, startSector, 0, portalGateSector)) {
      holes.push({
        radius: laneMidRadii[c.l],
        angleDeg: (c.s + 0.5) * sectorDeg,
        holeRadius,
      });
    } else {
      holeBlocked[c.l][c.s] = false;
    }
  }

  // Place 4-6 ice gems on open non-hole cells
  const gems: GemDef[] = [];
  const targetGems = Math.min(6, 4 + Math.floor(progress * 2.5));
  const usedPickup = new Set<string>([`${outerLane}:${startSector}`]);
  for (const c of candidateCells) {
    if (gems.length >= targetGems) break;
    const key = `${c.l}:${c.s}`;
    if (holeBlocked[c.l][c.s] || usedPickup.has(key)) continue;
    usedPickup.add(key);
    gems.push({
      radius: laneMidRadii[c.l],
      angleDeg: (c.s + 0.5) * sectorDeg,
    });
  }

  // Place 2-3 strategic power-ups (at least 1 shield and 1 speed boost)
  const powerUps: PowerUpDef[] = [];
  const puTypes: ('shield' | 'speed')[] = progress > 0.45 ? ['shield', 'speed', 'shield'] : ['shield', 'speed'];
  for (let i = candidateCells.length - 1; i >= 0 && powerUps.length < puTypes.length; i--) {
    const c = candidateCells[i];
    const key = `${c.l}:${c.s}`;
    if (holeBlocked[c.l][c.s] || usedPickup.has(key)) continue;
    usedPickup.add(key);
    powerUps.push({
      radius: laneMidRadii[c.l],
      angleDeg: (c.s + 0.5) * sectorDeg,
      type: puTypes[powerUps.length],
    });
  }

  // Place 2-3 ice launch ramps on open cells for aerial tricks & hazard leaps
  const ramps: IceRampDef[] = [];
  const targetRamps = progress > 0.5 ? 3 : 2;
  for (let i = 0; i < candidateCells.length && ramps.length < targetRamps; i++) {
    const c = candidateCells[i];
    const key = `${c.l}:${c.s}`;
    if (holeBlocked[c.l][c.s] || usedPickup.has(key)) continue;
    usedPickup.add(key);
    ramps.push({
      radius: laneMidRadii[c.l],
      angleDeg: (c.s + 0.5) * sectorDeg,
      boostPower: 1.0,
    });
  }

  // Place 1-2 patrolling ice spike traps on mid-to-late levels
  const spikes: SpikeHazardDef[] = [];
  const targetSpikes = progress > 0.65 ? 2 : progress > 0.2 ? 1 : 0;
  for (let i = candidateCells.length - 1; i >= 0 && spikes.length < targetSpikes; i--) {
    const c = candidateCells[i];
    const key = `${c.l}:${c.s}`;
    if (holeBlocked[c.l][c.s] || usedPickup.has(key) || (c.l === 0 && c.s === portalGateSector)) continue;
    usedPickup.add(key);
    spikes.push({
      radius: laneMidRadii[c.l],
      angleDeg: (c.s + 0.5) * sectorDeg,
      moveArcDeg: 10 + Math.round(progress * 6),
      speed: 1.7 + progress * 0.65,
    });
  }

  // Build RingDefs with guaranteed navigable gap widths that tighten gradually with level
  const rings: RingDef[] = [];
  for (let l = 0; l < numLanes; l++) {
    const r = ringRadii[l];
    // Minimum arc length of 52 canonical units (penguin diameter = 30 + wall endcaps 12 + margin 10)
    const minArcWidthDeg = (52 / r) * (180 / Math.PI);
    const gapWidthDeg = Math.max(minArcWidthDeg, sectorDeg * (1.06 - progress * 0.22));
    const gaps: RingGap[] = [];
    for (let s = 0; s < sectors; s++) {
      if (ringOpen[l][s]) {
        gaps.push({
          centerDeg: (s + 0.5) * sectorDeg,
          widthDeg: Math.min(82, gapWidthDeg),
        });
      }
    }
    rings.push({ radius: r, gaps });
  }
  rings.push({ radius: MAZE_UNIT_RADIUS, gaps: [] });

  // Build RadialWallDefs
  const radials: RadialWallDef[] = [];
  for (let l = 0; l < numLanes; l++) {
    const rInner = ringRadii[l];
    const rOuter = ringRadii[l + 1];
    for (let s = 0; s < sectors; s++) {
      if (radialWall[l][s]) {
        radials.push({
          angleDeg: s * sectorDeg,
          rInner,
          rOuter,
        });
      }
    }
  }

  // Attach a Secret Bonus Ice Cave on select campaign levels (off the outer ring, never blocking main path)
  const secretCaves: SecretCaveDef[] = [];
  const caveReward = SECRET_CAVE_REWARDS_BY_LEVEL[id];
  if (caveReward) {
    // Pick an open, hole-free outer-lane sector (preferring a sector away from start)
    let chosenSector = (startSector + Math.floor(sectors * 0.45)) % sectors;
    for (let offset = 2; offset < sectors; offset++) {
      const cand = (startSector + offset) % sectors;
      if (!holeBlocked[outerLane][cand]) {
        chosenSector = cand;
        break;
      }
    }
    secretCaves.push({
      angleDeg: (chosenSector + 0.5) * sectorDeg,
      rareGems: caveReward.rareGems,
      outfitReward: caveReward.outfitReward,
    });
  }

  // Rotate initial angle so penguin always starts near the top (-90 deg) in world space
  const startAngleDeg = (startSector + 0.5) * sectorDeg;
  const initialAngleDeg = -90 - startAngleDeg;

  return {
    id,
    chapter: chapterName,
    name,
    subtitle,
    initialAngleDeg,
    rings,
    radials,
    start: { radius: laneMidRadii[outerLane], angleDeg: startAngleDeg },
    portal: { radius: 0, angleDeg: 0 },
    holes,
    ramps,
    spikes,
    gems,
    powerUps,
    secretCaves: secretCaves.length > 0 ? secretCaves : undefined,
  };
}

function isGraphConnected(
  numLanes: number,
  sectors: number,
  ringOpen: boolean[][],
  radialWall: boolean[][],
  portalSector: number
): boolean {
  const dist = computeDistances(numLanes, sectors, ringOpen, radialWall, 0, portalSector);
  for (let l = 0; l < numLanes; l++) {
    for (let s = 0; s < sectors; s++) {
      if (dist[l][s] < 0) return false;
    }
  }
  return true;
}

function computeDistances(
  numLanes: number,
  sectors: number,
  ringOpen: boolean[][],
  radialWall: boolean[][],
  startL: number,
  startS: number
): number[][] {
  const dist: number[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => -1)
  );
  const q: { l: number; s: number }[] = [{ l: startL, s: startS }];
  dist[startL][startS] = 0;
  let head = 0;
  while (head < q.length) {
    const { l, s } = q[head++];
    const d = dist[l][s] + 1;
    const sPrev = (s - 1 + sectors) % sectors;
    const sNext = (s + 1) % sectors;

    if (!radialWall[l][s] && dist[l][sPrev] < 0) {
      dist[l][sPrev] = d;
      q.push({ l, s: sPrev });
    }
    if (!radialWall[l][sNext] && dist[l][sNext] < 0) {
      dist[l][sNext] = d;
      q.push({ l, s: sNext });
    }
    if (l > 0 && ringOpen[l][s] && dist[l - 1][s] < 0) {
      dist[l - 1][s] = d;
      q.push({ l: l - 1, s });
    }
    if (l < numLanes - 1 && ringOpen[l + 1][s] && dist[l + 1][s] < 0) {
      dist[l + 1][s] = d;
      q.push({ l: l + 1, s });
    }
  }
  return dist;
}

function hasSafePath(
  numLanes: number,
  sectors: number,
  ringOpen: boolean[][],
  radialWall: boolean[][],
  holeBlocked: boolean[][],
  startL: number,
  startS: number,
  goalL: number,
  goalS: number
): boolean {
  if (holeBlocked[startL][startS] || holeBlocked[goalL][goalS]) return false;
  const seen: boolean[][] = Array.from({ length: numLanes }, () =>
    Array.from({ length: sectors }, () => false)
  );
  const q: { l: number; s: number }[] = [{ l: startL, s: startS }];
  seen[startL][startS] = true;
  let head = 0;
  while (head < q.length) {
    const { l, s } = q[head++];
    if (l === goalL && s === goalS) return true;
    const sPrev = (s - 1 + sectors) % sectors;
    const sNext = (s + 1) % sectors;

    if (!radialWall[l][s] && !holeBlocked[l][sPrev] && !seen[l][sPrev]) {
      seen[l][sPrev] = true;
      q.push({ l, s: sPrev });
    }
    if (!radialWall[l][sNext] && !holeBlocked[l][sNext] && !seen[l][sNext]) {
      seen[l][sNext] = true;
      q.push({ l, s: sNext });
    }
    if (l > 0 && ringOpen[l][s] && !holeBlocked[l - 1][s] && !seen[l - 1][s]) {
      seen[l - 1][s] = true;
      q.push({ l: l - 1, s });
    }
    if (l < numLanes - 1 && ringOpen[l + 1][s] && !holeBlocked[l + 1][s] && !seen[l + 1][s]) {
      seen[l + 1][s] = true;
      q.push({ l: l + 1, s });
    }
  }
  return false;
}

const PROCEDURAL_LEVELS: LevelDef[] = Array.from({ length: 50 }, (_, idx) =>
  generateProceduralLevel(idx + 6)
);

/**
 * Complete 55-level Arctic Campaign (5 handcrafted intro levels + 50 progressive levels).
 */
export const LEVELS: LevelDef[] = [...HANDCRAFTED_LEVELS, ...PROCEDURAL_LEVELS];

/**
 * Handcrafted Secret Bonus Ice Cave Level Layout: "Aurora Prism Cavern"
 * Features unique puzzle mechanics (Crystal Pressure-Plate Switches & Linked Gates,
 * rhythmic Timed Crystal Barriers, Ice Launch Ramps, a hidden Movable Glacial Vault)
 * plus high-value Rare Gems (+10, +15, +20) and the exclusive Aurora Prism Crown relic.
 */
export const SECRET_BONUS_CAVE_LEVEL: LevelDef = {
  id: 56,
  chapter: 'Secret Ice Cave',
  name: 'Aurora Prism Cavern',
  subtitle: 'Activate crystal pressure plates, time the shifting barriers & claim the Aurora Prism Crown!',
  isSecretCaveLevel: true,
  initialAngleDeg: 0,
  rings: [
    // Inner sanctum ring (gap at -90 deg guarded by Violet Switch Gate)
    { radius: 84, gaps: [{ centerDeg: -90, widthDeg: 64 }] },
    // Mid-inner ring (gap at 110 deg open, plus gap at -20 deg)
    {
      radius: 156,
      gaps: [
        { centerDeg: 110, widthDeg: 52 },
        { centerDeg: -20, widthDeg: 48 },
      ],
    },
    // Mid-outer ring (gap at 45 deg guarded by Emerald Switch Gate, plus alternate gap at -145 deg)
    {
      radius: 228,
      gaps: [
        { centerDeg: 45, widthDeg: 46 },
        { centerDeg: -145, widthDeg: 44 },
      ],
    },
    // Outer cavern perimeter (secret vault pocket carved automatically at -40 deg)
    { radius: 300, gaps: [] },
  ],
  radials: [
    // Outer lane dividers guiding toward Emerald Switch (-15 deg) and Secret Alcove (-40 deg)
    { angleDeg: 95, rInner: 228, rOuter: 300 },
    { angleDeg: -115, rInner: 228, rOuter: 300 },
    // Mid lane dividers
    { angleDeg: 18, rInner: 156, rOuter: 228 },
    { angleDeg: -110, rInner: 156, rOuter: 228 },
    // Inner lane divider
    { angleDeg: 15, rInner: 84, rOuter: 156 },
  ],
  start: { radius: 264, angleDeg: -90 },
  portal: { radius: 0, angleDeg: 0 },
  holes: [
    { radius: 264, angleDeg: 155, holeRadius: 18 },
    { radius: 192, angleDeg: -68, holeRadius: 18 },
    { radius: 120, angleDeg: 148, holeRadius: 17 },
  ],
  ramps: [
    { radius: 264, angleDeg: 125, boostPower: 1.05 },
    { radius: 192, angleDeg: -36, boostPower: 1.05 },
  ],
  spikes: [{ radius: 120, angleDeg: -150, moveArcDeg: 14, speed: 1.75 }],
  gems: [
    { radius: 264, angleDeg: -58 },
    { radius: 264, angleDeg: 16 },
    { radius: 192, angleDeg: 78 },
    { radius: 192, angleDeg: 195 },
    { radius: 120, angleDeg: 62 },
    { radius: 120, angleDeg: -38 },
  ],
  powerUps: [
    { radius: 264, angleDeg: 68, type: 'speed' },
    { radius: 192, angleDeg: -158, type: 'shield' },
  ],
  crystalSwitches: [
    { id: 'emerald_gate', radius: 264, angleDeg: -12, color: 'emerald' },
    { id: 'violet_gate', radius: 192, angleDeg: 148, color: 'violet' },
  ],
  switchGates: [
    {
      switchId: 'emerald_gate',
      kind: 'arc',
      radius: 228,
      centerDeg: 45,
      widthDeg: 46,
      color: 'emerald',
    },
    {
      switchId: 'violet_gate',
      kind: 'arc',
      radius: 84,
      centerDeg: -90,
      widthDeg: 64,
      color: 'violet',
    },
  ],
  timedBarriers: [
    {
      kind: 'radial',
      angleDeg: 112,
      rInner: 156,
      rOuter: 228,
      periodSec: 4.8,
      openFraction: 0.56,
      phaseOffsetSec: 0,
    },
    {
      kind: 'radial',
      angleDeg: -125,
      rInner: 84,
      rOuter: 156,
      periodSec: 4.8,
      openFraction: 0.56,
      phaseOffsetSec: 2.1,
    },
  ],
  secretCaves: [
    {
      angleDeg: -38,
      widthDeg: 28,
      outerRadius: 382,
      rareGems: [
        { radius: 336, angleOffsetDeg: -7.0, value: 10 },
        { radius: 356, angleOffsetDeg: 0.0, value: 15 },
        { radius: 340, angleOffsetDeg: 7.0, value: 20 },
      ],
      outfitReward: {
        category: 'hat',
        itemId: 'aurora_prism_crown',
        label: 'Aurora Prism Crown',
      },
    },
  ],
};

/**
 * Generates a fast-paced shifting-corridor stage for Ice Slide Time Attack mode.
 * Places glowing Time-Crystal Checkpoints (+5s each) along navigable lanes and
 * rhythmic Timed Crystal Barriers that shift corridors open & closed as you race.
 */
export function createTimeAttackStageLevel(stageNum: number): LevelDef {
  const safeStage = Math.max(1, Math.floor(stageNum));
  const difficulty = Math.min(0.88, 0.14 + (safeStage - 1) * 0.09);
  const ringRadii = safeStage <= 2 ? [84, 156, 228, 300] : [72, 130, 188, 246, 300];
  const sectors = safeStage <= 3 ? 12 : 14;

  const base = generateSeededLabyrinth({
    seed: safeStage * 48271 + 918273,
    id: 100 + safeStage,
    chapter: 'Time Attack',
    name: `Crystal Rush • Stage ${safeStage}`,
    subtitle: 'Hit glowing Time Crystals (+5s) and clear the portal before the crystal fades!',
    difficulty,
    ringRadii,
    sectors,
  });

  // Add 3-4 glowing Time-Crystal Checkpoints (+5s) on open non-hole lane spots
  const rand = mulberry32(safeStage * 131071 + 777);
  const numLanes = ringRadii.length - 1;
  const timeCrystals: TimeCrystalDef[] = [];
  const targetCrystals = safeStage >= 3 ? 4 : 3;

  for (let i = 0; i < targetCrystals; i++) {
    const laneIdx = Math.min(numLanes - 1, i % numLanes);
    const rMid = (ringRadii[laneIdx] + ringRadii[laneIdx + 1]) * 0.5;
    let bestAngle = (i * (360 / targetCrystals) + rand() * 50) % 360;
    for (let attempt = 0; attempt < 12; attempt++) {
      const cand = (bestAngle + attempt * 28) % 360;
      const p = polarToXY(rMid, cand);
      const nearHole = base.holes.some((h) => {
        const hp = polarToXY(h.radius, h.angleDeg);
        return Math.hypot(p.x - hp.x, p.y - hp.y) < h.holeRadius + 34;
      });
      const nearStart = (() => {
        const sp = polarToXY(base.start.radius, base.start.angleDeg);
        return Math.hypot(p.x - sp.x, p.y - sp.y) < 48;
      })();
      if (!nearHole && !nearStart) {
        bestAngle = cand;
        break;
      }
    }
    timeCrystals.push({
      radius: rMid,
      angleDeg: bestAngle,
      bonusSec: 5,
    });
  }

  // Add 1-2 rhythmic shifting Timed Crystal Barriers along non-blocking corridor segments
  const timedBarriers: TimedBarrierDef[] = [];
  const barrierCount = safeStage >= 2 ? 2 : 1;
  for (let b = 0; b < barrierCount; b++) {
    const laneIdx = Math.min(numLanes - 1, b);
    const angleDeg = ((b * 165 + safeStage * 47) % 360) - 180;
    timedBarriers.push({
      kind: 'radial',
      angleDeg,
      rInner: ringRadii[laneIdx],
      rOuter: ringRadii[laneIdx + 1],
      periodSec: Math.max(3.6, 5.0 - safeStage * 0.15),
      openFraction: 0.6,
      phaseOffsetSec: b * 1.8,
    });
  }

  return {
    ...base,
    timeCrystals,
    timedBarriers,
  };
}

/**
 * Challenging 5-level Frozen Canyon Chapter (IDs 57..61):
 * Features deep icy chasms descending into the glacial gorge, rotating ice bridge
 * platforms that sweep across gaps, and movable glacial barriers that players can
 * push with momentum or trigger with crystal switches to open new paths.
 */
export const FROZEN_CANYON_LEVELS: LevelDef[] = [
  {
    id: 57,
    chapter: 'Frozen Canyon',
    name: 'Chasm Overlook',
    subtitle: 'Ride the rotating ice bridge across the deep chasm and push aside the glacial barrier!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: 90, widthDeg: 64 }] },
      { radius: 156, gaps: [{ centerDeg: -90, widthDeg: 52 }] },
      { radius: 228, gaps: [{ centerDeg: 45, widthDeg: 48 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -140, rInner: 228, rOuter: 300 },
      { angleDeg: 135, rInner: 156, rOuter: 228 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [{ radius: 120, angleDeg: -15, holeRadius: 17 }],
    chasms: [
      { rInner: 232, rOuter: 294, centerDeg: 0, widthDeg: 42 },
      { rInner: 160, rOuter: 222, centerDeg: 180, widthDeg: 44 },
    ],
    rotatingPlatforms: [
      { radius: 264, radialHalfWidth: 34, widthDeg: 38, initialAngleDeg: -18, angularSpeedRad: 0.65 },
      { radius: 192, radialHalfWidth: 34, widthDeg: 40, initialAngleDeg: 155, angularSpeedRad: -0.72 },
    ],
    movableBarriers: [
      // Pushable glacial barrier in middle lane near the -90 deg gate
      { rInner: 156, rOuter: 228, startAngleDeg: -55, minAngleDeg: -72, maxAngleDeg: 15 },
      // Pushable glacial barrier in inner lane guarding the portal entry
      { rInner: 84, rOuter: 156, startAngleDeg: 45, minAngleDeg: 15, maxAngleDeg: 82 },
    ],
    ramps: [{ radius: 264, angleDeg: 115, boostPower: 1.05 }],
    gems: [
      { radius: 264, angleDeg: -35 },
      { radius: 264, angleDeg: 52 },
      { radius: 192, angleDeg: 25 },
      { radius: 192, angleDeg: -115 },
      { radius: 120, angleDeg: 140 },
    ],
    powerUps: [
      { radius: 264, angleDeg: 160, type: 'shield' },
      { radius: 192, angleDeg: 85, type: 'speed' },
    ],
  },
  {
    id: 58,
    chapter: 'Frozen Canyon',
    name: 'Twin Bridge Gorge',
    subtitle: 'Time counter-rotating ice platforms over dual deep chasms and slide past glacial blocks!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: -60, widthDeg: 62 }] },
      {
        radius: 156,
        gaps: [
          { centerDeg: 120, widthDeg: 48 },
          { centerDeg: -15, widthDeg: 46 },
        ],
      },
      { radius: 228, gaps: [{ centerDeg: 170, widthDeg: 46 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -15, rInner: 228, rOuter: 300 },
      { angleDeg: 55, rInner: 156, rOuter: 228 },
      { angleDeg: -145, rInner: 84, rOuter: 156 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 264, angleDeg: 40, holeRadius: 17 },
      { radius: 120, angleDeg: 35, holeRadius: 17 },
    ],
    chasms: [
      { rInner: 232, rOuter: 294, centerDeg: 115, widthDeg: 48 },
      { rInner: 160, rOuter: 222, centerDeg: -100, widthDeg: 46 },
      { rInner: 88, rOuter: 150, centerDeg: 165, widthDeg: 48 },
    ],
    rotatingPlatforms: [
      { radius: 264, radialHalfWidth: 34, widthDeg: 38, initialAngleDeg: 95, angularSpeedRad: 0.78 },
      { radius: 192, radialHalfWidth: 34, widthDeg: 38, initialAngleDeg: -120, angularSpeedRad: -0.85 },
      { radius: 120, radialHalfWidth: 33, widthDeg: 42, initialAngleDeg: 145, angularSpeedRad: 0.92 },
    ],
    movableBarriers: [
      { rInner: 228, rOuter: 300, startAngleDeg: -155, minAngleDeg: -185, maxAngleDeg: -115 },
      { rInner: 156, rOuter: 228, startAngleDeg: 155, minAngleDeg: 125, maxAngleDeg: 205 },
    ],
    ramps: [
      { radius: 264, angleDeg: -45, boostPower: 1.08 },
      { radius: 192, angleDeg: 20, boostPower: 1.05 },
    ],
    gems: [
      { radius: 264, angleDeg: -135 },
      { radius: 264, angleDeg: 155 },
      { radius: 192, angleDeg: -45 },
      { radius: 120, angleDeg: 95 },
      { radius: 120, angleDeg: -105 },
    ],
    powerUps: [
      { radius: 264, angleDeg: 75, type: 'shield' },
      { radius: 192, angleDeg: 100, type: 'speed' },
    ],
  },
  {
    id: 59,
    chapter: 'Frozen Canyon',
    name: 'Glacial Gateways',
    subtitle: 'Trigger crystal switches to slide massive glacial barriers and uncover a canyon vault!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: 15, widthDeg: 60 }] },
      { radius: 156, gaps: [{ centerDeg: -135, widthDeg: 48 }] },
      { radius: 228, gaps: [{ centerDeg: 85, widthDeg: 46 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 145, rInner: 228, rOuter: 300 },
      { angleDeg: -20, rInner: 156, rOuter: 228 },
      { angleDeg: 100, rInner: 84, rOuter: 156 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 264, angleDeg: -165, holeRadius: 17 },
      { radius: 192, angleDeg: 40, holeRadius: 17 },
    ],
    chasms: [
      { rInner: 232, rOuter: 294, centerDeg: 20, widthDeg: 50 },
      { rInner: 160, rOuter: 222, centerDeg: -85, widthDeg: 52 },
      { rInner: 88, rOuter: 150, centerDeg: -75, widthDeg: 50 },
    ],
    rotatingPlatforms: [
      { radius: 264, radialHalfWidth: 34, widthDeg: 38, initialAngleDeg: 0, angularSpeedRad: -0.82 },
      { radius: 192, radialHalfWidth: 34, widthDeg: 38, initialAngleDeg: -95, angularSpeedRad: 0.9 },
      { radius: 120, radialHalfWidth: 33, widthDeg: 42, initialAngleDeg: -60, angularSpeedRad: -0.95 },
    ],
    crystalSwitches: [
      { id: 'canyon_emerald', radius: 264, angleDeg: -140, color: 'emerald' },
      { id: 'canyon_gold', radius: 192, angleDeg: 140, color: 'gold' },
    ],
    movableBarriers: [
      { rInner: 228, rOuter: 300, startAngleDeg: 70, minAngleDeg: 55, maxAngleDeg: 122, triggerSwitchId: 'canyon_emerald' },
      { rInner: 156, rOuter: 228, startAngleDeg: -120, minAngleDeg: -150, maxAngleDeg: -60, triggerSwitchId: 'canyon_gold' },
      { rInner: 84, rOuter: 156, startAngleDeg: 45, minAngleDeg: 28, maxAngleDeg: 88 },
    ],
    secretCaves: [
      {
        angleDeg: -38,
        widthDeg: 25,
        outerRadius: 376,
        rareGems: [
          { radius: 338, angleOffsetDeg: -5.5, value: 10 },
          { radius: 352, angleOffsetDeg: 5.5, value: 15 },
        ],
      },
    ],
    ramps: [{ radius: 192, angleDeg: 10, boostPower: 1.08 }],
    gems: [
      { radius: 264, angleDeg: -50 },
      { radius: 264, angleDeg: 105 },
      { radius: 192, angleDeg: -165 },
      { radius: 120, angleDeg: 145 },
      { radius: 120, angleDeg: -20 },
    ],
    powerUps: [
      { radius: 264, angleDeg: -120, type: 'speed' },
      { radius: 192, angleDeg: 105, type: 'shield' },
    ],
  },
  {
    id: 60,
    chapter: 'Frozen Canyon',
    name: 'Spinning Crevasse',
    subtitle: 'Four-ring glacial gorge with rapid bridges, patrolling spikes & heavy sliding barriers!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: -110, widthDeg: 68 }] },
      { radius: 130, gaps: [{ centerDeg: 70, widthDeg: 52 }] },
      { radius: 188, gaps: [{ centerDeg: -35, widthDeg: 46 }] },
      { radius: 246, gaps: [{ centerDeg: 135, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 175, rInner: 246, rOuter: 300 },
      { angleDeg: 45, rInner: 188, rOuter: 246 },
      { angleDeg: -135, rInner: 130, rOuter: 188 },
      { angleDeg: 15, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: -165, holeRadius: 16 },
      { radius: 217, angleDeg: 175, holeRadius: 16 },
      { radius: 159, angleDeg: 120, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 250, rOuter: 295, centerDeg: 55, widthDeg: 52 },
      { rInner: 192, rOuter: 241, centerDeg: -105, widthDeg: 52 },
      { rInner: 134, rOuter: 183, centerDeg: 15, widthDeg: 54 },
      { rInner: 76, rOuter: 125, centerDeg: 150, widthDeg: 56 },
    ],
    rotatingPlatforms: [
      { radius: 273, radialHalfWidth: 28, widthDeg: 38, initialAngleDeg: 35, angularSpeedRad: 0.92 },
      { radius: 217, radialHalfWidth: 28, widthDeg: 38, initialAngleDeg: -120, angularSpeedRad: -0.96 },
      { radius: 159, radialHalfWidth: 28, widthDeg: 40, initialAngleDeg: 0, angularSpeedRad: 1.02 },
      { radius: 101, radialHalfWidth: 27, widthDeg: 44, initialAngleDeg: 135, angularSpeedRad: -1.08 },
    ],
    movableBarriers: [
      { rInner: 246, rOuter: 300, startAngleDeg: 112, minAngleDeg: 95, maxAngleDeg: 162 },
      { rInner: 188, rOuter: 246, startAngleDeg: -15, minAngleDeg: -50, maxAngleDeg: 28 },
      { rInner: 130, rOuter: 188, startAngleDeg: -65, minAngleDeg: -105, maxAngleDeg: -35 },
    ],
    spikes: [
      { radius: 217, angleDeg: 95, moveArcDeg: 12, speed: 1.9 },
      { radius: 101, angleDeg: -35, moveArcDeg: 14, speed: 2.0 },
    ],
    ramps: [
      { radius: 273, angleDeg: -15, boostPower: 1.08 },
      { radius: 159, angleDeg: -175, boostPower: 1.06 },
    ],
    gems: [
      { radius: 273, angleDeg: 12 },
      { radius: 217, angleDeg: -50 },
      { radius: 159, angleDeg: -95 },
      { radius: 101, angleDeg: 65 },
      { radius: 101, angleDeg: -150 },
    ],
    powerUps: [
      { radius: 273, angleDeg: -130, type: 'shield' },
      { radius: 159, angleDeg: 160, type: 'speed' },
    ],
  },
  {
    id: 61,
    chapter: 'Frozen Canyon',
    name: 'Abyssal Canyon Gauntlet',
    subtitle: 'Conquer the deepest glacial gorge — rotating bridges, switch-linked barriers & timed gates!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: 90, widthDeg: 68 }] },
      { radius: 130, gaps: [{ centerDeg: -85, widthDeg: 52 }] },
      {
        radius: 188,
        gaps: [
          { centerDeg: 35, widthDeg: 46 },
          { centerDeg: -150, widthDeg: 46 },
        ],
      },
      { radius: 246, gaps: [{ centerDeg: -15, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -145, rInner: 246, rOuter: 300 },
      { angleDeg: 115, rInner: 188, rOuter: 246 },
      { angleDeg: -20, rInner: 130, rOuter: 188 },
      { angleDeg: 165, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: 145, holeRadius: 16 },
      { radius: 217, angleDeg: 75, holeRadius: 16 },
      { radius: 159, angleDeg: 145, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 250, rOuter: 295, centerDeg: 35, widthDeg: 56 },
      { rInner: 192, rOuter: 241, centerDeg: -80, widthDeg: 54 },
      { rInner: 134, rOuter: 183, centerDeg: 75, widthDeg: 56 },
      { rInner: 76, rOuter: 125, centerDeg: -15, widthDeg: 58 },
    ],
    rotatingPlatforms: [
      { radius: 273, radialHalfWidth: 28, widthDeg: 38, initialAngleDeg: 15, angularSpeedRad: -1.0 },
      { radius: 217, radialHalfWidth: 28, widthDeg: 38, initialAngleDeg: -95, angularSpeedRad: 1.05 },
      { radius: 159, radialHalfWidth: 28, widthDeg: 40, initialAngleDeg: 60, angularSpeedRad: -1.1 },
      { radius: 101, radialHalfWidth: 27, widthDeg: 44, initialAngleDeg: -30, angularSpeedRad: 1.15 },
    ],
    crystalSwitches: [
      { id: 'gauntlet_violet', radius: 273, angleDeg: -175, color: 'violet' },
    ],
    movableBarriers: [
      { rInner: 246, rOuter: 300, startAngleDeg: -42, minAngleDeg: -70, maxAngleDeg: 12, triggerSwitchId: 'gauntlet_violet' },
      { rInner: 188, rOuter: 246, startAngleDeg: 15, minAngleDeg: -18, maxAngleDeg: 55 },
      { rInner: 130, rOuter: 188, startAngleDeg: -125, minAngleDeg: -165, maxAngleDeg: -95 },
    ],
    timedBarriers: [
      {
        kind: 'arc',
        radius: 72,
        centerDeg: 90,
        widthDeg: 68,
        periodSec: 4.6,
        openFraction: 0.58,
        phaseOffsetSec: 0,
      },
    ],
    secretCaves: [
      {
        angleDeg: 102,
        widthDeg: 26,
        outerRadius: 380,
        rareGems: [
          { radius: 340, angleOffsetDeg: -6.0, value: 15 },
          { radius: 356, angleOffsetDeg: 6.0, value: 20 },
        ],
      },
    ],
    spikes: [
      { radius: 217, angleDeg: 155, moveArcDeg: 14, speed: 2.0 },
    ],
    ramps: [
      { radius: 273, angleDeg: -125, boostPower: 1.1 },
      { radius: 159, angleDeg: -55, boostPower: 1.08 },
    ],
    gems: [
      { radius: 273, angleDeg: -18 },
      { radius: 217, angleDeg: -145 },
      { radius: 159, angleDeg: 10 },
      { radius: 101, angleDeg: -120 },
      { radius: 101, angleDeg: 130 },
      { radius: 101, angleDeg: 45 },
    ],
    powerUps: [
      { radius: 273, angleDeg: 82, type: 'shield' },
      { radius: 159, angleDeg: 180, type: 'speed' },
      { radius: 101, angleDeg: -70, type: 'shield' },
    ],
  },
  // --- Fresh Windbound Chasms Batch (Canyon 6..10, IDs 62..66) ---
  {
    id: 62,
    chapter: 'Frozen Canyon',
    name: 'Gusty Timberline',
    subtitle: 'Cross narrow oscillating ice bridges over deep chasms while riding periodic canyon wind gusts!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: -90, widthDeg: 64 }] },
      { radius: 156, gaps: [{ centerDeg: 90, widthDeg: 52 }] },
      { radius: 228, gaps: [{ centerDeg: -25, widthDeg: 48 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 145, rInner: 228, rOuter: 300 },
      { angleDeg: -140, rInner: 156, rOuter: 228 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [{ radius: 120, angleDeg: 155, holeRadius: 17 }],
    chasms: [
      { rInner: 232, rOuter: 294, centerDeg: 28, widthDeg: 54 },
      { rInner: 160, rOuter: 222, centerDeg: 155, widthDeg: 56 },
    ],
    rotatingPlatforms: [
      {
        radius: 264,
        radialHalfWidth: 23,
        widthDeg: 25,
        initialAngleDeg: 28,
        angularSpeedRad: 0,
        oscillateArcDeg: 26,
        oscillateSpeed: 1.18,
        phaseOffsetRad: 0,
        isNarrow: true,
      },
      {
        radius: 192,
        radialHalfWidth: 23,
        widthDeg: 25,
        initialAngleDeg: 155,
        angularSpeedRad: 0,
        oscillateArcDeg: 28,
        oscillateSpeed: 1.28,
        phaseOffsetRad: 1.5,
        isNarrow: true,
      },
    ],
    windGusts: [
      {
        rInner: 232,
        rOuter: 296,
        centerDeg: -45,
        widthDeg: 68,
        pushAngleDeg: 45,
        force: 265,
        periodSec: 4.8,
        activeFraction: 0.56,
        phaseOffsetSec: 0,
      },
      {
        rInner: 160,
        rOuter: 224,
        centerDeg: 55,
        widthDeg: 66,
        pushAngleDeg: 145,
        force: 280,
        periodSec: 5.0,
        activeFraction: 0.54,
        phaseOffsetSec: 2.1,
      },
    ],
    ramps: [{ radius: 264, angleDeg: 112, boostPower: 1.06 }],
    gems: [
      { radius: 264, angleDeg: -42 },
      { radius: 264, angleDeg: 78 },
      { radius: 192, angleDeg: 45 },
      { radius: 192, angleDeg: -105 },
      { radius: 120, angleDeg: 40 },
    ],
    powerUps: [
      { radius: 264, angleDeg: 175, type: 'shield' },
      { radius: 192, angleDeg: -20, type: 'speed' },
    ],
  },
  {
    id: 63,
    chapter: 'Frozen Canyon',
    name: 'Crosswind Ravine',
    subtitle: 'Battle opposing gale zones across narrow sliding bridges and uncover a windswept secret cave!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 84, gaps: [{ centerDeg: 45, widthDeg: 62 }] },
      {
        radius: 156,
        gaps: [
          { centerDeg: -130, widthDeg: 48 },
          { centerDeg: 15, widthDeg: 46 },
        ],
      },
      { radius: 228, gaps: [{ centerDeg: 145, widthDeg: 46 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -20, rInner: 228, rOuter: 300 },
      { angleDeg: 75, rInner: 156, rOuter: 228 },
      { angleDeg: -115, rInner: 84, rOuter: 156 },
    ],
    start: { radius: 264, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 264, angleDeg: 45, holeRadius: 17 },
      { radius: 120, angleDeg: -35, holeRadius: 17 },
    ],
    chasms: [
      { rInner: 232, rOuter: 294, centerDeg: 100, widthDeg: 58 },
      { rInner: 160, rOuter: 222, centerDeg: -65, widthDeg: 58 },
      { rInner: 88, rOuter: 150, centerDeg: 140, widthDeg: 56 },
    ],
    rotatingPlatforms: [
      {
        radius: 264,
        radialHalfWidth: 22,
        widthDeg: 24,
        initialAngleDeg: 100,
        angularSpeedRad: 0,
        oscillateArcDeg: 30,
        oscillateSpeed: 1.32,
        phaseOffsetRad: 0.4,
        isNarrow: true,
      },
      {
        radius: 192,
        radialHalfWidth: 22,
        widthDeg: 24,
        initialAngleDeg: -65,
        angularSpeedRad: 0,
        oscillateArcDeg: 30,
        oscillateSpeed: 1.38,
        phaseOffsetRad: 2.2,
        isNarrow: true,
      },
      {
        radius: 120,
        radialHalfWidth: 22,
        widthDeg: 26,
        initialAngleDeg: 140,
        angularSpeedRad: 0,
        oscillateArcDeg: 28,
        oscillateSpeed: 1.42,
        phaseOffsetRad: 1.1,
        isNarrow: true,
      },
    ],
    windGusts: [
      {
        rInner: 232,
        rOuter: 296,
        centerDeg: -145,
        widthDeg: 70,
        pushAngleDeg: -55,
        force: 295,
        periodSec: 4.5,
        activeFraction: 0.58,
        phaseOffsetSec: 0,
      },
      {
        rInner: 160,
        rOuter: 224,
        centerDeg: 155,
        widthDeg: 68,
        pushAngleDeg: -115,
        force: 305,
        periodSec: 4.7,
        activeFraction: 0.56,
        phaseOffsetSec: 1.8,
      },
      {
        rInner: 88,
        rOuter: 152,
        centerDeg: -5,
        widthDeg: 62,
        pushAngleDeg: 85,
        force: 270,
        periodSec: 4.4,
        activeFraction: 0.52,
        phaseOffsetSec: 0.9,
      },
    ],
    secretCaves: [
      {
        angleDeg: -165,
        widthDeg: 25,
        outerRadius: 376,
        rareGems: [
          { radius: 338, angleOffsetDeg: -5.5, value: 10 },
          { radius: 352, angleOffsetDeg: 5.5, value: 15 },
        ],
      },
    ],
    ramps: [{ radius: 264, angleDeg: -125, boostPower: 1.08 }],
    gems: [
      { radius: 264, angleDeg: -150 },
      { radius: 264, angleDeg: 170 },
      { radius: 192, angleDeg: -155 },
      { radius: 192, angleDeg: 35 },
      { radius: 120, angleDeg: 95 },
    ],
    powerUps: [
      { radius: 264, angleDeg: 15, type: 'shield' },
      { radius: 192, angleDeg: 110, type: 'speed' },
    ],
  },
  {
    id: 64,
    chapter: 'Frozen Canyon',
    name: 'Gale Bridge Crossing',
    subtitle: 'Four-ring windbound canyon — brace against gusts while timing sleek oscillating bridges!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: -120, widthDeg: 68 }] },
      { radius: 130, gaps: [{ centerDeg: 60, widthDeg: 52 }] },
      { radius: 188, gaps: [{ centerDeg: -45, widthDeg: 46 }] },
      { radius: 246, gaps: [{ centerDeg: 120, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 170, rInner: 246, rOuter: 300 },
      { angleDeg: 35, rInner: 188, rOuter: 246 },
      { angleDeg: -135, rInner: 130, rOuter: 188 },
      { angleDeg: 10, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: -155, holeRadius: 16 },
      { radius: 217, angleDeg: 165, holeRadius: 16 },
      { radius: 159, angleDeg: 115, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 250, rOuter: 295, centerDeg: 45, widthDeg: 60 },
      { rInner: 192, rOuter: 241, centerDeg: -105, widthDeg: 58 },
      { rInner: 134, rOuter: 183, centerDeg: 20, widthDeg: 60 },
      { rInner: 76, rOuter: 125, centerDeg: 155, widthDeg: 58 },
    ],
    rotatingPlatforms: [
      {
        radius: 273,
        radialHalfWidth: 21,
        widthDeg: 24,
        initialAngleDeg: 45,
        angularSpeedRad: 0,
        oscillateArcDeg: 32,
        oscillateSpeed: 1.38,
        phaseOffsetRad: 0,
        isNarrow: true,
      },
      {
        radius: 217,
        radialHalfWidth: 21,
        widthDeg: 24,
        initialAngleDeg: -105,
        angularSpeedRad: 0,
        oscillateArcDeg: 30,
        oscillateSpeed: 1.45,
        phaseOffsetRad: 1.8,
        isNarrow: true,
      },
      {
        radius: 159,
        radialHalfWidth: 21,
        widthDeg: 25,
        initialAngleDeg: 20,
        angularSpeedRad: 0,
        oscillateArcDeg: 32,
        oscillateSpeed: 1.48,
        phaseOffsetRad: 3.1,
        isNarrow: true,
      },
      {
        radius: 101,
        radialHalfWidth: 21,
        widthDeg: 28,
        initialAngleDeg: 155,
        angularSpeedRad: 0,
        oscillateArcDeg: 30,
        oscillateSpeed: 1.52,
        phaseOffsetRad: 0.7,
        isNarrow: true,
      },
    ],
    movableBarriers: [
      { rInner: 246, rOuter: 300, startAngleDeg: 98, minAngleDeg: 82, maxAngleDeg: 148 },
      { rInner: 188, rOuter: 246, startAngleDeg: -22, minAngleDeg: -56, maxAngleDeg: 18 },
    ],
    windGusts: [
      {
        rInner: 250,
        rOuter: 296,
        centerDeg: -15,
        widthDeg: 64,
        pushAngleDeg: 75,
        force: 315,
        periodSec: 4.4,
        activeFraction: 0.58,
        phaseOffsetSec: 0,
      },
      {
        rInner: 192,
        rOuter: 242,
        centerDeg: 95,
        widthDeg: 64,
        pushAngleDeg: -175,
        force: 320,
        periodSec: 4.6,
        activeFraction: 0.56,
        phaseOffsetSec: 1.7,
      },
      {
        rInner: 134,
        rOuter: 184,
        centerDeg: -75,
        widthDeg: 64,
        pushAngleDeg: 15,
        force: 310,
        periodSec: 4.2,
        activeFraction: 0.55,
        phaseOffsetSec: 2.9,
      },
    ],
    ramps: [
      { radius: 273, angleDeg: -38, boostPower: 1.08 },
      { radius: 159, angleDeg: -165, boostPower: 1.06 },
    ],
    gems: [
      { radius: 273, angleDeg: -5 },
      { radius: 217, angleDeg: -45 },
      { radius: 159, angleDeg: -90 },
      { radius: 101, angleDeg: 75 },
      { radius: 101, angleDeg: -155 },
    ],
    powerUps: [
      { radius: 273, angleDeg: -128, type: 'shield' },
      { radius: 159, angleDeg: 155, type: 'speed' },
    ],
  },
  {
    id: 65,
    chapter: 'Frozen Canyon',
    name: 'Howling Crevasse',
    subtitle: 'Trigger crystal switches amid howling wind tunnels, patrolling spikes & razor-thin moving bridges!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: 95, widthDeg: 66 }] },
      { radius: 130, gaps: [{ centerDeg: -80, widthDeg: 52 }] },
      {
        radius: 188,
        gaps: [
          { centerDeg: 40, widthDeg: 46 },
          { centerDeg: -145, widthDeg: 46 },
        ],
      },
      { radius: 246, gaps: [{ centerDeg: -20, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: -150, rInner: 246, rOuter: 300 },
      { angleDeg: 110, rInner: 188, rOuter: 246 },
      { angleDeg: -25, rInner: 130, rOuter: 188 },
      { angleDeg: 165, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: 145, holeRadius: 16 },
      { radius: 217, angleDeg: 72, holeRadius: 16 },
      { radius: 159, angleDeg: 145, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 250, rOuter: 295, centerDeg: 35, widthDeg: 62 },
      { rInner: 192, rOuter: 241, centerDeg: -75, widthDeg: 60 },
      { rInner: 134, rOuter: 183, centerDeg: 80, widthDeg: 62 },
      { rInner: 76, rOuter: 125, centerDeg: -15, widthDeg: 60 },
    ],
    rotatingPlatforms: [
      {
        radius: 273,
        radialHalfWidth: 20,
        widthDeg: 23,
        initialAngleDeg: 35,
        angularSpeedRad: 0,
        oscillateArcDeg: 34,
        oscillateSpeed: 1.48,
        phaseOffsetRad: 0.6,
        isNarrow: true,
      },
      {
        radius: 217,
        radialHalfWidth: 20,
        widthDeg: 23,
        initialAngleDeg: -75,
        angularSpeedRad: 0,
        oscillateArcDeg: 32,
        oscillateSpeed: 1.52,
        phaseOffsetRad: 2.4,
        isNarrow: true,
      },
      {
        radius: 159,
        radialHalfWidth: 20,
        widthDeg: 24,
        initialAngleDeg: 80,
        angularSpeedRad: 0,
        oscillateArcDeg: 34,
        oscillateSpeed: 1.56,
        phaseOffsetRad: 1.3,
        isNarrow: true,
      },
      {
        radius: 101,
        radialHalfWidth: 20,
        widthDeg: 27,
        initialAngleDeg: -15,
        angularSpeedRad: 0,
        oscillateArcDeg: 32,
        oscillateSpeed: 1.6,
        phaseOffsetRad: 3.7,
        isNarrow: true,
      },
    ],
    crystalSwitches: [
      { id: 'howl_emerald', radius: 273, angleDeg: -172, color: 'emerald' },
    ],
    movableBarriers: [
      { rInner: 246, rOuter: 300, startAngleDeg: -46, minAngleDeg: -74, maxAngleDeg: 8, triggerSwitchId: 'howl_emerald' },
      { rInner: 130, rOuter: 188, startAngleDeg: -122, minAngleDeg: -160, maxAngleDeg: -92 },
    ],
    windGusts: [
      {
        rInner: 250,
        rOuter: 296,
        centerDeg: 100,
        widthDeg: 66,
        pushAngleDeg: 10,
        force: 335,
        periodSec: 4.1,
        activeFraction: 0.6,
        phaseOffsetSec: 0,
      },
      {
        rInner: 192,
        rOuter: 242,
        centerDeg: -15,
        widthDeg: 66,
        pushAngleDeg: -105,
        force: 340,
        periodSec: 4.3,
        activeFraction: 0.58,
        phaseOffsetSec: 1.6,
      },
      {
        rInner: 134,
        rOuter: 184,
        centerDeg: 165,
        widthDeg: 64,
        pushAngleDeg: 75,
        force: 325,
        periodSec: 4.0,
        activeFraction: 0.56,
        phaseOffsetSec: 2.5,
      },
    ],
    spikes: [
      { radius: 217, angleDeg: 155, moveArcDeg: 13, speed: 2.0 },
      { radius: 101, angleDeg: -115, moveArcDeg: 13, speed: 2.1 },
    ],
    ramps: [
      { radius: 273, angleDeg: -122, boostPower: 1.1 },
      { radius: 159, angleDeg: -58, boostPower: 1.08 },
    ],
    gems: [
      { radius: 273, angleDeg: -12 },
      { radius: 217, angleDeg: -140 },
      { radius: 159, angleDeg: 15 },
      { radius: 101, angleDeg: 135 },
      { radius: 101, angleDeg: 45 },
    ],
    powerUps: [
      { radius: 273, angleDeg: 85, type: 'shield' },
      { radius: 159, angleDeg: -175, type: 'speed' },
      { radius: 101, angleDeg: -65, type: 'shield' },
    ],
  },
  {
    id: 66,
    chapter: 'Frozen Canyon',
    name: 'Tempest Canyon Summit',
    subtitle: 'The ultimate Frozen Canyon trial — fierce wind gusts, narrow bridges, timed gate & secret summit vault!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      { radius: 72, gaps: [{ centerDeg: -90, widthDeg: 68 }] },
      { radius: 130, gaps: [{ centerDeg: 85, widthDeg: 52 }] },
      {
        radius: 188,
        gaps: [
          { centerDeg: -35, widthDeg: 46 },
          { centerDeg: 150, widthDeg: 46 },
        ],
      },
      { radius: 246, gaps: [{ centerDeg: 20, widthDeg: 44 }] },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 145, rInner: 246, rOuter: 300 },
      { angleDeg: -110, rInner: 188, rOuter: 246 },
      { angleDeg: 25, rInner: 130, rOuter: 188 },
      { angleDeg: -165, rInner: 72, rOuter: 130 },
    ],
    start: { radius: 273, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 273, angleDeg: -145, holeRadius: 16 },
      { radius: 217, angleDeg: -72, holeRadius: 16 },
      { radius: 159, angleDeg: -145, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 250, rOuter: 295, centerDeg: -30, widthDeg: 64 },
      { rInner: 192, rOuter: 241, centerDeg: 80, widthDeg: 62 },
      { rInner: 134, rOuter: 183, centerDeg: -75, widthDeg: 64 },
      { rInner: 76, rOuter: 125, centerDeg: 20, widthDeg: 62 },
    ],
    rotatingPlatforms: [
      {
        radius: 273,
        radialHalfWidth: 20,
        widthDeg: 22,
        initialAngleDeg: -30,
        angularSpeedRad: 0,
        oscillateArcDeg: 35,
        oscillateSpeed: 1.55,
        phaseOffsetRad: 0,
        isNarrow: true,
      },
      {
        radius: 217,
        radialHalfWidth: 20,
        widthDeg: 22,
        initialAngleDeg: 80,
        angularSpeedRad: 0,
        oscillateArcDeg: 34,
        oscillateSpeed: 1.6,
        phaseOffsetRad: 1.7,
        isNarrow: true,
      },
      {
        radius: 159,
        radialHalfWidth: 20,
        widthDeg: 23,
        initialAngleDeg: -75,
        angularSpeedRad: 0,
        oscillateArcDeg: 35,
        oscillateSpeed: 1.62,
        phaseOffsetRad: 3.2,
        isNarrow: true,
      },
      {
        radius: 101,
        radialHalfWidth: 20,
        widthDeg: 26,
        initialAngleDeg: 20,
        angularSpeedRad: 0,
        oscillateArcDeg: 34,
        oscillateSpeed: 1.68,
        phaseOffsetRad: 0.9,
        isNarrow: true,
      },
    ],
    crystalSwitches: [
      { id: 'summit_gold', radius: 273, angleDeg: 175, color: 'gold' },
    ],
    movableBarriers: [
      { rInner: 246, rOuter: 300, startAngleDeg: 45, minAngleDeg: -10, maxAngleDeg: 75, triggerSwitchId: 'summit_gold' },
      { rInner: 188, rOuter: 246, startAngleDeg: -15, minAngleDeg: -55, maxAngleDeg: 20 },
    ],
    timedBarriers: [
      {
        kind: 'arc',
        radius: 72,
        centerDeg: -90,
        widthDeg: 68,
        periodSec: 4.5,
        openFraction: 0.58,
        phaseOffsetSec: 0,
      },
    ],
    windGusts: [
      {
        rInner: 250,
        rOuter: 296,
        centerDeg: 88,
        widthDeg: 68,
        pushAngleDeg: -2,
        force: 350,
        periodSec: 3.9,
        activeFraction: 0.62,
        phaseOffsetSec: 0,
      },
      {
        rInner: 192,
        rOuter: 242,
        centerDeg: 18,
        widthDeg: 66,
        pushAngleDeg: 108,
        force: 355,
        periodSec: 4.1,
        activeFraction: 0.6,
        phaseOffsetSec: 1.4,
      },
      {
        rInner: 134,
        rOuter: 184,
        centerDeg: -165,
        widthDeg: 66,
        pushAngleDeg: -75,
        force: 345,
        periodSec: 4.0,
        activeFraction: 0.58,
        phaseOffsetSec: 2.2,
      },
      {
        rInner: 76,
        rOuter: 126,
        centerDeg: 125,
        widthDeg: 64,
        pushAngleDeg: 35,
        force: 320,
        periodSec: 3.8,
        activeFraction: 0.55,
        phaseOffsetSec: 0.7,
      },
    ],
    secretCaves: [
      {
        angleDeg: -105,
        widthDeg: 26,
        outerRadius: 380,
        rareGems: [
          { radius: 340, angleOffsetDeg: -6.0, value: 15 },
          { radius: 356, angleOffsetDeg: 6.0, value: 20 },
        ],
      },
    ],
    spikes: [
      { radius: 217, angleDeg: -155, moveArcDeg: 14, speed: 2.05 },
    ],
    ramps: [
      { radius: 273, angleDeg: 125, boostPower: 1.1 },
      { radius: 159, angleDeg: 55, boostPower: 1.08 },
    ],
    gems: [
      { radius: 273, angleDeg: 18 },
      { radius: 217, angleDeg: 145 },
      { radius: 159, angleDeg: -10 },
      { radius: 101, angleDeg: 120 },
      { radius: 101, angleDeg: -130 },
      { radius: 101, angleDeg: -45 },
    ],
    powerUps: [
      { radius: 273, angleDeg: -82, type: 'shield' },
      { radius: 159, angleDeg: 180, type: 'speed' },
      { radius: 101, angleDeg: 70, type: 'shield' },
    ],
  },
  {
    id: 67,
    chapter: 'Frozen Canyon',
    name: "Frost Titan's Sanctum",
    subtitle: 'EPIC BOSS: Dodge hurled ice boulders & hit all 3 glowing Resonance Crystal Pillars to shatter the Frost Elemental!',
    isFrozenCanyon: true,
    initialAngleDeg: 0,
    rings: [
      {
        radius: 92,
        gaps: [
          { centerDeg: -90, widthDeg: 58 },
          { centerDeg: 90, widthDeg: 58 },
        ],
      },
      {
        radius: 188,
        gaps: [
          { centerDeg: 0, widthDeg: 54 },
          { centerDeg: 180, widthDeg: 54 },
          { centerDeg: -90, widthDeg: 46 },
        ],
      },
      { radius: 300, gaps: [] },
    ],
    radials: [
      { angleDeg: 45, rInner: 188, rOuter: 300 },
      { angleDeg: -135, rInner: 188, rOuter: 300 },
      { angleDeg: 145, rInner: 92, rOuter: 188 },
    ],
    start: { radius: 246, angleDeg: -90 },
    portal: { radius: 0, angleDeg: 0 },
    holes: [
      { radius: 246, angleDeg: -165, holeRadius: 16 },
      { radius: 140, angleDeg: 15, holeRadius: 16 },
    ],
    chasms: [
      { rInner: 204, rOuter: 288, centerDeg: 95, widthDeg: 56 },
      { rInner: 204, rOuter: 288, centerDeg: -35, widthDeg: 54 },
    ],
    rotatingPlatforms: [
      {
        radius: 246,
        radialHalfWidth: 26,
        widthDeg: 28,
        initialAngleDeg: 95,
        angularSpeedRad: 0,
        oscillateArcDeg: 28,
        oscillateSpeed: 1.32,
        phaseOffsetRad: 0.4,
        isNarrow: true,
      },
      {
        radius: 246,
        radialHalfWidth: 26,
        widthDeg: 28,
        initialAngleDeg: -35,
        angularSpeedRad: 0,
        oscillateArcDeg: 28,
        oscillateSpeed: 1.28,
        phaseOffsetRad: 2.1,
        isNarrow: true,
      },
    ],
    windGusts: [
      {
        rInner: 196,
        rOuter: 294,
        centerDeg: 155,
        widthDeg: 64,
        pushAngleDeg: 65,
        force: 315,
        periodSec: 4.4,
        activeFraction: 0.54,
        phaseOffsetSec: 0,
      },
      {
        rInner: 100,
        rOuter: 180,
        centerDeg: -155,
        widthDeg: 68,
        pushAngleDeg: -65,
        force: 285,
        periodSec: 4.6,
        activeFraction: 0.52,
        phaseOffsetSec: 1.9,
      },
    ],
    ramps: [
      { radius: 246, angleDeg: 18, boostPower: 1.12 },
      { radius: 140, angleDeg: -145, boostPower: 1.08 },
    ],
    gems: [
      { radius: 246, angleDeg: -120 },
      { radius: 246, angleDeg: 62 },
      { radius: 140, angleDeg: -45 },
      { radius: 140, angleDeg: 105 },
      { radius: 140, angleDeg: 175 },
    ],
    powerUps: [
      { radius: 246, angleDeg: -62, type: 'shield' },
      { radius: 246, angleDeg: 132, type: 'speed' },
      { radius: 140, angleDeg: 55, type: 'shield' },
      { radius: 140, angleDeg: -115, type: 'shield' },
    ],
    boss: {
      name: 'FROST ELEMENTAL',
      maxHp: 3,
      boulderIntervalSec: 3.1,
      boulderSpeed: 178,
      nodes: [
        { id: 'boss_node_cyan', radius: 140, angleDeg: -90, color: 'cyan' },
        { id: 'boss_node_gold', radius: 246, angleDeg: 148, color: 'gold' },
        { id: 'boss_node_emerald', radius: 140, angleDeg: 90, color: 'emerald' },
      ],
    },
  },
];
