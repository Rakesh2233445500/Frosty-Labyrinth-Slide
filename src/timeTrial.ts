import { LevelDef, TimeTrialMedal } from './types';

export interface MedalTargets {
  goldMs: number;
  silverMs: number;
  bronzeMs: number;
}

/**
 * Computes deterministic, balanced Gold / Silver / Bronze target times (in ms)
 * for any of the 55 labyrinth levels based on ring count, hazards, and progression.
 */
export function getLevelMedalTargets(level: LevelDef): MedalTargets {
  const innerRings = Math.max(1, level.rings.length - 1);
  const holesCount = level.holes.length;
  const radialsCount = level.radials.length;
  const tierBonus = Math.floor((Math.max(1, level.id) - 1) / 10) * 1100;

  const goldMs = Math.round(
    (5500 + innerRings * 3600 + Math.min(12, holesCount) * 420 + Math.min(20, radialsCount) * 180 + tierBonus) /
      100
  ) * 100;
  const silverMs = Math.round((goldMs * 1.48) / 100) * 100;
  const bronzeMs = Math.round((goldMs * 2.15) / 100) * 100;

  return { goldMs, silverMs, bronzeMs };
}

export function evaluateTimeTrialMedal(elapsedMs: number, targets: MedalTargets): TimeTrialMedal {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 'none';
  if (elapsedMs <= targets.goldMs) return 'gold';
  if (elapsedMs <= targets.silverMs) return 'silver';
  if (elapsedMs <= targets.bronzeMs) return 'bronze';
  return 'none';
}

export function getMedalIcon(medal: TimeTrialMedal): string {
  switch (medal) {
    case 'gold':
      return '🥇';
    case 'silver':
      return '🥈';
    case 'bronze':
      return '🥉';
    default:
      return '❄️';
  }
}

export function getMedalLabel(medal: TimeTrialMedal): string {
  switch (medal) {
    case 'gold':
      return 'Gold';
    case 'silver':
      return 'Silver';
    case 'bronze':
      return 'Bronze';
    default:
      return 'Cleared';
  }
}

/**
 * Formats milliseconds as crisp speedrun clock: MM:SS.mmm (e.g. 00:14.328)
 */
export function formatTimeTrialMs(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = clamped % 1000;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * Compact time string for level selector cards (e.g. 12.4s or 1:04.2)
 */
export function formatCompactTimeMs(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = clamped / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  if (mins > 0) {
    return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
  }
  return `${secs.toFixed(2)}s`;
}

/**
 * Formats a split delta relative to best time or target pace (e.g. -0.42s / +0.18s)
 */
export function formatSplitDeltaMs(deltaMs: number): string {
  const sign = deltaMs <= 0 ? '-' : '+';
  const absSec = Math.abs(deltaMs) / 1000;
  if (absSec >= 60) {
    const mins = Math.floor(absSec / 60);
    const secs = (absSec - mins * 60).toFixed(1).padStart(4, '0');
    return `${sign}${mins}:${secs}`;
  }
  return `${sign}${absSec.toFixed(2)}s`;
}
