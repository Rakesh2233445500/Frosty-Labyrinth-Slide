import { generateSeededLabyrinth, mulberry32 } from './levels';
import { DailyPuzzleSave, LevelDef } from './types';

const DAILY_ADJECTIVES = [
  'Aurora',
  'Crystalline',
  'Glacial',
  'Polar',
  'Boreal',
  'Shimmering',
  'Permafrost',
  'Starlit',
  'Frosted',
  'Emerald',
  'Subzero',
  'Silver',
  'Radiant',
  'Tempest',
];

const DAILY_NOUNS = [
  'Orrery',
  'Spire',
  'Sanctum',
  'Vortex',
  'Labyrinth',
  'Citadel',
  'Prism',
  'Spiral',
  'Nexus',
  'Conduit',
  'Crown',
  'Gallery',
];

/**
 * Returns local calendar date in YYYY-MM-DD format.
 */
export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns the previous calendar date (YYYY-MM-DD) for consecutive-day streak checks.
 */
export function getYesterdayDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() - 1);
  return getTodayDateKey(dt);
}

/**
 * Deterministic 32-bit FNV-1a hash of a date key.
 */
export function hashDateSeed(dateKey: string): number {
  const input = `FROSTY-DAILY-${dateKey}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * Short 4-hex-digit seed code displayed to players alongside today's date.
 */
export function formatDailySeedCode(dateKey: string): string {
  const seed = hashDateSeed(dateKey);
  return `#${(seed & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

/**
 * Generates today's unique, mathematically verified solvable 3D Daily Labyrinth.
 */
export function generateDailyLevel(dateKey: string = getTodayDateKey()): LevelDef {
  const seed = hashDateSeed(dateKey);
  const rand = mulberry32(seed ^ 0xa5a5a5a5);

  const adj = DAILY_ADJECTIVES[Math.floor(rand() * DAILY_ADJECTIVES.length)];
  const noun = DAILY_NOUNS[Math.floor(rand() * DAILY_NOUNS.length)];

  // Vary between 3-lane (fast), 4-lane (balanced), and 4-lane 14-sector (tricky) daily layouts
  const variant = Math.floor(rand() * 3);
  const ringRadii =
    variant === 0
      ? [84, 156, 228, 300]
      : [72, 130, 188, 246, 300];
  const sectors = variant === 2 ? 14 : 12;
  const difficulty = 0.32 + rand() * 0.36;

  return generateSeededLabyrinth({
    seed,
    id: 1000,
    chapter: `Daily ${dateKey}`,
    name: `${adj} ${noun}`,
    subtitle: `Daily Labyrinth • ${dateKey} • Seed ${formatDailySeedCode(dateKey)}`,
    difficulty,
    ringRadii,
    sectors,
  });
}

export function formatTimeMs(ms: number): string {
  const totalSec = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  if (mins > 0) {
    return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
  }
  return `${secs.toFixed(1)}s`;
}

export function getActiveDailyStreak(daily: DailyPuzzleSave, todayKey: string): number {
  if (!daily.lastCompletedDate) return 0;
  if (daily.lastCompletedDate === todayKey) return daily.streak;
  if (daily.lastCompletedDate === getYesterdayDateKey(todayKey)) return daily.streak;
  return 0;
}

export function recordDailyCompletion(
  daily: DailyPuzzleSave,
  todayKey: string,
  elapsedMs: number
): {
  updated: DailyPuzzleSave;
  isNewBest: boolean;
  streakIncreased: boolean;
} {
  const cleanMs = Math.max(100, Math.round(elapsedMs));
  const prevBest = daily.bestTimesByDate[todayKey];
  const isNewBest = prevBest === undefined || cleanMs < prevBest;

  const alreadyCompletedToday = daily.lastCompletedDate === todayKey;
  let nextStreak = daily.streak;
  let streakIncreased = false;
  let completedDatesCount = daily.completedDatesCount;

  if (!alreadyCompletedToday) {
    completedDatesCount += 1;
    if (daily.lastCompletedDate === getYesterdayDateKey(todayKey)) {
      nextStreak = Math.max(1, daily.streak + 1);
    } else {
      nextStreak = 1;
    }
    streakIncreased = true;
  }

  const nextBestTimes: Record<string, number> = {
    ...daily.bestTimesByDate,
    [todayKey]: isNewBest ? cleanMs : prevBest,
  };

  // Prune to latest 14 dates to keep storage lean
  const sortedKeys = Object.keys(nextBestTimes).sort((a, b) => (a < b ? 1 : -1));
  const prunedTimes: Record<string, number> = {};
  for (const k of sortedKeys.slice(0, 14)) {
    prunedTimes[k] = nextBestTimes[k];
  }

  return {
    updated: {
      lastCompletedDate: todayKey,
      streak: nextStreak,
      bestStreak: Math.max(daily.bestStreak, nextStreak),
      completedDatesCount,
      bestTimesByDate: prunedTimes,
    },
    isNewBest,
    streakIncreased,
  };
}
