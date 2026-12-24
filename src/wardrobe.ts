export type HatId =
  | 'none'
  | 'beanie'
  | 'winter_cap'
  | 'explorer'
  | 'crown'
  | 'wizard'
  | 'crystal_tiara'
  | 'aurora_antlers'
  | 'aurora_prism_crown'
  | 'chrono_visor'
  | 'cozy_beanie'
  | 'angler_hat'
  | 'aurora_crown';
export type ScarfId =
  | 'classic_red'
  | 'frostbite_blue'
  | 'aurora_glow'
  | 'golden_royal'
  | 'polar_prism'
  | 'glacier_velvet'
  | 'starlight_shawl'
  | 'velocity_ribbon';
export type TrailId =
  | 'frost_sparkles'
  | 'aurora_ribbon'
  | 'golden_stars'
  | 'rainbow_ice'
  | 'blizzard_flame'
  | 'prismatic_dust'
  | 'cavern_aurora'
  | 'chrono_vortex'
  | 'bubble_trail'
  | 'starlight_ripple';

export type WardrobeCategory = 'hat' | 'scarf' | 'trail';
export type WardrobeUnlockSource =
  | 'starter'
  | 'gems'
  | 'secret_cave'
  | 'time_attack'
  | 'time_trial'
  | 'ice_fishing';

export interface WardrobeItem<T extends string = string> {
  id: T;
  name: string;
  description: string;
  cost: number;
  icon: string;
  swatch: string;
  accentSwatch: string;
  unlockSource: WardrobeUnlockSource;
  unlockRequirement: string;
  /** True when unlocked by discovering a Secret Bonus Ice Cave */
  caveExclusive?: boolean;
  /** Campaign level id where this cave-exclusive outfit can be found */
  caveLevelId?: number;
  /** Minimum Time Attack stages cleared to unlock */
  timeAttackStagesReq?: number;
  /** Minimum Time Trial medals earned to unlock */
  timeTrialMedalsReq?: number;
  /** Ice Fishing unlock condition */
  fishingReq?: 'catch_1' | 'catch_2' | 'catch_3' | 'rare_fish' | 'legendary_fish';
}

export interface WardrobeSave {
  unlockedHats: HatId[];
  unlockedScarves: ScarfId[];
  unlockedTrails: TrailId[];
  equippedHat: HatId;
  equippedScarf: ScarfId;
  equippedTrail: TrailId;
}

export const DEFAULT_WARDROBE: WardrobeSave = {
  unlockedHats: ['none'],
  unlockedScarves: ['classic_red'],
  unlockedTrails: ['frost_sparkles'],
  equippedHat: 'none',
  equippedScarf: 'classic_red',
  equippedTrail: 'frost_sparkles',
};

export const HAT_CATALOG: WardrobeItem<HatId>[] = [
  {
    id: 'none',
    name: 'Bare Crest',
    description: 'Classic streamlined penguin silhouette.',
    cost: 0,
    icon: '🐧',
    swatch: '#1a365d',
    accentSwatch: '#62e8ff',
    unlockSource: 'starter',
    unlockRequirement: 'Unlocked by default',
  },
  {
    id: 'beanie',
    name: 'Arctic Beanie',
    description: 'Cozy knitted glacier beanie with fluffy pom-pom.',
    cost: 5,
    icon: '🧶',
    swatch: '#1f8ef1',
    accentSwatch: '#eaf8ff',
    unlockSource: 'gems',
    unlockRequirement: '5 Gems',
  },
  {
    id: 'winter_cap',
    name: 'Winter Cap',
    description: 'Festive crimson cap trimmed with snowy fur.',
    cost: 10,
    icon: '🎅',
    swatch: '#d92638',
    accentSwatch: '#ffffff',
    unlockSource: 'gems',
    unlockRequirement: '10 Gems',
  },
  {
    id: 'explorer',
    name: 'Explorer Helmet',
    description: 'Polar aviator helmet with glowing brass goggles.',
    cost: 15,
    icon: '🥽',
    swatch: '#8b5a2b',
    accentSwatch: '#ffd166',
    unlockSource: 'gems',
    unlockRequirement: '15 Gems',
  },
  {
    id: 'crown',
    name: 'Glacier Crown',
    description: 'Royal golden crown inlaid with crystalline frost gems.',
    cost: 25,
    icon: '👑',
    swatch: '#ffca3a',
    accentSwatch: '#5cf2ff',
    unlockSource: 'gems',
    unlockRequirement: '25 Gems',
  },
  {
    id: 'wizard',
    name: 'Frost Wizard',
    description: 'Enchanted starry spire hat pulsing with arcane ice.',
    cost: 35,
    icon: '🧙',
    swatch: '#2c227a',
    accentSwatch: '#7ef6ff',
    unlockSource: 'gems',
    unlockRequirement: '35 Gems',
  },
  {
    id: 'chrono_visor',
    name: 'Chrono Visor',
    description: 'Aerodynamic crystal speedrunner visor forged for Ice Slide Time Attack.',
    cost: 0,
    icon: '⚡',
    swatch: '#16e8c8',
    accentSwatch: '#ffe27a',
    unlockSource: 'time_attack',
    unlockRequirement: 'Clear 2 Stages in Time Attack',
    timeAttackStagesReq: 2,
  },
  {
    id: 'crystal_tiara',
    name: 'Crystal Tiara',
    description: 'Diamond-ice circlet glowing with subterranean cavern prism light.',
    cost: 0,
    icon: '💎',
    swatch: '#6ef8ff',
    accentSwatch: '#ffd86b',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 3',
    caveExclusive: true,
    caveLevelId: 3,
  },
  {
    id: 'aurora_antlers',
    name: 'Aurora Antlers',
    description: 'Luminous crystalline antlers pulsing with northern lights.',
    cost: 0,
    icon: '🦌',
    swatch: '#22f7b8',
    accentSwatch: '#8b6eff',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 25',
    caveExclusive: true,
    caveLevelId: 25,
  },
  {
    id: 'aurora_prism_crown',
    name: 'Aurora Prism Crown',
    description: 'Radiant emerald, cyan & violet crystal diadem from Aurora Prism Cavern.',
    cost: 0,
    icon: '👑',
    swatch: '#26ffb8',
    accentSwatch: '#a86bff',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Aurora Prism Cavern Relic',
    caveExclusive: true,
    caveLevelId: 56,
  },
  {
    id: 'cozy_beanie',
    name: 'Cozy Beanie',
    description: 'Hand-knit teal & coral earflap beanie earned by catching your first arctic fish.',
    cost: 0,
    icon: '🧶',
    swatch: '#18b8b8',
    accentSwatch: '#ff7a6b',
    unlockSource: 'ice_fishing',
    unlockRequirement: 'Catch 1 Fish in Ice Fishing',
    fishingReq: 'catch_1',
  },
  {
    id: 'angler_hat',
    name: 'Angler Hat',
    description: 'Weatherproof polar angler bucket hat pinned with gleaming frost lures.',
    cost: 0,
    icon: '🎣',
    swatch: '#2c6b58',
    accentSwatch: '#ffd85a',
    unlockSource: 'ice_fishing',
    unlockRequirement: 'Catch 3 Fish in Ice Fishing',
    fishingReq: 'catch_3',
  },
  {
    id: 'aurora_crown',
    name: 'Aurora Crown',
    description: 'Ethereal floating northern-lights halo forged from a Legendary Aurora catch.',
    cost: 0,
    icon: '🌌',
    swatch: '#24ffb8',
    accentSwatch: '#b67cff',
    unlockSource: 'ice_fishing',
    unlockRequirement: 'Catch a Legendary Fish in Ice Fishing',
    fishingReq: 'legendary_fish',
  },
];

export const SCARF_CATALOG: WardrobeItem<ScarfId>[] = [
  {
    id: 'classic_red',
    name: 'Classic Red',
    description: 'Warm crimson wool scarf with a golden band.',
    cost: 0,
    icon: '🧣',
    swatch: '#e0293d',
    accentSwatch: '#ffcc40',
    unlockSource: 'starter',
    unlockRequirement: 'Unlocked by default',
  },
  {
    id: 'frostbite_blue',
    name: 'Frostbite Blue',
    description: 'Crystalline glacier-blue weave with crisp snow trim.',
    cost: 5,
    icon: '❄️',
    swatch: '#19b5fe',
    accentSwatch: '#d8fbff',
    unlockSource: 'gems',
    unlockRequirement: '5 Gems',
  },
  {
    id: 'aurora_glow',
    name: 'Aurora Glow',
    description: 'Bioluminescent northern-lights emerald & teal weave.',
    cost: 12,
    icon: '🌌',
    swatch: '#1ff5b8',
    accentSwatch: '#6c5ce7',
    unlockSource: 'gems',
    unlockRequirement: '12 Gems',
  },
  {
    id: 'golden_royal',
    name: 'Golden Silk',
    description: 'Shimmering sunlit gold ribbon with diamond trim.',
    cost: 20,
    icon: '✨',
    swatch: '#ffc93c',
    accentSwatch: '#fff6d6',
    unlockSource: 'gems',
    unlockRequirement: '20 Gems',
  },
  {
    id: 'polar_prism',
    name: 'Polar Prism',
    description: 'Radiant violet-magenta scarf infused with prism light.',
    cost: 30,
    icon: '💎',
    swatch: '#d645ff',
    accentSwatch: '#64f5ff',
    unlockSource: 'gems',
    unlockRequirement: '30 Gems',
  },
  {
    id: 'velocity_ribbon',
    name: 'Velocity Ribbon',
    description: 'Hyper-slick electric cyan & gold speed scarf for record breakers.',
    cost: 0,
    icon: '⏱',
    swatch: '#26d4ff',
    accentSwatch: '#ffd84d',
    unlockSource: 'time_trial',
    unlockRequirement: 'Earn 3 Time Trial Medals',
    timeTrialMedalsReq: 3,
  },
  {
    id: 'glacier_velvet',
    name: 'Glacier Velvet',
    description: 'Deep royal sapphire weave trimmed in luminous rune gold.',
    cost: 0,
    icon: '🔮',
    swatch: '#1c4ed8',
    accentSwatch: '#ffda57',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 12',
    caveExclusive: true,
    caveLevelId: 12,
  },
  {
    id: 'starlight_shawl',
    name: 'Starlight Shawl',
    description: 'Iridescent ice-opal shawl shimmering with cavern starlight.',
    cost: 0,
    icon: '🌠',
    swatch: '#7af0ff',
    accentSwatch: '#ff9ce6',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 41',
    caveExclusive: true,
    caveLevelId: 41,
  },
];

export const TRAIL_CATALOG: WardrobeItem<TrailId>[] = [
  {
    id: 'frost_sparkles',
    name: 'Frost Sparkles',
    description: 'Glittering cyan and crystal-white ice dust.',
    cost: 0,
    icon: '❄️',
    swatch: '#64f5ff',
    accentSwatch: '#ffffff',
    unlockSource: 'starter',
    unlockRequirement: 'Unlocked by default',
  },
  {
    id: 'aurora_ribbon',
    name: 'Aurora Ribbon',
    description: 'Swirling emerald, turquoise, and northern-lights violet.',
    cost: 8,
    icon: '🌌',
    swatch: '#24f7b8',
    accentSwatch: '#7a5cff',
    unlockSource: 'gems',
    unlockRequirement: '8 Gems',
  },
  {
    id: 'golden_stars',
    name: 'Golden Stars',
    description: 'Radiant solar gold and warm champagne starlight.',
    cost: 14,
    icon: '🌟',
    swatch: '#ffd64d',
    accentSwatch: '#fff5b8',
    unlockSource: 'gems',
    unlockRequirement: '14 Gems',
  },
  {
    id: 'rainbow_ice',
    name: 'Rainbow Ice',
    description: 'Prismatic rainbow crystal shards refracting across the ice.',
    cost: 22,
    icon: '🌈',
    swatch: '#ff66b2',
    accentSwatch: '#5ceeff',
    unlockSource: 'gems',
    unlockRequirement: '22 Gems',
  },
  {
    id: 'blizzard_flame',
    name: 'Blizzard Flame',
    description: 'Electric frostfire sparks of azure blue and molten coral.',
    cost: 30,
    icon: '🔥',
    swatch: '#ff6b35',
    accentSwatch: '#4de8ff',
    unlockSource: 'gems',
    unlockRequirement: '30 Gems',
  },
  {
    id: 'chrono_vortex',
    name: 'Chrono Vortex',
    description: 'Turbo-charged emerald & gold time-crystal wake from Time Attack.',
    cost: 0,
    icon: '⚡',
    swatch: '#28ffd4',
    accentSwatch: '#ffd85a',
    unlockSource: 'time_attack',
    unlockRequirement: 'Clear 3 Stages in Time Attack',
    timeAttackStagesReq: 3,
  },
  {
    id: 'prismatic_dust',
    name: 'Prismatic Dust',
    description: 'Golden-amethyst diamond crystal dust & starbursts from secret vaults.',
    cost: 0,
    icon: '💠',
    swatch: '#ffd452',
    accentSwatch: '#c47dff',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 18',
    caveExclusive: true,
    caveLevelId: 18,
  },
  {
    id: 'cavern_aurora',
    name: 'Cavern Aurora',
    description: 'Bioluminescent glacial jade & cyan crystal cascades.',
    cost: 0,
    icon: '🧊',
    swatch: '#29ffc6',
    accentSwatch: '#52d6ff',
    unlockSource: 'secret_cave',
    unlockRequirement: 'Secret Ice Cave • Level 49',
    caveExclusive: true,
    caveLevelId: 49,
  },
  {
    id: 'bubble_trail',
    name: 'Bubble Trail',
    description: 'Iridescent aqua & pearl frost bubbles rising in your wake from Ice Fishing.',
    cost: 0,
    icon: '🫧',
    swatch: '#52f0ff',
    accentSwatch: '#c4fcff',
    unlockSource: 'ice_fishing',
    unlockRequirement: 'Catch 2 Fish in Ice Fishing',
    fishingReq: 'catch_2',
  },
  {
    id: 'starlight_ripple',
    name: 'Starlight Ripple',
    description: 'Celestial violet, cyan & star-gold ripples unlocked by reeling in a Rare or Legendary fish.',
    cost: 0,
    icon: '🌠',
    swatch: '#9f7aff',
    accentSwatch: '#ffe88c',
    unlockSource: 'ice_fishing',
    unlockRequirement: 'Catch a Rare or Legendary Fish',
    fishingReq: 'rare_fish',
  },
];

const VALID_HATS = new Set<string>(HAT_CATALOG.map((i) => i.id));
const VALID_SCARVES = new Set<string>(SCARF_CATALOG.map((i) => i.id));
const VALID_TRAILS = new Set<string>(TRAIL_CATALOG.map((i) => i.id));

export function sanitizeWardrobe(raw: unknown): WardrobeSave {
  if (!raw || typeof raw !== 'object') {
    return {
      unlockedHats: [...DEFAULT_WARDROBE.unlockedHats],
      unlockedScarves: [...DEFAULT_WARDROBE.unlockedScarves],
      unlockedTrails: [...DEFAULT_WARDROBE.unlockedTrails],
      equippedHat: DEFAULT_WARDROBE.equippedHat,
      equippedScarf: DEFAULT_WARDROBE.equippedScarf,
      equippedTrail: DEFAULT_WARDROBE.equippedTrail,
    };
  }
  const obj = raw as Record<string, unknown>;

  const unlockedHats = new Set<HatId>(['none']);
  if (Array.isArray(obj.unlockedHats)) {
    for (const h of obj.unlockedHats) {
      if (typeof h === 'string' && VALID_HATS.has(h)) unlockedHats.add(h as HatId);
    }
  }

  const unlockedScarves = new Set<ScarfId>(['classic_red']);
  if (Array.isArray(obj.unlockedScarves)) {
    for (const s of obj.unlockedScarves) {
      if (typeof s === 'string' && VALID_SCARVES.has(s)) unlockedScarves.add(s as ScarfId);
    }
  }

  const unlockedTrails = new Set<TrailId>(['frost_sparkles']);
  if (Array.isArray(obj.unlockedTrails)) {
    for (const t of obj.unlockedTrails) {
      if (typeof t === 'string' && VALID_TRAILS.has(t)) unlockedTrails.add(t as TrailId);
    }
  }

  const eqHat =
    typeof obj.equippedHat === 'string' && unlockedHats.has(obj.equippedHat as HatId)
      ? (obj.equippedHat as HatId)
      : 'none';
  const eqScarf =
    typeof obj.equippedScarf === 'string' && unlockedScarves.has(obj.equippedScarf as ScarfId)
      ? (obj.equippedScarf as ScarfId)
      : 'classic_red';
  const eqTrail =
    typeof obj.equippedTrail === 'string' && unlockedTrails.has(obj.equippedTrail as TrailId)
      ? (obj.equippedTrail as TrailId)
      : 'frost_sparkles';

  return {
    unlockedHats: Array.from(unlockedHats),
    unlockedScarves: Array.from(unlockedScarves),
    unlockedTrails: Array.from(unlockedTrails),
    equippedHat: eqHat,
    equippedScarf: eqScarf,
    equippedTrail: eqTrail,
  };
}
