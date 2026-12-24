import { CompiledLevel } from './types';
import { MAZE_UNIT_RADIUS, PENGUIN_RADIUS, PORTAL_RADIUS, WALL_HALF_THICK } from './levels';

export interface PenguinBody {
  /** World-space position relative to maze center (in canonical units) */
  wx: number;
  wy: number;
  /** Vertical height above the ice surface in world units (0 = grounded) */
  z: number;
  /** Vertical velocity in world units / sec */
  vz: number;
  /** World-space velocity (canonical units / sec) */
  vx: number;
  vy: number;
  /** Facing angle in radians (world space) */
  facingRad: number;
}

export interface PhysicsStepOptions {
  speedBoostActive?: boolean;
  ridingHusky?: boolean;
  hasShield?: boolean;
  shieldInvuln?: boolean;
  elapsedSec?: number;
  /** Optional Endless Blizzard collapsing outer radius (canonical units) */
  collapseRadius?: number;
}

export interface PhysicsEvents {
  wallBumpIntensity: number; // 0 if no bump, else 0..1
  fellHoleIndex: number; // -1 if none
  shieldSavedHoleIndex: number; // -1 if none
  fellChasmIndex: number; // -1 if none
  shieldSavedChasmIndex: number; // -1 if none
  fellCollapsedRing: boolean;
  shieldSavedCollapsedRing: boolean;
  hitSpikeIndex: number; // -1 if none
  shieldSavedSpikeIndex: number; // -1 if none
  hitRampIndex: number; // -1 if none
  landed: boolean;
  reachedPortal: boolean;
  collectedGems: number[];
  collectedPowerUps: number[];
  /** Indices of breakable glacial ice blocks smashed while riding the Husky companion */
  smashedBlockIndices: number[];
  /** True if penguin bumped a breakable ice block without riding the Husky */
  bumpedBreakableBlock: boolean;
  /** Indices of secret caves whose movable glacial wall just shattered/slid open */
  openedSecretCaves: number[];
  /** Rare gems collected inside secret caves */
  collectedRareGems: { caveIndex: number; gemIndex: number; value: number }[];
  /** Cave indices where the exclusive outfit relic was collected */
  collectedOutfitRelics: number[];
  /** Crystal pressure-plate switches activated this step */
  activatedSwitches: { index: number; id: string; color: 'emerald' | 'violet' | 'gold'; x: number; y: number }[];
  /** Time-crystal checkpoints collected in Time Attack mode */
  collectedTimeCrystals: { index: number; bonusSec: number; x: number; y: number }[];
  /** 0..1 intensity when pushing or sliding a movable glacial barrier */
  barrierSlideIntensity: number;
  /** 0..1 intensity of active wind gust affecting or sweeping near the penguin */
  windGustIntensity: number;
  /** 0..1 proximity to Frozen Canyon deep chasms (drives howling wind & creaking ice SFX) */
  chasmProximity: number;
  /** True while the penguin is gliding on a rotating or narrow oscillating ice bridge */
  onMovingBridge: boolean;
  /** Boss encounter events */
  hitBossNodeIndices: number[];
  bossAttackTelegraphed: boolean;
  bossBouldersLaunched: number;
  hitBoulderIndex: number;
  shieldSavedBoulderIndex: number;
  bossDefeatedNow: boolean;
  /** True while the penguin is inside an opened Secret Ice Cave alcove or Aurora Prism Cavern */
  inSecretCave: boolean;
  /** 0..1 depth inside a secret ice cave for cavern resonance audio */
  caveDepth01: number;
  slideSpeed: number;
  /** 0..1 danger proximity when sliding close to an abyss edge */
  abyssProximity: number;
  /** World-space (canonical) position of the closest abyss rim point when abyssProximity > 0 */
  nearestHoleEdgeWorld: { x: number; y: number } | null;
}

// Tuned icy sliding inertia & momentum parameters
const BASE_GRAVITY = 520; // canonical units / s^2
const BOOST_GRAVITY = 760; // snappier gliding acceleration during Speed Boost
const BASE_ICE_DRAG = 0.28; // low-friction ice damping for long smooth glides
const BOOST_ICE_DRAG = 0.18;
const BASE_MAX_SPEED = 460;
const BOOST_MAX_SPEED = 640;
const HUSKY_GRAVITY_MULT = 1.32; // Husky companion pulls faster across the ice!
const HUSKY_MAX_SPEED_MULT = 1.28;
const HUSKY_DRAG_MULT = 0.78;
const WALL_RESTITUTION = 0.3; // crisp ice-bounce on faster impacts
const RESTING_BOUNCE_THRESHOLD = 28; // zero micro-bounce below this impact speed
const WALL_SLIDE_FRICTION = 0.014; // ultra-slick tangential wall glide
const WALL_ROTATION_COUPLING = 0.085; // rotating walls impart gentle tangential momentum
const AIR_GRAVITY = 24.5; // world units / s^2 for crisp ramp airtime
const RAMP_LAUNCH_VZ = 11.4; // vertical launch speed off ice ramps
const SUBSTEPS = 10;
const RELAX_PASSES = 2;

function normAngle0To2Pi(a: number): number {
  let r = a % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r;
}

function angleInArc(theta: number, startRad: number, endRad: number): boolean {
  if (endRad - startRad >= Math.PI * 2 - 0.001) return true;
  const t = normAngle0To2Pi(theta);
  if (endRad <= Math.PI * 2) {
    return t >= startRad && t <= endRad;
  }
  return t >= startRad || t <= endRad - Math.PI * 2;
}

/**
 * Advances the penguin physics in canonical coordinates (maze center = 0,0)
 * against the rotating circular labyrinth with smooth icy sliding inertia,
 * curved-wall momentum conservation, ice ramp aerial launches, moving spike
 * hazards, secret cave movable glacial walls, switch gates, timed crystal
 * barriers, time-crystal checkpoints, Frozen Canyon chasms/bridges/barriers,
 * breakable glacial ice blocks (smashable while riding the Husky companion),
 * Endless Blizzard collapsing rings, and power-up / shield interactions.
 */
export function stepMazePhysics(
  body: PenguinBody,
  level: CompiledLevel,
  mazeAngle: number,
  mazeAngVel: number,
  dt: number,
  options: PhysicsStepOptions = {}
): PhysicsEvents {
  const events: PhysicsEvents = {
    wallBumpIntensity: 0,
    fellHoleIndex: -1,
    shieldSavedHoleIndex: -1,
    fellChasmIndex: -1,
    shieldSavedChasmIndex: -1,
    fellCollapsedRing: false,
    shieldSavedCollapsedRing: false,
    hitSpikeIndex: -1,
    shieldSavedSpikeIndex: -1,
    hitRampIndex: -1,
    landed: false,
    reachedPortal: false,
    collectedGems: [],
    collectedPowerUps: [],
    smashedBlockIndices: [],
    bumpedBreakableBlock: false,
    openedSecretCaves: [],
    collectedRareGems: [],
    collectedOutfitRelics: [],
    activatedSwitches: [],
    collectedTimeCrystals: [],
    barrierSlideIntensity: 0,
    windGustIntensity: 0,
    chasmProximity: 0,
    onMovingBridge: false,
    hitBossNodeIndices: [],
    bossAttackTelegraphed: false,
    bossBouldersLaunched: 0,
    hitBoulderIndex: -1,
    shieldSavedBoulderIndex: -1,
    bossDefeatedNow: false,
    inSecretCave: false,
    caveDepth01: 0,
    slideSpeed: 0,
    abyssProximity: 0,
    nearestHoleEdgeWorld: null,
  };

  const boost = Boolean(options.speedBoostActive);
  let ridingHusky = Boolean(options.ridingHusky);
  let hasShield = Boolean(options.hasShield);
  let shieldInvuln = Boolean(options.shieldInvuln);
  const elapsedSec = options.elapsedSec ?? 0;
  const collapseRadius = options.collapseRadius ?? 0;

  const gravity = (boost ? BOOST_GRAVITY : BASE_GRAVITY) * (ridingHusky ? HUSKY_GRAVITY_MULT : 1.0);
  const iceDrag = (boost ? BOOST_ICE_DRAG : BASE_ICE_DRAG) * (ridingHusky ? HUSKY_DRAG_MULT : 1.0);
  const maxSpeed = (boost ? BOOST_MAX_SPEED : BASE_MAX_SPEED) * (ridingHusky ? HUSKY_MAX_SPEED_MULT : 1.0);

  const clampedDt = Math.min(dt, 0.05);
  const subDt = clampedDt / SUBSTEPS;
  const colDist = PENGUIN_RADIUS + WALL_HALF_THICK;
  const dragFactor = Math.exp(-iceDrag * subDt);

  const cosA = Math.cos(mazeAngle);
  const sinA = Math.sin(mazeAngle);

  // Tick ramp cooldowns
  for (let i = 0; i < level.ramps.length; i++) {
    if (level.ramps[i].cooldown > 0) {
      level.ramps[i].cooldown = Math.max(0, level.ramps[i].cooldown - clampedDt);
    }
  }

  // Update patrolling crystal spike positions smoothly along their ring arc
  for (let i = 0; i < level.spikes.length; i++) {
    const sp = level.spikes[i];
    const ang = sp.baseAngleRad + Math.sin(elapsedSec * sp.speed + sp.phase) * sp.moveArcRad;
    sp.x = Math.cos(ang) * sp.baseRadius;
    sp.y = Math.sin(ang) * sp.baseRadius;
  }

  // Update rhythmic Timed Crystal Barriers (smoothly cycle between solid & phased open)
  for (let i = 0; i < level.timedBarriers.length; i++) {
    const tb = level.timedBarriers[i];
    const cyclePos = ((elapsedSec + tb.phaseOffsetSec) % tb.periodSec + tb.periodSec) % tb.periodSec;
    const phase01 = cyclePos / tb.periodSec;
    tb.isOpen = phase01 < tb.openFraction;
    const targetOpen = tb.isOpen ? 1 : 0;
    tb.openAmount += (targetOpen - tb.openAmount) * Math.min(1, clampedDt * 12);
    const timeToClose = (tb.openFraction - phase01) * tb.periodSec;
    tb.warningClose = tb.isOpen && timeToClose > 0 && timeToClose < 0.85;
  }

  // Tick switch gate retract animations
  for (let i = 0; i < level.switchGates.length; i++) {
    const sg = level.switchGates[i];
    if (sg.opened && sg.openAnim < 1) {
      sg.openAnim = Math.min(1, sg.openAnim + clampedDt * 2.2);
    }
  }

  // Advance Frozen Canyon Rotating & Oscillating Narrow Ice Bridge Platforms
  for (let i = 0; i < level.rotatingPlatforms.length; i++) {
    const rp = level.rotatingPlatforms[i];
    if (rp.oscillateArcRad > 0.001) {
      const arg = elapsedSec * rp.oscillateSpeed + rp.phaseOffsetRad;
      rp.angleRad = normAngle0To2Pi(rp.baseAngleRad + Math.sin(arg) * rp.oscillateArcRad);
      rp.currentAngularVel = Math.cos(arg) * rp.oscillateArcRad * rp.oscillateSpeed;
    } else {
      rp.angleRad = normAngle0To2Pi(rp.angleRad + rp.angularSpeedRad * clampedDt);
      rp.currentAngularVel = rp.angularSpeedRad;
    }
  }

  // Advance Periodic Directional Wind Gust Zones (smooth swell/subside + telegraph window)
  let maxAmbientGust = 0;
  for (let i = 0; i < level.windGusts.length; i++) {
    const wg = level.windGusts[i];
    const cyclePos = ((elapsedSec + wg.phaseOffsetSec) % wg.periodSec + wg.periodSec) % wg.periodSec;
    const phase01 = cyclePos / wg.periodSec;
    if (phase01 < wg.activeFraction) {
      // Smooth sine-bell swell during active gust window
      const activeT = phase01 / wg.activeFraction;
      const ramp =
        activeT < 0.16
          ? activeT / 0.16
          : activeT > 0.84
            ? (1 - activeT) / 0.16
            : 1.0;
      wg.gustStrength = Math.max(0, Math.min(1, ramp));
      wg.telegraphing = false;
    } else {
      wg.gustStrength = 0;
      const timeUntilGust = (1 - phase01) * wg.periodSec;
      wg.telegraphing = timeUntilGust < 0.75;
    }
    if (wg.gustStrength > maxAmbientGust) {
      maxAmbientGust = wg.gustStrength;
    }
  }
  events.windGustIntensity = maxAmbientGust * 0.35;

  // Advance Frozen Canyon Movable Glacial Barriers (gliding along their radial arc tracks)
  for (let i = 0; i < level.movableBarriers.length; i++) {
    const mb = level.movableBarriers[i];
    if (mb.triggeredOpen) {
      // Smoothly drive toward maxAngleRad when triggered by a crystal switch
      const diff = mb.maxAngleRad - mb.angleRad;
      if (Math.abs(diff) > 0.005) {
        mb.angleRad += Math.sign(diff) * Math.min(Math.abs(diff), clampedDt * 1.45);
        events.barrierSlideIntensity = Math.max(events.barrierSlideIntensity, 0.75);
      }
      mb.angularVel = 0;
    } else if (Math.abs(mb.angularVel) > 0.001) {
      const prev = mb.angleRad;
      mb.angleRad = Math.max(mb.minAngleRad, Math.min(mb.maxAngleRad, mb.angleRad + mb.angularVel * clampedDt));
      if (mb.angleRad === mb.minAngleRad || mb.angleRad === mb.maxAngleRad) {
        mb.angularVel *= 0.2;
      } else {
        mb.angularVel *= Math.exp(-3.4 * clampedDt);
      }
      const moved = Math.abs(mb.angleRad - prev) / Math.max(0.001, clampedDt);
      if (moved > 0.08) {
        events.barrierSlideIntensity = Math.max(events.barrierSlideIntensity, Math.min(1, moved * 0.9));
      }
    }
    const cs = Math.cos(mb.angleRad);
    const sn = Math.sin(mb.angleRad);
    mb.x1 = cs * mb.rInner;
    mb.y1 = sn * mb.rInner;
    mb.x2 = cs * mb.rOuter;
    mb.y2 = sn * mb.rOuter;
  }

  // Advance Frozen Canyon Frost Elemental Boss AI, telegraphs & hurled ice boulders
  if (level.boss) {
    const boss = level.boss;
    const plx = body.wx * cosA + body.wy * sinA;
    const ply = -body.wx * sinA + body.wy * cosA;
    const targetAng = Math.atan2(ply, plx);

    for (let i = 0; i < boss.nodes.length; i++) {
      if (boss.nodes[i].beamTimer > 0) {
        boss.nodes[i].beamTimer = Math.max(0, boss.nodes[i].beamTimer - clampedDt);
      }
    }

    if (boss.staggerTimer > 0) {
      boss.staggerTimer = Math.max(0, boss.staggerTimer - clampedDt);
    }
    if (boss.throwAnimTimer > 0) {
      boss.throwAnimTimer = Math.max(0, boss.throwAnimTimer - clampedDt);
    }

    if (!boss.defeated) {
      // Smoothly turn Frost Elemental to face the penguin
      let angDiff = targetAng - boss.facingRad;
      while (angDiff > Math.PI) angDiff -= Math.PI * 2;
      while (angDiff < -Math.PI) angDiff += Math.PI * 2;
      boss.facingRad += angDiff * Math.min(1, clampedDt * 3.4);

      // Tick attack cooldown & spawn telegraphed boulder volleys
      if (boss.staggerTimer <= 0 && boss.telegraphs.length === 0) {
        boss.attackCooldown -= clampedDt;
        if (boss.attackCooldown <= 0) {
          const count = boss.phase === 1 ? 1 : boss.phase === 2 ? 2 : 3;
          const spreadRad = boss.phase === 2 ? 0.44 : 0.50;
          const teleDur = boss.phase === 3 ? 0.92 : 1.08;
          for (let k = 0; k < count; k++) {
            const offset = count === 1 ? 0 : (k - (count - 1) * 0.5) * spreadRad;
            boss.telegraphs.push({
              angleRad: targetAng + offset,
              timer: teleDur,
              duration: teleDur,
            });
          }
          const phaseScale = boss.phase === 1 ? 1.0 : boss.phase === 2 ? 0.84 : 0.72;
          boss.attackCooldown = Math.max(1.85, boss.boulderIntervalSec * phaseScale);
          events.bossAttackTelegraphed = true;
        }
      }

      // Tick active telegraphs and launch hurled ice boulders when telegraph completes
      for (let i = boss.telegraphs.length - 1; i >= 0; i--) {
        const tg = boss.telegraphs[i];
        tg.timer -= clampedDt;
        if (tg.timer <= 0) {
          const spd = boss.boulderSpeed * (1 + (boss.phase - 1) * 0.14);
          const dirX = Math.cos(tg.angleRad);
          const dirY = Math.sin(tg.angleRad);
          boss.boulders.push({
            id: boss.nextBoulderId++,
            x: dirX * 48,
            y: dirY * 48,
            vx: dirX * spd,
            vy: dirY * spd,
            r: 17,
            age: 0,
            maxAge: 3.4,
            spin: 0,
          });
          boss.telegraphs.splice(i, 1);
          boss.throwAnimTimer = 0.52;
          events.bossBouldersLaunched++;
        }
      }
    }

    // Step hurled ice boulders radially outward across the arena
    for (let i = boss.boulders.length - 1; i >= 0; i--) {
      const b = boss.boulders[i];
      b.x += b.vx * clampedDt;
      b.y += b.vy * clampedDt;
      b.age += clampedDt;
      b.spin += clampedDt * 6.5;
      if (b.age >= b.maxAge || Math.hypot(b.x, b.y) > MAZE_UNIT_RADIUS + 20) {
        boss.boulders.splice(i, 1);
      }
    }
  }

  // Step vertical airborne height & landing
  const wasAirborne = body.z > 0.02;
  if (body.z > 0 || body.vz > 0) {
    body.vz -= AIR_GRAVITY * clampedDt;
    body.z += body.vz * clampedDt;
    if (body.z <= 0) {
      body.z = 0;
      body.vz = 0;
      if (wasAirborne) {
        events.landed = true;
      }
    }
  }

  for (let s = 0; s < SUBSTEPS; s++) {
    // 1. Apply downward world gravity & smooth exponential icy drag
    body.vy += gravity * subDt;

    // 1b. Apply active Frozen Canyon directional Wind Gust zones
    if (level.windGusts.length > 0) {
      const curLx = body.wx * cosA + body.wy * sinA;
      const curLy = -body.wx * sinA + body.wy * cosA;
      const curR = Math.hypot(curLx, curLy);
      const curTheta = normAngle0To2Pi(Math.atan2(curLy, curLx));
      for (let wIdx = 0; wIdx < level.windGusts.length; wIdx++) {
        const wg = level.windGusts[wIdx];
        if (wg.gustStrength <= 0.03) continue;
        if (curR >= wg.rInner - 8 && curR <= wg.rOuter + 8 && angleInArc(curTheta, wg.startRad, wg.endRad)) {
          const localAx = wg.pushDirX * wg.force * wg.gustStrength;
          const localAy = wg.pushDirY * wg.force * wg.gustStrength;
          // Transform maze-local wind force into world space
          const worldAx = localAx * cosA - localAy * sinA;
          const worldAy = localAx * sinA + localAy * cosA;
          body.vx += worldAx * subDt;
          body.vy += worldAy * subDt;
          if (wg.gustStrength > events.windGustIntensity) {
            events.windGustIntensity = wg.gustStrength;
          }
        }
      }
    }

    body.vx *= dragFactor;
    body.vy *= dragFactor;

    const spd = Math.hypot(body.vx, body.vy);
    if (spd > maxSpeed) {
      const k = maxSpeed / spd;
      body.vx *= k;
      body.vy *= k;
    }

    // 2. Integrate world position
    body.wx += body.vx * subDt;
    body.wy += body.vy * subDt;

    // 3. Transform into maze-local frame
    let lx = body.wx * cosA + body.wy * sinA;
    let ly = -body.wx * sinA + body.wy * cosA;
    let lvx = body.vx * cosA + body.vy * sinA;
    let lvy = -body.vx * sinA + body.vy * cosA;

    // 4. Multi-pass collision relaxation against arcs & radial walls for butter-smooth corner glides
    for (let pass = 0; pass < RELAX_PASSES; pass++) {
      // 4a. Concentric ring arcs
      for (let i = 0; i < level.arcs.length; i++) {
        const arc = level.arcs[i];
        const r = Math.hypot(lx, ly);
        const theta = r > 1e-5 ? Math.atan2(ly, lx) : 0;

        let cx: number;
        let cy: number;
        if (angleInArc(theta, arc.startRad, arc.endRad)) {
          if (r > 1e-5) {
            cx = (lx / r) * arc.radius;
            cy = (ly / r) * arc.radius;
          } else {
            cx = arc.radius;
            cy = 0;
          }
        } else {
          // Rounded endcaps at startRad and endRad
          const sx = Math.cos(arc.startRad) * arc.radius;
          const sy = Math.sin(arc.startRad) * arc.radius;
          const ex = Math.cos(arc.endRad) * arc.radius;
          const ey = Math.sin(arc.endRad) * arc.radius;
          const ds = (lx - sx) * (lx - sx) + (ly - sy) * (ly - sy);
          const de = (lx - ex) * (lx - ex) + (ly - ey) * (ly - ey);
          if (ds <= de) {
            cx = sx;
            cy = sy;
          } else {
            cx = ex;
            cy = ey;
          }
        }

        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq < colDist * colDist) {
          let nx: number;
          let ny: number;
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            nx = dx / dist;
            ny = dy / dist;
          } else {
            const invR = r > 1e-5 ? 1 / r : 1;
            nx = -lx * invR;
            ny = -ly * invR;
          }

          const pen = colDist - dist;
          lx += nx * pen;
          ly += ny * pen;

          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;

          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;

            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;

            const tangDamp = vt * WALL_SLIDE_FRICTION;
            const wallTang = wvx * tx + wvy * ty;
            lvx += tx * (-tangDamp + (wallTang - vt) * WALL_ROTATION_COUPLING * subDt * 60);
            lvy += ty * (-tangDamp + (wallTang - vt) * WALL_ROTATION_COUPLING * subDt * 60);

            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.18 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      }

      // 4b. Radial spoke walls
      for (let i = 0; i < level.radials.length; i++) {
        const rw = level.radials[i];
        const segDx = rw.x2 - rw.x1;
        const segDy = rw.y2 - rw.y1;
        const segLenSq = segDx * segDx + segDy * segDy;
        let t = 0;
        if (segLenSq > 1e-6) {
          t = ((lx - rw.x1) * segDx + (ly - rw.y1) * segDy) / segLenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const cx = rw.x1 + t * segDx;
        const cy = rw.y1 + t * segDy;
        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;

        if (distSq < colDist * colDist) {
          const dist = Math.sqrt(distSq);
          let nx: number;
          let ny: number;
          if (dist > 1e-5) {
            nx = dx / dist;
            ny = dy / dist;
          } else {
            nx = -Math.sin(rw.angleRad);
            ny = Math.cos(rw.angleRad);
          }

          const pen = colDist - dist;
          lx += nx * pen;
          ly += ny * pen;

          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;

          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;

            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;

            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.18 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      }

      // 4c. Closed Secret Cave Movable Glacial Walls (collide until bumped fast or lingered near!)
      for (let i = 0; i < level.secretCaves.length; i++) {
        const cave = level.secretCaves[i];
        if (cave.opened) continue;
        const arc = cave.gateArc;
        const r = Math.hypot(lx, ly);
        const theta = r > 1e-5 ? Math.atan2(ly, lx) : 0;

        let cx: number;
        let cy: number;
        if (angleInArc(theta, arc.startRad, arc.endRad)) {
          if (r > 1e-5) {
            cx = (lx / r) * arc.radius;
            cy = (ly / r) * arc.radius;
          } else {
            cx = arc.radius;
            cy = 0;
          }
        } else {
          const sx = Math.cos(arc.startRad) * arc.radius;
          const sy = Math.sin(arc.startRad) * arc.radius;
          const ex = Math.cos(arc.endRad) * arc.radius;
          const ey = Math.sin(arc.endRad) * arc.radius;
          const ds = (lx - sx) * (lx - sx) + (ly - sy) * (ly - sy);
          const de = (lx - ex) * (lx - ex) + (ly - ey) * (ly - ey);
          if (ds <= de) {
            cx = sx;
            cy = sy;
          } else {
            cx = ex;
            cy = ey;
          }
        }

        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq < colDist * colDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? dx / dist : -lx / Math.max(1e-5, r);
          const ny = dist > 1e-5 ? dy / dist : -ly / Math.max(1e-5, r);

          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;
          const impactSpeed = vn < 0 ? -vn : 0;

          // Shatter & slide open on decent-speed bump!
          if (impactSpeed >= 62 || Math.hypot(lvx, lvy) >= 135) {
            cave.opened = true;
            if (!events.openedSecretCaves.includes(i)) {
              events.openedSecretCaves.push(i);
            }
            continue;
          }

          // Otherwise resolve solid collision while charging linger timer
          const pen = colDist - dist;
          lx += nx * pen;
          ly += ny * pen;
          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;
            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;
            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.14 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      }
      // 4d. Closed Switch Gates & Timed Crystal Barriers (act as solid crystal walls while closed)
      const collideArcSolid = (arc: { radius: number; startRad: number; endRad: number }) => {
        const r = Math.hypot(lx, ly);
        const theta = r > 1e-5 ? Math.atan2(ly, lx) : 0;
        let cx: number;
        let cy: number;
        if (angleInArc(theta, arc.startRad, arc.endRad)) {
          if (r > 1e-5) {
            cx = (lx / r) * arc.radius;
            cy = (ly / r) * arc.radius;
          } else {
            cx = arc.radius;
            cy = 0;
          }
        } else {
          const sx = Math.cos(arc.startRad) * arc.radius;
          const sy = Math.sin(arc.startRad) * arc.radius;
          const ex = Math.cos(arc.endRad) * arc.radius;
          const ey = Math.sin(arc.endRad) * arc.radius;
          const ds = (lx - sx) * (lx - sx) + (ly - sy) * (ly - sy);
          const de = (lx - ex) * (lx - ex) + (ly - ey) * (ly - ey);
          if (ds <= de) {
            cx = sx;
            cy = sy;
          } else {
            cx = ex;
            cy = ey;
          }
        }
        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq < colDist * colDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? dx / dist : -lx / Math.max(1e-5, r);
          const ny = dist > 1e-5 ? dy / dist : -ly / Math.max(1e-5, r);
          const pen = colDist - dist;
          lx += nx * pen;
          ly += ny * pen;
          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;
            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;
            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.16 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      };

      const collideRadialSolid = (rw: {
        angleRad: number;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
      }) => {
        const segDx = rw.x2 - rw.x1;
        const segDy = rw.y2 - rw.y1;
        const segLenSq = segDx * segDx + segDy * segDy;
        let t = 0;
        if (segLenSq > 1e-6) {
          t = ((lx - rw.x1) * segDx + (ly - rw.y1) * segDy) / segLenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const cx = rw.x1 + t * segDx;
        const cy = rw.y1 + t * segDy;
        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        if (distSq < colDist * colDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? dx / dist : -Math.sin(rw.angleRad);
          const ny = dist > 1e-5 ? dy / dist : Math.cos(rw.angleRad);
          const pen = colDist - dist;
          lx += nx * pen;
          ly += ny * pen;
          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;
            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;
            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.16 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      };

      for (let i = 0; i < level.switchGates.length; i++) {
        const sg = level.switchGates[i];
        if (sg.opened) continue;
        if (sg.kind === 'arc' && sg.arc) collideArcSolid(sg.arc);
        else if (sg.kind === 'radial' && sg.radial) collideRadialSolid(sg.radial);
      }

      for (let i = 0; i < level.timedBarriers.length; i++) {
        const tb = level.timedBarriers[i];
        if (tb.isOpen) continue;
        if (tb.kind === 'arc' && tb.arc) collideArcSolid(tb.arc);
        else if (tb.kind === 'radial' && tb.radial) collideRadialSolid(tb.radial);
      }

      // 4e. Frozen Canyon Movable Glacial Barriers (solid radial blocks that slide when pushed!)
      for (let i = 0; i < level.movableBarriers.length; i++) {
        const mb = level.movableBarriers[i];
        const segDx = mb.x2 - mb.x1;
        const segDy = mb.y2 - mb.y1;
        const segLenSq = segDx * segDx + segDy * segDy;
        let t = 0;
        if (segLenSq > 1e-6) {
          t = ((lx - mb.x1) * segDx + (ly - mb.y1) * segDy) / segLenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const cx = mb.x1 + t * segDx;
        const cy = mb.y1 + t * segDy;
        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        const mbColDist = colDist + 2;
        if (distSq < mbColDist * mbColDist) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? dx / dist : -Math.sin(mb.angleRad);
          const ny = dist > 1e-5 ? dy / dist : Math.cos(mb.angleRad);
          const pen = mbColDist - dist;
          lx += nx * pen;
          ly += ny * pen;

          // Impart angular push velocity to the movable barrier along its arc track!
          if (!mb.triggeredOpen && pass === 0) {
            const midR = (mb.rInner + mb.rOuter) * 0.5;
            const tangX = -Math.sin(mb.angleRad);
            const tangY = Math.cos(mb.angleRad);
            // Push direction is opposite to surface normal (penguin pushing into barrier)
            const pushDot = -(nx * tangX + ny * tangY);
            const relPushSpeed = Math.max(25, -(lvx * nx + lvy * ny) + 45);
            const angPush = (pushDot * relPushSpeed) / Math.max(80, midR);
            mb.angularVel = Math.max(-1.6, Math.min(1.6, mb.angularVel + angPush * subDt * 9.5));
          }

          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION * 0.55;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;
            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;
            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 240);
              if (bump > 0.16 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
            }
          }
        }
      }

      // 4f. Frost Elemental central ice barrier dome (blocks the exit portal until boss is defeated!)
      if (level.boss && !level.boss.defeated) {
        const bossBarrierR = 54 + PENGUIN_RADIUS;
        const distSq = lx * lx + ly * ly;
        if (distSq < bossBarrierR * bossBarrierR) {
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? lx / dist : 0;
          const ny = dist > 1e-5 ? ly / dist : -1;
          lx = nx * bossBarrierR;
          ly = ny * bossBarrierR;
          const vn = lvx * nx + lvy * ny;
          if (vn < 0) {
            const impactSpeed = -vn;
            lvx += nx * -1.35 * vn + nx * 70;
            lvy += ny * -1.35 * vn + ny * 70;
            if (pass === 0) {
              events.wallBumpIntensity = Math.max(events.wallBumpIntensity, Math.min(1, impactSpeed / 190));
            }
          }
        }
      }

      // 4g. Breakable Glacial Ice Blocks (Husky smashes straight through on contact; solid barrier otherwise!)
      for (let i = 0; i < level.breakableBlocks.length; i++) {
        const bb = level.breakableBlocks[i];
        if (bb.broken) continue;
        const segDx = bb.x2 - bb.x1;
        const segDy = bb.y2 - bb.y1;
        const segLenSq = segDx * segDx + segDy * segDy;
        let t = 0;
        if (segLenSq > 1e-6) {
          t = ((lx - bb.x1) * segDx + (ly - bb.y1) * segDy) / segLenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const cx = bb.x1 + t * segDx;
        const cy = bb.y1 + t * segDy;
        const dx = lx - cx;
        const dy = ly - cy;
        const distSq = dx * dx + dy * dy;
        const bbColDist = colDist + 3;
        if (distSq < bbColDist * bbColDist) {
          if (ridingHusky) {
            bb.broken = true;
            if (!events.smashedBlockIndices.includes(i)) {
              events.smashedBlockIndices.push(i);
            }
            continue;
          }
          const dist = Math.sqrt(distSq);
          const nx = dist > 1e-5 ? dx / dist : -Math.sin(bb.angleRad);
          const ny = dist > 1e-5 ? dy / dist : Math.cos(bb.angleRad);
          const pen = bbColDist - dist;
          lx += nx * pen;
          ly += ny * pen;
          const wvx = -mazeAngVel * cy;
          const wvy = mazeAngVel * cx;
          const rvx = lvx - wvx;
          const rvy = lvy - wvy;
          const vn = rvx * nx + rvy * ny;
          if (vn < 0) {
            const tx = -ny;
            const ty = nx;
            const vt = rvx * tx + rvy * ty;
            const impactSpeed = -vn;
            const restitution = impactSpeed < RESTING_BOUNCE_THRESHOLD ? 0 : WALL_RESTITUTION;
            const normalImp = -(1 + restitution) * vn;
            lvx += nx * normalImp;
            lvy += ny * normalImp;
            const tangDamp = vt * WALL_SLIDE_FRICTION;
            lvx -= tx * tangDamp;
            lvy -= ty * tangDamp;
            if (pass === 0) {
              const bump = Math.min(1, impactSpeed / 220);
              if (bump > 0.16 && bump > events.wallBumpIntensity) {
                events.wallBumpIntensity = bump;
              }
              if (impactSpeed > 40) {
                events.bumpedBreakableBlock = true;
              }
            }
          }
        }
      }
    }

    // 5. Transform back to world space
    body.wx = lx * cosA - ly * sinA;
    body.wy = lx * sinA + ly * cosA;
    body.vx = lvx * cosA - lvy * sinA;
    body.vy = lvx * sinA + lvy * cosA;

    // 6. Check portal reach (local space — locked while Frost Elemental Boss is still alive!)
    if (!level.boss || level.boss.defeated) {
      const pdx = lx - level.portalLocal.x;
      const pdy = ly - level.portalLocal.y;
      if (pdx * pdx + pdy * pdy <= (PORTAL_RADIUS * 0.9) ** 2) {
        events.reachedPortal = true;
        break;
      }
    }

    // 7. Check Ice Launch Ramps (launch penguin into the air + speed boost!)
    if (body.z <= 0.25 && events.hitRampIndex === -1) {
      for (let i = 0; i < level.ramps.length; i++) {
        const rmp = level.ramps[i];
        if (rmp.cooldown > 0) continue;
        const rdx = lx - rmp.x;
        const rdy = ly - rmp.y;
        if (rdx * rdx + rdy * rdy <= (PENGUIN_RADIUS + 18) ** 2) {
          rmp.cooldown = 0.85;
          body.z = Math.max(body.z, 0.08);
          body.vz = RAMP_LAUNCH_VZ * rmp.boostPower;
          // Impart a thrilling forward glide impulse along current motion
          const curSpd = Math.hypot(body.vx, body.vy);
          if (curSpd > 20) {
            body.vx += (body.vx / curSpd) * 145;
            body.vy += (body.vy / curSpd) * 145;
          } else {
            body.vy += 155;
          }
          events.hitRampIndex = i;
          break;
        }
      }
    }

    // 8. Check collectible power-ups (check before hazards so a shield near a hazard can save you!)
    for (let i = 0; i < level.powerUps.length; i++) {
      const pu = level.powerUps[i];
      if (pu.collected) continue;
      const pudx = lx - pu.x;
      const pudy = ly - pu.y;
      if (pudx * pudx + pudy * pudy <= (PENGUIN_RADIUS + 18) ** 2) {
        pu.collected = true;
        events.collectedPowerUps.push(i);
        if (pu.type === 'shield') {
          hasShield = true;
        } else if (pu.type === 'husky') {
          ridingHusky = true;
        }
      }
    }

    // 8b. Endless Blizzard collapsing outer ring abyss check
    if (collapseRadius > 30 && !shieldInvuln && body.z < 0.28) {
      const pr = Math.hypot(lx, ly);
      if (pr > collapseRadius) {
        if (hasShield) {
          hasShield = false;
          shieldInvuln = true;
          events.shieldSavedCollapsedRing = true;
          const invR = pr > 1e-4 ? 1 / pr : 1;
          const safeR = Math.max(45, collapseRadius - 28);
          lx = lx * invR * safeR;
          ly = ly * invR * safeR;
          lvx = -lx * invR * 210;
          lvy = -ly * invR * 210;
          body.wx = lx * cosA - ly * sinA;
          body.wy = lx * sinA + ly * cosA;
          body.vx = lvx * cosA - lvy * sinA;
          body.vy = lvx * sinA + lvy * cosA;
        } else {
          events.fellCollapsedRing = true;
          break;
        }
      }
    }

    // 9. Check abyss holes (airborne penguins soar safely over abyss holes!)
    const isAirborneSafe = body.z > 0.22;
    if (!shieldInvuln && !isAirborneSafe) {
      for (let i = 0; i < level.holes.length; i++) {
        const h = level.holes[i];
        const hdx = lx - h.x;
        const hdy = ly - h.y;
        const triggerR = h.r * 0.82;
        if (hdx * hdx + hdy * hdy <= triggerR * triggerR) {
          if (hasShield) {
            hasShield = false;
            shieldInvuln = true;
            events.shieldSavedHoleIndex = i;

            const dist = Math.hypot(hdx, hdy);
            let outX = dist > 1e-4 ? hdx / dist : -lvx;
            let outY = dist > 1e-4 ? hdy / dist : -lvy;
            const outLen = Math.hypot(outX, outY) || 1;
            outX /= outLen;
            outY /= outLen;

            const safeDist = h.r + PENGUIN_RADIUS * 0.55;
            lx = h.x + outX * safeDist;
            ly = h.y + outY * safeDist;
            lvx = outX * 235;
            lvy = outY * 235;

            body.wx = lx * cosA - ly * sinA;
            body.wy = lx * sinA + ly * cosA;
            body.vx = lvx * cosA - lvy * sinA;
            body.vy = lvx * sinA + lvy * cosA;
            break;
          } else {
            events.fellHoleIndex = i;
            break;
          }
        }
      }
      if (events.fellHoleIndex !== -1) {
        break;
      }

      // 9b. Frozen Canyon Deep Chasms (safe when supported by a Rotating Ice Platform or airborne!)
      if (level.chasms.length > 0) {
        const pr = Math.hypot(lx, ly);
        const pTheta = normAngle0To2Pi(Math.atan2(ly, lx));

        // Check whether a rotating or oscillating narrow ice bridge platform currently supports the penguin
        let onPlatform: { currentAngularVel: number; radius: number } | null = null;
        for (let pIdx = 0; pIdx < level.rotatingPlatforms.length; pIdx++) {
          const rp = level.rotatingPlatforms[pIdx];
          if (Math.abs(pr - rp.radius) <= rp.radialHalfWidth + 6) {
            let angDiff = pTheta - rp.angleRad;
            while (angDiff > Math.PI) angDiff -= Math.PI * 2;
            while (angDiff < -Math.PI) angDiff += Math.PI * 2;
            if (Math.abs(angDiff) <= rp.widthRad * 0.5 + 0.08) {
              onPlatform = rp;
              break;
            }
          }
        }

        if (onPlatform) {
          events.onMovingBridge = true;
          // Gentle tangential carry from rotating / oscillating narrow ice bridge
          const tangX = -Math.sin(pTheta);
          const tangY = Math.cos(pTheta);
          const carrySpd = onPlatform.currentAngularVel * pr * 0.14;
          lvx += tangX * carrySpd * subDt * 6;
          lvy += tangY * carrySpd * subDt * 6;
          body.vx = lvx * cosA - lvy * sinA;
          body.vy = lvx * sinA + lvy * cosA;
        } else {
          for (let cIdx = 0; cIdx < level.chasms.length; cIdx++) {
            const ch = level.chasms[cIdx];
            if (pr >= ch.rInner + 6 && pr <= ch.rOuter - 6 && angleInArc(pTheta, ch.startRad + 0.04, ch.endRad - 0.04)) {
              if (hasShield) {
                hasShield = false;
                shieldInvuln = true;
                events.shieldSavedChasmIndex = cIdx;
                // Bounce penguin backward out of the chasm rim
                let dCenter = pTheta - ch.centerRad;
                while (dCenter > Math.PI) dCenter -= Math.PI * 2;
                while (dCenter < -Math.PI) dCenter += Math.PI * 2;
                const pushAngle = dCenter >= 0 ? ch.endRad + 0.14 : ch.startRad - 0.14;
                const safeR = (ch.rInner + ch.rOuter) * 0.5;
                lx = Math.cos(pushAngle) * safeR;
                ly = Math.sin(pushAngle) * safeR;
                const pushDir = dCenter >= 0 ? 1 : -1;
                lvx = -Math.sin(pushAngle) * pushDir * 210;
                lvy = Math.cos(pushAngle) * pushDir * 210;
                body.wx = lx * cosA - ly * sinA;
                body.wy = lx * sinA + ly * cosA;
                body.vx = lvx * cosA - lvy * sinA;
                body.vy = lvx * sinA + lvy * cosA;
                break;
              } else {
                events.fellChasmIndex = cIdx;
                break;
              }
            }
          }
          if (events.fellChasmIndex !== -1) {
            break;
          }
        }
      }
    }

    // 10. Check moving crystal spike traps (airborne penguins above z > 0.65 soar safely over spikes!)
    if (!shieldInvuln && body.z < 0.65) {
      for (let i = 0; i < level.spikes.length; i++) {
        const sp = level.spikes[i];
        const sdx = lx - sp.x;
        const sdy = ly - sp.y;
        const triggerR = sp.r + PENGUIN_RADIUS * 0.55;
        if (sdx * sdx + sdy * sdy <= triggerR * triggerR) {
          if (hasShield) {
            hasShield = false;
            shieldInvuln = true;
            events.shieldSavedSpikeIndex = i;

            const dist = Math.hypot(sdx, sdy);
            let outX = dist > 1e-4 ? sdx / dist : -lvx;
            let outY = dist > 1e-4 ? sdy / dist : -lvy;
            const outLen = Math.hypot(outX, outY) || 1;
            outX /= outLen;
            outY /= outLen;

            const safeDist = sp.r + PENGUIN_RADIUS + 4;
            lx = sp.x + outX * safeDist;
            ly = sp.y + outY * safeDist;
            lvx = outX * 240;
            lvy = outY * 240;

            body.wx = lx * cosA - ly * sinA;
            body.wy = lx * sinA + ly * cosA;
            body.vx = lvx * cosA - lvy * sinA;
            body.vy = lvx * sinA + lvy * cosA;
            break;
          } else {
            events.hitSpikeIndex = i;
            break;
          }
        }
      }
      if (events.hitSpikeIndex !== -1) {
        break;
      }
    }

    // 10b. Check Frost Elemental Boss Resonance Crystal Pillars & Hurled Ice Boulders
    if (level.boss && !level.boss.defeated) {
      const boss = level.boss;

      // Hit glowing Resonance Crystal Pillars to shatter the Frost Elemental!
      for (let nIdx = 0; nIdx < boss.nodes.length; nIdx++) {
        const node = boss.nodes[nIdx];
        if (node.activated) continue;
        const ndx = lx - node.x;
        const ndy = ly - node.y;
        if (ndx * ndx + ndy * ndy <= (PENGUIN_RADIUS + 20) ** 2) {
          node.activated = true;
          node.beamTimer = 0.95;
          boss.hp = Math.max(0, boss.hp - 1);
          boss.staggerTimer = 0.92;
          boss.telegraphs = [];
          boss.attackCooldown = Math.max(boss.attackCooldown, 1.45);
          events.hitBossNodeIndices.push(nIdx);
          if (boss.hp <= 0) {
            boss.defeated = true;
            boss.boulders = [];
            boss.telegraphs = [];
            events.bossDefeatedNow = true;
          } else {
            boss.phase = boss.hp === 1 ? 3 : boss.hp === 2 ? 2 : 1;
          }
        }
      }

      // Check hurled Ice Boulders (airborne penguins above z > 0.72 can vault over them!)
      if (!boss.defeated && !shieldInvuln && body.z < 0.72) {
        for (let bIdx = boss.boulders.length - 1; bIdx >= 0; bIdx--) {
          const b = boss.boulders[bIdx];
          const bdx = lx - b.x;
          const bdy = ly - b.y;
          const hitR = b.r + PENGUIN_RADIUS * 0.65;
          if (bdx * bdx + bdy * bdy <= hitR * hitR) {
            boss.boulders.splice(bIdx, 1);
            if (hasShield) {
              hasShield = false;
              shieldInvuln = true;
              events.shieldSavedBoulderIndex = bIdx;
              const dist = Math.hypot(bdx, bdy) || 1;
              const outX = bdx / dist;
              const outY = bdy / dist;
              lvx = outX * 220;
              lvy = outY * 220;
              body.vx = lvx * cosA - lvy * sinA;
              body.vy = lvx * sinA + lvy * cosA;
              break;
            } else {
              events.hitBoulderIndex = bIdx;
              break;
            }
          }
        }
        if (events.hitBoulderIndex !== -1) {
          break;
        }
      }
    }

    // 11. Check collectible ice gems (local space)
    for (let i = 0; i < level.gems.length; i++) {
      const g = level.gems[i];
      if (g.collected) continue;
      const gdx = lx - g.x;
      const gdy = ly - g.y;
      if (gdx * gdx + gdy * gdy <= (PENGUIN_RADIUS + 14) ** 2) {
        g.collected = true;
        events.collectedGems.push(i);
      }
    }

    // 11b. Check Crystal Pressure-Plate Switches (unlocks matching crystal gates & movable glacial barriers)
    for (let i = 0; i < level.crystalSwitches.length; i++) {
      const sw = level.crystalSwitches[i];
      if (sw.activated) continue;
      const sdx = lx - sw.x;
      const sdy = ly - sw.y;
      if (sdx * sdx + sdy * sdy <= (PENGUIN_RADIUS + 18) ** 2) {
        sw.activated = true;
        for (let g = 0; g < level.switchGates.length; g++) {
          if (level.switchGates[g].switchId === sw.id) {
            level.switchGates[g].opened = true;
          }
        }
        for (let m = 0; m < level.movableBarriers.length; m++) {
          if (level.movableBarriers[m].triggerSwitchId === sw.id) {
            level.movableBarriers[m].triggeredOpen = true;
          }
        }
        events.activatedSwitches.push({ index: i, id: sw.id, color: sw.color, x: sw.x, y: sw.y });
      }
    }

    // 11c. Check Time-Crystal Checkpoints (Time Attack bonus seconds)
    for (let i = 0; i < level.timeCrystals.length; i++) {
      const tc = level.timeCrystals[i];
      if (tc.collected) continue;
      const tdx = lx - tc.x;
      const tdy = ly - tc.y;
      if (tdx * tdx + tdy * tdy <= (PENGUIN_RADIUS + 18) ** 2) {
        tc.collected = true;
        events.collectedTimeCrystals.push({ index: i, bonusSec: tc.bonusSec, x: tc.x, y: tc.y });
      }
    }

    // 12. Check Secret Cave rare gems & exclusive outfit relics
    for (let cIdx = 0; cIdx < level.secretCaves.length; cIdx++) {
      const cave = level.secretCaves[cIdx];
      if (!cave.opened) continue;
      for (let gIdx = 0; gIdx < cave.rareGems.length; gIdx++) {
        const rg = cave.rareGems[gIdx];
        if (rg.collected) continue;
        const rdx = lx - rg.x;
        const rdy = ly - rg.y;
        if (rdx * rdx + rdy * rdy <= (PENGUIN_RADIUS + 18) ** 2) {
          rg.collected = true;
          events.collectedRareGems.push({ caveIndex: cIdx, gemIndex: gIdx, value: rg.value });
        }
      }
      if (cave.outfitRelic && !cave.outfitRelic.collected) {
        const odx = lx - cave.outfitRelic.x;
        const ody = ly - cave.outfitRelic.y;
        if (odx * odx + ody * ody <= (PENGUIN_RADIUS + 18) ** 2) {
          cave.outfitRelic.collected = true;
          events.collectedOutfitRelics.push(cIdx);
        }
      }
    }
  }

  // Tick secret cave linger timers & open animations (lingering near a movable glacial wall opens it!)
  if (level.secretCaves.length > 0) {
    const lx = body.wx * cosA + body.wy * sinA;
    const ly = -body.wx * sinA + body.wy * cosA;
    for (let i = 0; i < level.secretCaves.length; i++) {
      const cave = level.secretCaves[i];
      if (cave.opened) {
        if (cave.openAnim < 1) {
          cave.openAnim = Math.min(1, cave.openAnim + clampedDt * 1.8);
        }
        continue;
      }
      const dGate = Math.hypot(lx - cave.gateX, ly - cave.gateY);
      if (dGate < 46) {
        cave.lingerTimer += clampedDt;
        if (cave.lingerTimer >= 0.7) {
          cave.opened = true;
          if (!events.openedSecretCaves.includes(i)) {
            events.openedSecretCaves.push(i);
          }
        }
      } else if (cave.lingerTimer > 0) {
        cave.lingerTimer = Math.max(0, cave.lingerTimer - clampedDt * 0.6);
      }
    }
  }

  // Compute abyss edge proximity for subtle danger-proximity feedback
  if (events.fellHoleIndex === -1 && events.hitSpikeIndex === -1 && !events.reachedPortal && body.z < 0.2 && level.holes.length > 0) {
    const lx = body.wx * cosA + body.wy * sinA;
    const ly = -body.wx * sinA + body.wy * cosA;
    let bestProx = 0;
    let edgeLocalX = 0;
    let edgeLocalY = 0;
    for (let i = 0; i < level.holes.length; i++) {
      const h = level.holes[i];
      const hdx = lx - h.x;
      const hdy = ly - h.y;
      const dist = Math.hypot(hdx, hdy);
      const edgeClearance = dist - h.r;
      if (edgeClearance < 44) {
        const prox = Math.max(0, Math.min(1, 1 - (edgeClearance - 2) / 42));
        if (prox > bestProx) {
          bestProx = prox;
          const invD = dist > 1e-4 ? 1 / dist : 1;
          edgeLocalX = h.x + hdx * invD * h.r;
          edgeLocalY = h.y + hdy * invD * h.r;
        }
      }
    }
    if (bestProx > 0.01) {
      events.abyssProximity = bestProx;
      events.nearestHoleEdgeWorld = {
        x: edgeLocalX * cosA - edgeLocalY * sinA,
        y: edgeLocalX * sinA + edgeLocalY * cosA,
      };
    }
  }

  // Compute Frozen Canyon deep-chasm proximity (0..1) for dynamic howling wind & creaking ice SFX
  if (level.chasms.length > 0 && !events.reachedPortal) {
    const lx = body.wx * cosA + body.wy * sinA;
    const ly = -body.wx * sinA + body.wy * cosA;
    const pr = Math.hypot(lx, ly);
    const pTheta = normAngle0To2Pi(Math.atan2(ly, lx));
    let bestChasm = 0;
    for (let i = 0; i < level.chasms.length; i++) {
      const ch = level.chasms[i];
      const radDist = pr < ch.rInner ? ch.rInner - pr : pr > ch.rOuter ? pr - ch.rOuter : 0;
      let angDiff = pTheta - ch.centerRad;
      while (angDiff > Math.PI) angDiff -= Math.PI * 2;
      while (angDiff < -Math.PI) angDiff += Math.PI * 2;
      const halfSpan = ch.spanRad * 0.5;
      const angExcess = Math.max(0, Math.abs(angDiff) - halfSpan);
      const arcDist = angExcess * Math.max(80, pr);
      const totalDist = Math.hypot(radDist, arcDist);
      if (totalDist < 72) {
        const prox = Math.max(0, Math.min(1, 1 - totalDist / 72));
        if (prox > bestChasm) bestChasm = prox;
      }
    }
    events.chasmProximity = events.onMovingBridge ? Math.max(0.72, bestChasm) : bestChasm;
  }

  // Detect whether the penguin is inside an opened Secret Ice Cave alcove or Aurora Prism Cavern
  {
    const lx = body.wx * cosA + body.wy * sinA;
    const ly = -body.wx * sinA + body.wy * cosA;
    const pr = Math.hypot(lx, ly);
    if (level.def.isSecretCaveLevel) {
      events.inSecretCave = true;
      events.caveDepth01 = pr > MAZE_UNIT_RADIUS - 4 ? 1.0 : 0.55;
    } else if (level.secretCaves.length > 0 && pr > MAZE_UNIT_RADIUS - 6) {
      const pTheta = normAngle0To2Pi(Math.atan2(ly, lx));
      for (let i = 0; i < level.secretCaves.length; i++) {
        const cave = level.secretCaves[i];
        if (cave.opened && angleInArc(pTheta, cave.startRad, cave.endRad)) {
          events.inSecretCave = true;
          events.caveDepth01 = Math.max(
            0.35,
            Math.min(1, (pr - (MAZE_UNIT_RADIUS - 6)) / Math.max(20, cave.outerRadius - MAZE_UNIT_RADIUS))
          );
          break;
        }
      }
    }
  }

  events.slideSpeed = Math.hypot(body.vx, body.vy);
  if (events.slideSpeed > 18) {
    const targetFacing = Math.atan2(body.vy, body.vx) + Math.PI * 0.5;
    let diff = targetFacing - body.facingRad;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turnRate = Math.min(1, clampedDt * (8 + Math.min(10, events.slideSpeed * 0.03)));
    body.facingRad += diff * turnRate;
  }

  return events;
}
