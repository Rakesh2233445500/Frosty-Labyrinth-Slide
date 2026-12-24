export type FishRarity = 'common' | 'uncommon' | 'rare' | 'legendary';

export type FishingPhase = 'ready' | 'casting' | 'waiting' | 'reeling' | 'caught' | 'escaped';

export interface FishSpecies {
  id: string;
  name: string;
  rarity: FishRarity;
  icon: string;
  description: string;
  gems: number;
  minWeightKg: number;
  maxWeightKg: number;
  colorHex: number;
  accentHex: number;
  /** Number of rhythm hits required to reel in */
  hitsRequired: number;
  /** Sweet spot width (0..1 of the timing bar) */
  sweetSpotWidth: number;
  /** Marker oscillation speed (cycles/sec) */
  barSpeed: number;
  /** Spawn weight */
  weight: number;
}

export const FISH_CATALOG: FishSpecies[] = [
  {
    id: 'frost_minnow',
    name: 'Frost Minnow',
    rarity: 'common',
    icon: '🐟',
    description: 'A nimble silver-blue minnow darting beneath clear glacier ice.',
    gems: 2,
    minWeightKg: 0.4,
    maxWeightKg: 1.2,
    colorHex: 0x6ce8ff,
    accentHex: 0xdcfaff,
    hitsRequired: 1,
    sweetSpotWidth: 0.28,
    barSpeed: 0.85,
    weight: 30,
  },
  {
    id: 'glacier_perch',
    name: 'Glacier Perch',
    rarity: 'common',
    icon: '🐠',
    description: 'Plump striped perch with frost-tipped fins.',
    gems: 3,
    minWeightKg: 0.8,
    maxWeightKg: 2.3,
    colorHex: 0x38c4e8,
    accentHex: 0xffe07a,
    hitsRequired: 1,
    sweetSpotWidth: 0.26,
    barSpeed: 0.95,
    weight: 26,
  },
  {
    id: 'arctic_char',
    name: 'Silver Arctic Char',
    rarity: 'uncommon',
    icon: '🐟',
    description: 'Sleek coral-bellied swimmer prized by polar explorers.',
    gems: 5,
    minWeightKg: 1.8,
    maxWeightKg: 4.5,
    colorHex: 0xff8c6b,
    accentHex: 0x9cf4ff,
    hitsRequired: 2,
    sweetSpotWidth: 0.23,
    barSpeed: 1.08,
    weight: 18,
  },
  {
    id: 'crystal_cod',
    name: 'Crystal Cod',
    rarity: 'uncommon',
    icon: '❄️',
    description: 'Translucent ice-scaled cod that glimmers like quartz.',
    gems: 6,
    minWeightKg: 2.4,
    maxWeightKg: 5.8,
    colorHex: 0x7af4ff,
    accentHex: 0x5288ff,
    hitsRequired: 2,
    sweetSpotWidth: 0.22,
    barSpeed: 1.15,
    weight: 14,
  },
  {
    id: 'sapphire_trout',
    name: 'Sapphire Ice Trout',
    rarity: 'rare',
    icon: '💎',
    description: 'Radiant deep-blue trout with crystalline dorsal spines.',
    gems: 10,
    minWeightKg: 3.5,
    maxWeightKg: 7.4,
    colorHex: 0x2a7bff,
    accentHex: 0x7efaff,
    hitsRequired: 2,
    sweetSpotWidth: 0.19,
    barSpeed: 1.28,
    weight: 9,
  },
  {
    id: 'moonlit_lanternfish',
    name: 'Moonlit Lanternfish',
    rarity: 'rare',
    icon: '🌙',
    description: 'Bioluminescent deep-ice fish carrying a soft starlight lure.',
    gems: 12,
    minWeightKg: 2.8,
    maxWeightKg: 6.2,
    colorHex: 0x9f7aff,
    accentHex: 0xffe985,
    hitsRequired: 2,
    sweetSpotWidth: 0.18,
    barSpeed: 1.32,
    weight: 7,
  },
  {
    id: 'aurora_koi',
    name: 'Aurora Borealis Koi',
    rarity: 'legendary',
    icon: '🌌',
    description: 'Mythical shimmering koi woven from northern lights emerald & violet.',
    gems: 20,
    minWeightKg: 5.2,
    maxWeightKg: 11.8,
    colorHex: 0x26ffb8,
    accentHex: 0xa86bff,
    hitsRequired: 3,
    sweetSpotWidth: 0.16,
    barSpeed: 1.42,
    weight: 4,
  },
  {
    id: 'starlight_narwhal_pup',
    name: 'Starlight Frost Koi',
    rarity: 'legendary',
    icon: '✨',
    description: 'Celestial golden-cyan spirit fish seen only under aurora skies.',
    gems: 25,
    minWeightKg: 6.5,
    maxWeightKg: 14.2,
    colorHex: 0xffe478,
    accentHex: 0x4ef6ff,
    hitsRequired: 3,
    sweetSpotWidth: 0.15,
    barSpeed: 1.48,
    weight: 3,
  },
];

export interface FishingCatchResult {
  fish: FishSpecies;
  weightKg: number;
  gemsAwarded: number;
  isNewSpecies: boolean;
  perfectStreak: boolean;
}

export interface FishingStepEvents {
  splashed?: boolean;
  nibbled?: boolean;
  biteStarted?: boolean;
  escaped?: boolean;
}

export interface FishingActionOutcome {
  type: 'cast' | 'reel_hit' | 'reel_miss' | 'caught' | 'escaped' | 'reset' | 'none';
  perfect?: boolean;
  catchResult?: FishingCatchResult;
}

export function getRarityLabel(rarity: FishRarity): string {
  switch (rarity) {
    case 'legendary':
      return 'LEGENDARY';
    case 'rare':
      return 'RARE';
    case 'uncommon':
      return 'UNCOMMON';
    default:
      return 'COMMON';
  }
}

export class IceFishingSession {
  public phase: FishingPhase = 'ready';
  public phaseTimer = 0;
  public waitDuration = 2.0;
  public nibbleCount = 0;
  public nextNibbleAt = 0.9;

  // Active hooked fish & rhythm timing bar state
  public activeFish: FishSpecies | null = null;
  public hitsLanded = 0;
  public hitsRequired = 1;
  public misses = 0;
  public maxMisses = 2;
  public markerPos = 0.5; // 0..1
  public markerDir: 1 | -1 = 1;
  public sweetSpotCenter = 0.5;
  public sweetSpotWidth = 0.25;
  public barSpeed = 1.0;
  public reelTimeout = 0;
  public perfectHits = 0;

  // Last catch result
  public lastCatch: FishingCatchResult | null = null;
  public sessionCatches = 0;
  public sessionGems = 0;

  // Visual helpers
  public bobberDepth = 0; // 0 = surface, >0 = plunged
  public castProgress = 0; // 0..1
  public catchAnim = 0; // 0..1

  private caughtSpeciesSet = new Set<string>();

  public syncKnownSpecies(speciesIds: string[]): void {
    this.caughtSpeciesSet = new Set(speciesIds);
  }

  public resetToReady(): void {
    this.phase = 'ready';
    this.phaseTimer = 0;
    this.activeFish = null;
    this.hitsLanded = 0;
    this.misses = 0;
    this.perfectHits = 0;
    this.bobberDepth = 0;
    this.castProgress = 0;
    this.catchAnim = 0;
  }

  private rollFish(auroraStrength: number): FishSpecies {
    // Under glowing Aurora skies, Rare & Legendary fish have boosted odds!
    const auroraBoost = auroraStrength > 0.5 ? 1.85 : 1.0;
    const weights = FISH_CATALOG.map((f) => {
      if (f.rarity === 'legendary') return f.weight * auroraBoost * 1.25;
      if (f.rarity === 'rare') return f.weight * auroraBoost;
      return f.weight;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < FISH_CATALOG.length; i++) {
      r -= weights[i];
      if (r <= 0) return FISH_CATALOG[i];
    }
    return FISH_CATALOG[0];
  }

  public castLine(auroraStrength: number): FishingActionOutcome {
    if (this.phase !== 'ready' && this.phase !== 'caught' && this.phase !== 'escaped') {
      return { type: 'none' };
    }
    this.lastCatch = null;
    this.activeFish = this.rollFish(auroraStrength);
    this.phase = 'casting';
    this.phaseTimer = 0;
    this.castProgress = 0;
    this.bobberDepth = 0;
    this.waitDuration = 1.45 + Math.random() * 1.8;
    this.nibbleCount = 0;
    this.nextNibbleAt = 0.55 + Math.random() * 0.55;
    return { type: 'cast' };
  }

  public handlePrimaryAction(auroraStrength: number): FishingActionOutcome {
    if (this.phase === 'ready' || this.phase === 'caught' || this.phase === 'escaped') {
      return this.castLine(auroraStrength);
    }
    if (this.phase === 'waiting') {
      // Early pull before bite just gives a gentle splash tease, doesn't punish
      return { type: 'none' };
    }
    if (this.phase === 'reeling' && this.activeFish) {
      const dist = Math.abs(this.markerPos - this.sweetSpotCenter);
      const halfWidth = this.sweetSpotWidth * 0.5;
      if (dist <= halfWidth) {
        const perfect = dist <= halfWidth * 0.42;
        this.hitsLanded++;
        if (perfect) this.perfectHits++;
        if (this.hitsLanded >= this.hitsRequired) {
          const f = this.activeFish;
          const weightKg =
            Math.round((f.minWeightKg + Math.random() * (f.maxWeightKg - f.minWeightKg)) * 10) / 10;
          const perfectStreak = this.perfectHits === this.hitsRequired;
          const bonusGem = perfectStreak ? 2 : 0;
          const gemsAwarded = f.gems + bonusGem;
          const isNewSpecies = !this.caughtSpeciesSet.has(f.id);
          this.caughtSpeciesSet.add(f.id);
          const result: FishingCatchResult = {
            fish: f,
            weightKg,
            gemsAwarded,
            isNewSpecies,
            perfectStreak,
          };
          this.lastCatch = result;
          this.sessionCatches++;
          this.sessionGems += gemsAwarded;
          this.phase = 'caught';
          this.phaseTimer = 0;
          this.catchAnim = 0;
          this.bobberDepth = 0;
          return { type: 'caught', perfect, catchResult: result };
        }
        // Advance to next rhythm target!
        this.sweetSpotCenter = 0.24 + Math.random() * 0.52;
        this.sweetSpotWidth = Math.max(0.12, this.sweetSpotWidth * 0.9);
        this.barSpeed = Math.min(2.05, this.barSpeed * 1.12);
        this.reelTimeout = 5.5;
        return { type: 'reel_hit', perfect };
      } else {
        this.misses++;
        if (this.misses >= this.maxMisses) {
          this.phase = 'escaped';
          this.phaseTimer = 0;
          this.bobberDepth = 0;
          return { type: 'escaped' };
        }
        return { type: 'reel_miss' };
      }
    }
    return { type: 'none' };
  }

  public update(dt: number): FishingStepEvents {
    const events: FishingStepEvents = {};
    this.phaseTimer += dt;

    if (this.phase === 'casting') {
      this.castProgress = Math.min(1, this.phaseTimer / 0.48);
      if (this.castProgress >= 1) {
        this.phase = 'waiting';
        this.phaseTimer = 0;
        this.bobberDepth = 0.12;
        events.splashed = true;
      }
    } else if (this.phase === 'waiting') {
      this.bobberDepth = Math.max(0, this.bobberDepth - dt * 0.55);
      if (this.phaseTimer >= this.nextNibbleAt && this.phaseTimer < this.waitDuration - 0.35) {
        this.nibbleCount++;
        this.bobberDepth = 0.22;
        this.nextNibbleAt = this.phaseTimer + 0.65 + Math.random() * 0.55;
        events.nibbled = true;
      }
      if (this.phaseTimer >= this.waitDuration && this.activeFish) {
        this.phase = 'reeling';
        this.phaseTimer = 0;
        this.hitsLanded = 0;
        this.hitsRequired = this.activeFish.hitsRequired;
        this.misses = 0;
        this.perfectHits = 0;
        this.sweetSpotWidth = this.activeFish.sweetSpotWidth;
        this.sweetSpotCenter = 0.3 + Math.random() * 0.4;
        this.barSpeed = this.activeFish.barSpeed;
        this.markerPos = Math.random() < 0.5 ? 0.08 : 0.92;
        this.markerDir = this.markerPos < 0.5 ? 1 : -1;
        this.reelTimeout = 6.5;
        this.bobberDepth = 0.45;
        events.biteStarted = true;
      }
    } else if (this.phase === 'reeling') {
      this.markerPos += this.markerDir * this.barSpeed * dt;
      if (this.markerPos >= 1) {
        this.markerPos = 1;
        this.markerDir = -1;
      } else if (this.markerPos <= 0) {
        this.markerPos = 0;
        this.markerDir = 1;
      }
      this.bobberDepth = 0.32 + Math.sin(this.phaseTimer * 18) * 0.14;
      this.reelTimeout -= dt;
      if (this.reelTimeout <= 0) {
        this.phase = 'escaped';
        this.phaseTimer = 0;
        this.bobberDepth = 0;
        events.escaped = true;
      }
    } else if (this.phase === 'caught') {
      this.catchAnim = Math.min(1, this.phaseTimer / 0.95);
    }

    return events;
  }
}
