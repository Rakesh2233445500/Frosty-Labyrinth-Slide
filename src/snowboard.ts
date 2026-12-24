import { mulberry32 } from './levels';
import { SnowboardWeather } from './types';

export type SnowboardObstacleKind =
  | 'boulder'
  | 'pine'
  | 'spikes'
  | 'crevasse'
  | 'snowball'
  | 'icy_log';

export interface SnowboardWeatherInfo {
  id: SnowboardWeather;
  label: string;
  icon: string;
  subtitle: string;
}

export const SNOWBOARD_WEATHERS: SnowboardWeatherInfo[] = [
  {
    id: 'alpine_day',
    label: 'Crisp Alpine Day',
    icon: '☀️',
    subtitle: 'Sunlit glacier run • Outrun the roaring avalanche!',
  },
  {
    id: 'twilight_sunset',
    label: 'Twilight Sunset',
    icon: '🌅',
    subtitle: 'Golden alpine dusk • Long shadows & big air combos!',
  },
  {
    id: 'blinding_blizzard',
    label: 'Blinding Blizzard',
    icon: '🌨️',
    subtitle: 'Howling whiteout storm • Stay sharp & outrun the snow wall!',
  },
];

export function getSnowboardWeatherInfo(weather: SnowboardWeather): SnowboardWeatherInfo {
  return SNOWBOARD_WEATHERS.find((w) => w.id === weather) ?? SNOWBOARD_WEATHERS[0];
}

export interface SnowboardObstacle {
  id: number;
  kind: SnowboardObstacleKind;
  x: number; // world X in [-TRACK_HALF_WIDTH, +TRACK_HALF_WIDTH]
  z: number; // relative Z (spawns negative ahead, moves toward +Z past penguin at z=0)
  halfWidth: number;
  halfLength: number;
  jumpClearHeight: number; // penguin Y needed to jump cleanly over
  hit: boolean;
  /** Marked true once the penguin leaps cleanly over this obstacle for a trick bonus */
  cleared?: boolean;
  /** Lateral rolling velocity (units/sec) for rolling snowballs */
  vx?: number;
  /** Extra downhill speed (units/sec) for rolling snowballs */
  vzExtra?: number;
  /** Radius for rolling snowballs */
  radius?: number;
  /** Accumulated X-axis roll angle (radians) for visual snowball spin */
  rollX?: number;
  /** Accumulated Z-axis roll angle (radians) for visual snowball spin */
  rollZ?: number;
  /** Yaw angle (radians) for angled icy log barriers */
  angleY?: number;
}

export interface SnowboardGem {
  id: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

export interface SnowboardRamp {
  id: number;
  x: number;
  z: number;
  halfWidth: number;
  halfLength: number;
  used: boolean;
}

export interface SnowboardTrickEvent {
  label: string;
  points: number;
  comboCount: number;
  multiplier: number;
  obstacleKind: SnowboardObstacleKind;
}

export interface SnowboardStepEvents {
  collectedGems: number;
  hitObstacle: boolean;
  hitRamp: boolean;
  jumped: boolean;
  landed: boolean;
  finished: boolean;
  wipedOut: boolean;
  wipedOutByAvalanche: boolean;
  trickClears: SnowboardTrickEvent[];
  comboBroken: boolean;
}

export const SNOWBOARD_TRACK_HALF_WIDTH = 7.4;
export const SNOWBOARD_TOTAL_DISTANCE = 1150;
export const SNOWBOARD_MAX_HEARTS = 3;
export const SNOWBOARD_COMBO_DURATION = 4.6;
export const SNOWBOARD_AVALANCHE_START_DIST = 26;
export const SNOWBOARD_AVALANCHE_MAX_DIST = 46;

// Tuned downhill speed & responsive arcade carving parameters
const LAUNCH_SPEED = 29;
const BASE_SPEED = 39;
const MAX_BASE_SPEED = 56;
const BOOST_EXTRA_SPEED = 20;
const BOOST_DURATION = 2.8;
const RAMP_JUMP_VELOCITY = 14.2;
const OLLIE_JUMP_VELOCITY = 11.4;
const JUMP_GRAVITY = 31.0;
const STEER_ACCEL = 78;
const COUNTER_STEER_MULT = 1.9;
const AIR_STEER_MULT = 0.82;
const MAX_LATERAL_SPEED = 20.5;
const LATERAL_DAMPING = 9.6;
const JUMP_BUFFER_SEC = 0.14;

/**
 * Self-contained simulation for the fast-paced 3D Bonus Snowboarding Descent mini-game.
 * The penguin stays at z = 0 while obstacles, gems, speed ramps, and the finish arch
 * rush toward +Z at downhill speed, with a massive rolling avalanche chasing from behind.
 */
export class SnowboardRun {
  public playerX = 0;
  public playerY = 0;
  public vx = 0;
  public vy = 0;
  public speed = LAUNCH_SPEED;
  public distanceTraveled = 0;
  public readonly totalDistance = SNOWBOARD_TOTAL_DISTANCE;
  public hearts = SNOWBOARD_MAX_HEARTS;
  public readonly maxHearts = SNOWBOARD_MAX_HEARTS;
  public gemsCollected = 0;
  public scoreEarned = 0;
  public boostRemaining = 0;
  public invulnTimer = 0;
  public introTimer = 1.85;
  public finished = false;
  public wipedOut = false;
  public wipedOutByAvalanche = false;
  public carveAngle = 0;
  public finishLineZ = -SNOWBOARD_TOTAL_DISTANCE;

  // Environment / Weather theme
  public weather: SnowboardWeather;

  // Avalanche Chase state (distance behind penguin in meters; 0 = overtaken!)
  public avalancheDistance = SNOWBOARD_AVALANCHE_START_DIST;
  public avalancheSpeed = LAUNCH_SPEED - 1.2;

  // Trick & Combo state
  public comboCount = 0;
  public comboTimer = 0;
  public readonly comboMaxTimer = SNOWBOARD_COMBO_DURATION;
  public trickBonusScore = 0;
  public tricksLanded = 0;
  public maxCombo = 0;
  public trickSpinTimer = 0;
  public lastTrickLabel = '';

  public obstacles: SnowboardObstacle[] = [];
  public gems: SnowboardGem[] = [];
  public ramps: SnowboardRamp[] = [];

  private nextId = 1;
  private rand: () => number;
  private elapsedTime = 0;
  private jumpBufferTimer = 0;

  constructor(seed: number, weather: SnowboardWeather = 'alpine_day') {
    this.rand = mulberry32(seed);
    this.weather = weather;
    this.generateCourse();
  }

  public get distanceRemaining(): number {
    return Math.max(0, this.totalDistance - this.distanceTraveled);
  }

  public get progress(): number {
    return Math.min(1, this.distanceTraveled / this.totalDistance);
  }

  public get airborne(): boolean {
    return this.playerY > 0.06;
  }

  /** Normalized avalanche danger in [0, 1]; ramps up strongly below 22m */
  public get avalancheDanger(): number {
    return Math.max(0, Math.min(1, 1 - this.avalancheDistance / 22));
  }

  public get comboMultiplier(): number {
    return this.comboCount <= 0 ? 1 : Math.min(8, this.comboCount);
  }

  /**
   * Buffers a manual snowboard ollie/jump so the player can leap cleanly
   * over icy log barriers, crevasses, snowballs, rocks, and spikes.
   */
  public requestJump(): void {
    if (this.finished || this.wipedOut) return;
    this.jumpBufferTimer = JUMP_BUFFER_SEC;
  }

  private generateCourse(): void {
    this.obstacles = [];
    this.gems = [];
    this.ramps = [];
    this.nextId = 1;

    // Start spawning hazards comfortably ahead so the opening sightline is clear and inviting
    let z = -64;
    const endZ = -(this.totalDistance - 50);
    let patternIdx = 0;

    while (z > endZ) {
      const progress = Math.min(1, Math.abs(z) / this.totalDistance);
      const spacing = 24.5 - progress * 5.2 + this.rand() * 5.2;
      const roll = this.rand();

      if (patternIdx % 5 === 1 || (patternIdx > 2 && roll < 0.14)) {
        // Pattern A: Exciting Speed Ramp + optional Crevasse or Icy Log behind it + airborne gem arc!
        const rampX = (this.rand() - 0.5) * 9.2;
        this.ramps.push({
          id: this.nextId++,
          x: rampX,
          z,
          halfWidth: 1.6,
          halfLength: 2.2,
          used: false,
        });

        // Airborne gem arc rewarded for hitting the ramp
        for (let g = 0; g < 3; g++) {
          this.gems.push({
            id: this.nextId++,
            x: rampX,
            y: 1.5 + (g === 1 ? 1.05 : 0.4),
            z: z - 6.8 - g * 4.8,
            collected: false,
          });
        }

        // Place a crevasse or icy log behind the ramp (can be jumped over or steered around!)
        if (this.rand() < 0.78) {
          if (this.rand() < 0.62) {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'crevasse',
              x: rampX,
              z: z - 11.2,
              halfWidth: 2.55,
              halfLength: 1.45,
              jumpClearHeight: 0.55,
              hit: false,
            });
          } else {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'icy_log',
              x: rampX,
              z: z - 11.2,
              halfWidth: 2.45,
              halfLength: 0.62,
              jumpClearHeight: 1.05,
              angleY: (this.rand() - 0.5) * 0.24,
              hit: false,
            });
          }
        }
        z -= spacing + 10.5;
      } else if (patternIdx % 5 === 2) {
        // Pattern B: Icy Log Barrier row — dodge laterally OR ollie right over for bonus gems!
        const sideChoice = Math.floor(this.rand() * 3) - 1; // -1 left, 0 center, +1 right
        const halfWidth = 2.2 + this.rand() * 0.45;
        const logX = sideChoice === 0
          ? (this.rand() - 0.5) * 2.2
          : sideChoice * (2.6 + this.rand() * 1.3);
        const angleY = (this.rand() - 0.5) * 0.34;

        this.obstacles.push({
          id: this.nextId++,
          kind: 'icy_log',
          x: logX,
          z,
          halfWidth,
          halfLength: 0.62,
          jumpClearHeight: 1.05,
          angleY,
          hit: false,
        });

        // Elevated bonus gems right above the icy log to reward ollie jumps
        if (this.rand() < 0.85) {
          this.gems.push({
            id: this.nextId++,
            x: logX,
            y: 1.45,
            z: z + 0.5,
            collected: false,
          });
          this.gems.push({
            id: this.nextId++,
            x: logX,
            y: 1.55,
            z: z - 3.2,
            collected: false,
          });
        }

        // Optional far-side obstacle on later sections while keeping a wide safe lane open
        if (progress > 0.32 && sideChoice !== 0 && this.rand() < 0.6) {
          const farX = -sideChoice * (SNOWBOARD_TRACK_HALF_WIDTH - 2.1);
          this.obstacles.push({
            id: this.nextId++,
            kind: this.rand() < 0.5 ? 'pine' : 'spikes',
            x: farX,
            z: z - 2.5,
            halfWidth: 1.05,
            halfLength: 1.0,
            jumpClearHeight: 2.4,
            hit: false,
          });
        }

        z -= spacing;
      } else if (patternIdx % 5 === 3) {
        // Pattern C: Rolling Snowball crossing the slope with clear diagonal telegraphing!
        const startSide = this.rand() < 0.5 ? -1 : 1;
        const radius = 1.06 + this.rand() * 0.22;
        const startX = startSide * (3.6 + this.rand() * 2.2);
        const vx = -startSide * (3.4 + progress * 2.2 + this.rand() * 1.1);
        const vzExtra = 4.6 + progress * 3.2 + this.rand() * 1.4;

        this.obstacles.push({
          id: this.nextId++,
          kind: 'snowball',
          x: startX,
          z,
          halfWidth: radius * 0.86,
          halfLength: radius * 0.86,
          jumpClearHeight: radius * 1.38,
          hit: false,
          vx,
          vzExtra,
          radius,
          rollX: 0,
          rollZ: 0,
        });

        // Gem line along the opposite lane to guide clean carving
        const gemX = -startSide * (2.6 + this.rand() * 1.8);
        for (let g = 0; g < 3; g++) {
          this.gems.push({
            id: this.nextId++,
            x: gemX + Math.sin(g * 0.7) * 0.35,
            y: 0.45,
            z: z - g * 3.8,
            collected: false,
          });
        }

        // Occasional second static hazard behind on the far side for rhythm
        if (progress > 0.4 && this.rand() < 0.55) {
          this.obstacles.push({
            id: this.nextId++,
            kind: this.rand() < 0.5 ? 'boulder' : 'pine',
            x: startSide * (3.2 + this.rand() * 1.8),
            z: z - 7.5,
            halfWidth: 1.1,
            halfLength: 1.05,
            jumpClearHeight: 1.4,
            hit: false,
          });
        }

        z -= spacing + 2.5;
      } else {
        // Pattern D: Slalom obstacle row (2 to 3 hazards with a guaranteed wide clear lane!)
        const laneCount = 5;
        const laneWidth = (SNOWBOARD_TRACK_HALF_WIDTH * 2 - 2.0) / laneCount;
        const safeLane = Math.floor(this.rand() * laneCount);
        const hazardCount = progress > 0.45 && this.rand() < 0.55 ? 3 : 2;
        const usedLanes = new Set<number>([safeLane]);
        let rowHasSnowball = false;

        // Place a rewarding gem line in the safe slalom lane
        const safeX = -SNOWBOARD_TRACK_HALF_WIDTH + 1.0 + (safeLane + 0.5) * laneWidth;
        if (this.rand() < 0.78) {
          const count = this.rand() < 0.5 ? 2 : 3;
          for (let g = 0; g < count; g++) {
            this.gems.push({
              id: this.nextId++,
              x: safeX + Math.sin(g * 0.8) * 0.45,
              y: 0.45,
              z: z - g * 3.8,
              collected: false,
            });
          }
        }

        for (let h = 0; h < hazardCount; h++) {
          let lane = Math.floor(this.rand() * laneCount);
          let guard = 0;
          while (usedLanes.has(lane) && guard++ < 10) {
            lane = (lane + 1) % laneCount;
          }
          if (usedLanes.has(lane)) continue;
          usedLanes.add(lane);

          const ox =
            -SNOWBOARD_TRACK_HALF_WIDTH +
            1.0 +
            (lane + 0.5) * laneWidth +
            (this.rand() - 0.5) * 0.55;
          const oz = z + (this.rand() - 0.5) * 3.0;
          const kindRoll = this.rand();

          if (kindRoll < 0.22) {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'boulder',
              x: ox,
              z: oz,
              halfWidth: 1.12,
              halfLength: 1.08,
              jumpClearHeight: 1.35,
              hit: false,
            });
          } else if (kindRoll < 0.44) {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'pine',
              x: ox,
              z: oz,
              halfWidth: 1.02,
              halfLength: 1.02,
              jumpClearHeight: 2.6,
              hit: false,
            });
          } else if (kindRoll < 0.64) {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'spikes',
              x: ox,
              z: oz,
              halfWidth: 1.12,
              halfLength: 0.95,
              jumpClearHeight: 1.3,
              hit: false,
            });
          } else if (kindRoll < 0.80) {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'icy_log',
              x: ox,
              z: oz,
              halfWidth: 1.65,
              halfLength: 0.6,
              jumpClearHeight: 1.05,
              angleY: (this.rand() - 0.5) * 0.3,
              hit: false,
            });
          } else if (kindRoll < 0.91 && !rowHasSnowball && progress > 0.2) {
            rowHasSnowball = true;
            const radius = 1.04 + this.rand() * 0.18;
            const dir = ox > 0 ? -1 : 1;
            this.obstacles.push({
              id: this.nextId++,
              kind: 'snowball',
              x: ox,
              z: oz,
              halfWidth: radius * 0.86,
              halfLength: radius * 0.86,
              jumpClearHeight: radius * 1.38,
              hit: false,
              vx: dir * (2.8 + progress * 1.8),
              vzExtra: 4.0 + progress * 2.5,
              radius,
              rollX: 0,
              rollZ: 0,
            });
          } else {
            this.obstacles.push({
              id: this.nextId++,
              kind: 'crevasse',
              x: ox,
              z: oz,
              halfWidth: 1.85,
              halfLength: 1.3,
              jumpClearHeight: 0.52,
              hit: false,
            });
          }
        }

        z -= spacing;
      }

      patternIdx++;
    }

    this.finishLineZ = -this.totalDistance;
  }

  private getTrickBasePoints(kind: SnowboardObstacleKind): number {
    switch (kind) {
      case 'crevasse':
        return 100;
      case 'icy_log':
        return 125;
      case 'boulder':
      case 'spikes':
        return 150;
      case 'snowball':
        return 200;
      case 'pine':
        return 225;
    }
  }

  private getTrickLabel(kind: SnowboardObstacleKind, comboCount: number): string {
    if (comboCount >= 5) return `${comboCount}x AVALANCHE LEGEND!`;
    if (comboCount === 4) return '4x SUPER FROST FLIP!';
    if (comboCount === 3) return '3x COMBO! BIG AIR!';
    if (comboCount === 2) return '2x COMBO! DOUBLE CLEAR!';
    switch (kind) {
      case 'icy_log':
        return 'LOG HOP!';
      case 'crevasse':
        return 'CREVASSE VAULT!';
      case 'snowball':
        return 'SNOWBALL LEAP!';
      case 'boulder':
        return 'ROCK AIR CLEAR!';
      case 'spikes':
        return 'CRYSTAL VAULT!';
      case 'pine':
        return 'PINE SKY JUMP!';
    }
  }

  /**
   * Advances the snowboard descent by dt seconds.
   * steerInput: -1 (left) .. +1 (right)
   */
  public step(dt: number, steerInput: number, dragDeltaX = 0): SnowboardStepEvents {
    const events: SnowboardStepEvents = {
      collectedGems: 0,
      hitObstacle: false,
      hitRamp: false,
      jumped: false,
      landed: false,
      finished: false,
      wipedOut: false,
      wipedOutByAvalanche: false,
      trickClears: [],
      comboBroken: false,
    };

    if (this.finished || this.wipedOut) return events;

    this.elapsedTime += dt;

    if (this.introTimer > 0) {
      this.introTimer = Math.max(0, this.introTimer - dt);
    }

    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    if (this.boostRemaining > 0) {
      this.boostRemaining = Math.max(0, this.boostRemaining - dt);
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    if (this.trickSpinTimer > 0) {
      this.trickSpinTimer = Math.max(0, this.trickSpinTimer - dt);
    }

    // Decay active combo timer
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer <= 0 && this.comboCount > 0) {
        this.comboCount = 0;
      }
    }

    // Smooth downhill launch & progressive forward acceleration curve
    const launchT = Math.min(1, this.elapsedTime / 1.15);
    const smoothLaunch = launchT * launchT * (3 - 2 * launchT);
    const baseCurve = BASE_SPEED + Math.pow(this.progress, 0.85) * (MAX_BASE_SPEED - BASE_SPEED);
    const targetBaseSpeed = LAUNCH_SPEED + (baseCurve - LAUNCH_SPEED) * smoothLaunch;
    const targetSpeed = targetBaseSpeed + (this.boostRemaining > 0 ? BOOST_EXTRA_SPEED : 0);

    // Faster surge into speed boost, gentler coast-down so momentum lingers satisfyingly
    const accelRate = targetSpeed >= this.speed ? (this.boostRemaining > 0 ? 7.5 : 4.2) : 2.5;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accelRate);

    const dz = this.speed * dt;
    this.distanceTraveled += dz;
    this.finishLineZ += dz;

    // Avalanche Chase simulation:
    // Tracks just below cruising speed so clean carving holds a thrilling lead,
    // while hitting obstacles slows the penguin and lets the massive snow wall close in!
    const rubberBand = this.avalancheDistance > 36 ? 2.4 : this.avalancheDistance < 10 ? -0.7 : 0;
    const targetAvalancheSpeed = targetBaseSpeed - 1.15 + rubberBand;
    this.avalancheSpeed += (targetAvalancheSpeed - this.avalancheSpeed) * Math.min(1, dt * 2.6);
    this.avalancheDistance = Math.min(
      SNOWBOARD_AVALANCHE_MAX_DIST,
      this.avalancheDistance + (this.speed - this.avalancheSpeed) * dt
    );

    // Crisp, responsive lateral carving steering with edge-bite counter-steering
    const steerAuthority = this.airborne ? AIR_STEER_MULT : 1.0;
    if (Math.abs(dragDeltaX) > 0.0001) {
      this.playerX += dragDeltaX;
      const instantVx = Math.max(
        -MAX_LATERAL_SPEED,
        Math.min(MAX_LATERAL_SPEED, dragDeltaX / Math.max(0.01, dt))
      );
      this.vx += (instantVx - this.vx) * Math.min(1, dt * 22);
    } else if (Math.abs(steerInput) > 0.02) {
      const clampedInput = Math.max(-1, Math.min(1, steerInput));
      const reversing = clampedInput * this.vx < -0.25;
      const accel = STEER_ACCEL * steerAuthority * (reversing ? COUNTER_STEER_MULT : 1.0);
      this.vx += clampedInput * accel * dt;
      this.vx = Math.max(-MAX_LATERAL_SPEED, Math.min(MAX_LATERAL_SPEED, this.vx));
      this.playerX += this.vx * dt;
    } else {
      const damp = LATERAL_DAMPING * (this.airborne ? 0.55 : 1.0);
      this.vx *= Math.exp(-damp * dt);
      if (Math.abs(this.vx) < 0.06) this.vx = 0;
      this.playerX += this.vx * dt;
    }

    // Clamp to snowy course boundaries with gentle snowbank cushion
    const maxX = SNOWBOARD_TRACK_HALF_WIDTH - 0.82;
    if (this.playerX < -maxX) {
      this.playerX = -maxX;
      if (this.vx < 0) this.vx *= -0.18;
    } else if (this.playerX > maxX) {
      this.playerX = maxX;
      if (this.vx > 0) this.vx *= -0.18;
    }

    const targetCarve = Math.max(-1, Math.min(1, this.vx / MAX_LATERAL_SPEED));
    this.carveAngle += (targetCarve - this.carveAngle) * Math.min(1, dt * 14);

    // Buffered manual ollie jump when grounded
    if (this.jumpBufferTimer > 0 && this.playerY <= 0.04) {
      this.jumpBufferTimer = 0;
      this.vy = OLLIE_JUMP_VELOCITY;
      this.playerY = 0.05;
      events.jumped = true;
    }

    // Snappy vertical jump arc physics
    const wasAirborne = this.playerY > 0.01;
    if (this.playerY > 0 || this.vy > 0) {
      this.vy -= JUMP_GRAVITY * dt;
      this.playerY += this.vy * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.vy = 0;
        if (wasAirborne) {
          events.landed = true;
        }
      }
    }

    // Advance & test Speed Ramps
    for (const ramp of this.ramps) {
      ramp.z += dz;
      if (ramp.used) continue;
      if (
        Math.abs(ramp.z) <= ramp.halfLength + 0.55 &&
        Math.abs(this.playerX - ramp.x) <= ramp.halfWidth + 0.48 &&
        this.playerY < 0.85
      ) {
        ramp.used = true;
        this.vy = Math.max(this.vy, RAMP_JUMP_VELOCITY);
        this.playerY = Math.max(this.playerY, 0.25);
        this.boostRemaining = BOOST_DURATION;
        this.scoreEarned += 75;
        events.hitRamp = true;
      }
    }

    // Advance & test Bonus Ice Gems
    for (const gem of this.gems) {
      gem.z += dz;
      if (gem.collected) continue;
      const dx = this.playerX - gem.x;
      const dy = this.playerY + 0.65 - gem.y;
      const dzg = gem.z;
      if (dx * dx + dzg * dzg <= 1.62 * 1.62 && Math.abs(dy) <= 1.5) {
        gem.collected = true;
        this.gemsCollected++;
        this.scoreEarned += 100;
        events.collectedGems++;
      }
    }

    // Advance & test Obstacles (including rolling snowballs, angled icy logs, and airborne trick clears)
    for (const obs of this.obstacles) {
      obs.z += dz;

      // Dynamic movement & rolling animation for snowballs once in view
      if (obs.kind === 'snowball' && !obs.hit && obs.z > -115 && obs.z < 20) {
        const vxBall = obs.vx ?? 0;
        const vzExtra = obs.vzExtra ?? 0;
        const r = obs.radius ?? 1.1;

        obs.z += vzExtra * dt;
        obs.x += vxBall * dt;

        const maxBallX = SNOWBOARD_TRACK_HALF_WIDTH - r - 0.35;
        if (obs.x < -maxBallX) {
          obs.x = -maxBallX;
          obs.vx = Math.abs(vxBall);
        } else if (obs.x > maxBallX) {
          obs.x = maxBallX;
          obs.vx = -Math.abs(vxBall);
        }

        // Accumulate physical rolling rotation matching downhill & lateral travel
        obs.rollX = (obs.rollX ?? 0) + ((this.speed * 0.42 + vzExtra) * dt) / r;
        obs.rollZ = (obs.rollZ ?? 0) - ((obs.vx ?? 0) * dt) / r;
      }

      if (obs.hit) continue;

      // Check collision first (unless invulnerable)
      let collided = false;
      if (this.invulnTimer <= 0 && this.playerY < obs.jumpClearHeight) {
        const dx = this.playerX - obs.x;
        const relZ = -obs.z;
        const angle = obs.angleY ?? 0;

        if (obs.kind === 'icy_log' && Math.abs(angle) > 0.001) {
          // Oriented bounding box check in the angled icy log's local frame
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const localX = dx * cosA - relZ * sinA;
          const localZ = dx * sinA + relZ * cosA;
          collided =
            Math.abs(localX) <= obs.halfWidth + 0.36 &&
            Math.abs(localZ) <= obs.halfLength + 0.4;
        } else if (obs.kind === 'snowball') {
          const hitR = (obs.radius ?? 1.1) * 0.82 + 0.42;
          collided = dx * dx + relZ * relZ <= hitR * hitR;
        } else {
          collided =
            Math.abs(obs.z) <= obs.halfLength + 0.44 &&
            Math.abs(dx) <= obs.halfWidth + 0.4;
        }
      }

      if (collided) {
        obs.hit = true;
        this.hearts = Math.max(0, this.hearts - 1);
        this.invulnTimer = 1.25;
        this.boostRemaining = 0;
        // Slow down sharply so the roaring avalanche surges right up behind the penguin!
        this.speed = Math.max(18, this.speed * 0.56);
        this.avalancheDistance = Math.max(0, this.avalancheDistance - 6.2);
        if (this.comboCount > 0) {
          this.comboCount = 0;
          this.comboTimer = 0;
          events.comboBroken = true;
        }
        events.hitObstacle = true;
        if (this.avalancheDistance <= 0) {
          this.wipedOut = true;
          this.wipedOutByAvalanche = true;
          events.wipedOut = true;
          events.wipedOutByAvalanche = true;
          break;
        }
        if (this.hearts <= 0) {
          this.wipedOut = true;
          events.wipedOut = true;
          break;
        }
        continue;
      }

      // Check clean airborne obstacle clear for Trick & Combo bonus!
      if (!obs.cleared && this.airborne && this.playerY >= obs.jumpClearHeight * 0.72) {
        const dx = this.playerX - obs.x;
        const overZ = obs.z >= -obs.halfLength - 0.3 && obs.z <= obs.halfLength + 1.25;
        const overX = Math.abs(dx) <= obs.halfWidth + 0.95;
        if (overZ && overX) {
          obs.cleared = true;
          this.comboCount++;
          this.comboTimer = this.comboMaxTimer;
          this.tricksLanded++;
          if (this.comboCount > this.maxCombo) {
            this.maxCombo = this.comboCount;
          }
          const mult = this.comboMultiplier;
          const basePts = this.getTrickBasePoints(obs.kind);
          const pts = basePts * mult;
          const label = this.getTrickLabel(obs.kind, this.comboCount);
          this.trickBonusScore += pts;
          this.scoreEarned += pts;
          this.trickSpinTimer = 0.46;
          this.lastTrickLabel = label;

          // Stylish trick momentum surge helps pull away from the avalanche
          this.speed = Math.min(MAX_BASE_SPEED + BOOST_EXTRA_SPEED, this.speed + 2.4);
          this.avalancheDistance = Math.min(
            SNOWBOARD_AVALANCHE_MAX_DIST,
            this.avalancheDistance + 1.6
          );

          events.trickClears.push({
            label,
            points: pts,
            comboCount: this.comboCount,
            multiplier: mult,
            obstacleKind: obs.kind,
          });
        }
      }
    }

    // Check if avalanche caught up to the penguin
    if (!this.wipedOut && this.avalancheDistance <= 0) {
      this.avalancheDistance = 0;
      this.wipedOut = true;
      this.wipedOutByAvalanche = true;
      events.wipedOut = true;
      events.wipedOutByAvalanche = true;
    }

    // Check finish line
    if (!this.wipedOut && this.distanceTraveled >= this.totalDistance) {
      this.distanceTraveled = this.totalDistance;
      this.finished = true;
      this.scoreEarned += 500;
      events.finished = true;
    }

    return events;
  }
}
