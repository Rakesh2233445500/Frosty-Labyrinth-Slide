import { sanitizeCustomMaze } from './customLevel';
import { DailyPuzzleSave, FishingSave, SaveData } from './types';
import { DEFAULT_WARDROBE, sanitizeWardrobe, WardrobeSave } from './wardrobe';
import { isInPlayablesEnv, loadCloudSaveRaw, saveCloudSaveRaw } from './ytPlayables';

const SAVE_KEY = 'frosty_labyrinth_save_v1';
const TT_LOCAL_KEY = 'frosty_labyrinth_timetrial_v1';
const TA_LOCAL_KEY = 'frosty_labyrinth_timeattack_v1';
const EB_LOCAL_KEY = 'frosty_labyrinth_blizzard_v1';
const WARDROBE_LOCAL_KEY = 'frosty_labyrinth_wardrobe_v1';
const FISHING_LOCAL_KEY = 'frosty_labyrinth_fishing_v1';
const memoryFallback = new Map<string, unknown>();
let pendingCloudSaveTimer: number | null = null;
let pendingCloudSaveJson: string | null = null;
let lastPersistedCloudJson: string | null = null;
let cloudSaveDirty = false;

export const DEFAULT_FISHING_SAVE: FishingSave = {
  totalCaught: 0,
  rareCaught: 0,
  legendaryCaught: 0,
  caughtSpecies: [],
  biggestWeightKg: 0,
};

export const DEFAULT_DAILY_SAVE: DailyPuzzleSave = {
  lastCompletedDate: null,
  streak: 0,
  bestStreak: 0,
  completedDatesCount: 0,
  bestTimesByDate: {},
};

export const DEFAULT_TIME_ATTACK_SAVE = {
  bestScore: 0,
  bestStages: 0,
  bestTimeMs: 0,
  stageBestMs: {} as Record<string, number>,
};

export const DEFAULT_ENDLESS_BLIZZARD_SAVE = {
  bestScore: 0,
  bestRings: 0,
  bestDistance: 0,
};

export const DEFAULT_SAVE: SaveData = {
  schemaVersion: 2,
  bestScore: 0,
  highestLevelUnlocked: 1,
  muted: false,
  gemBalance: 0,
  wardrobe: {
    unlockedHats: [...DEFAULT_WARDROBE.unlockedHats],
    unlockedScarves: [...DEFAULT_WARDROBE.unlockedScarves],
    unlockedTrails: [...DEFAULT_WARDROBE.unlockedTrails],
    equippedHat: DEFAULT_WARDROBE.equippedHat,
    equippedScarf: DEFAULT_WARDROBE.equippedScarf,
    equippedTrail: DEFAULT_WARDROBE.equippedTrail,
  },
  customMaze: null,
  daily: { ...DEFAULT_DAILY_SAVE, bestTimesByDate: {} },
  timeTrialBestMs: {},
  timeAttackBest: { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} },
  endlessBlizzardBest: { ...DEFAULT_ENDLESS_BLIZZARD_SAVE },
  frozenCanyonCleared: [],
  fishing: { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] },
};

function sanitizeTimeTrialBestMs(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return result;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(k);
    if (
      Number.isInteger(id) &&
      id >= 1 &&
      id <= 200 &&
      typeof v === 'number' &&
      Number.isFinite(v) &&
      v >= 100
    ) {
      result[String(id)] = Math.round(v);
    }
  }
  return result;
}

function readLocalTimeTrialTimes(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(TT_LOCAL_KEY);
    if (raw) return sanitizeTimeTrialBestMs(JSON.parse(raw));
  } catch {
    // Ignore restricted localStorage in sandboxed iframes
  }
  return {};
}

function writeLocalTimeTrialTimes(times: Record<string, number>): void {
  try {
    window.localStorage.setItem(TT_LOCAL_KEY, JSON.stringify(times));
  } catch {
    // Ignore restricted localStorage in sandboxed iframes
  }
}

interface LocalWardrobeBackup {
  gemBalance: number;
  wardrobe: WardrobeSave;
}

function readLocalWardrobeBackup(): LocalWardrobeBackup | null {
  try {
    const raw = window.localStorage.getItem(WARDROBE_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const gemBalance =
      typeof parsed.gemBalance === 'number' && Number.isFinite(parsed.gemBalance) && parsed.gemBalance >= 0
        ? Math.floor(parsed.gemBalance)
        : 0;
    return {
      gemBalance,
      wardrobe: sanitizeWardrobe(parsed.wardrobe),
    };
  } catch {
    return null;
  }
}

function writeLocalWardrobeBackup(gemBalance: number, wardrobe: WardrobeSave): void {
  try {
    window.localStorage.setItem(
      WARDROBE_LOCAL_KEY,
      JSON.stringify({ gemBalance, wardrobe })
    );
  } catch {
    // Ignore restricted localStorage in sandboxed iframes
  }
}

function mergeWardrobe(primary: WardrobeSave, backup: WardrobeSave): WardrobeSave {
  const hats = Array.from(new Set([...primary.unlockedHats, ...backup.unlockedHats]));
  const scarves = Array.from(new Set([...primary.unlockedScarves, ...backup.unlockedScarves]));
  const trails = Array.from(new Set([...primary.unlockedTrails, ...backup.unlockedTrails]));
  return sanitizeWardrobe({
    unlockedHats: hats,
    unlockedScarves: scarves,
    unlockedTrails: trails,
    equippedHat: primary.equippedHat !== 'none' ? primary.equippedHat : backup.equippedHat,
    equippedScarf:
      primary.equippedScarf !== 'classic_red' ? primary.equippedScarf : backup.equippedScarf,
    equippedTrail:
      primary.equippedTrail !== 'frost_sparkles' ? primary.equippedTrail : backup.equippedTrail,
  });
}

function mergeBestTimes(
  a: Record<string, number>,
  b: Record<string, number>
): Record<string, number> {
  const merged: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (merged[k] === undefined || v < merged[k]) {
      merged[k] = v;
    }
  }
  return merged;
}

function sanitizeDaily(raw: unknown): DailyPuzzleSave {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_DAILY_SAVE, bestTimesByDate: {} };
  }
  const obj = raw as Record<string, unknown>;
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const lastCompletedDate =
    typeof obj.lastCompletedDate === 'string' && dateRe.test(obj.lastCompletedDate)
      ? obj.lastCompletedDate
      : null;

  const bestTimesByDate: Record<string, number> = {};
  if (obj.bestTimesByDate && typeof obj.bestTimesByDate === 'object') {
    const entries = Object.entries(obj.bestTimesByDate as Record<string, unknown>)
      .filter(([k, v]) => dateRe.test(k) && typeof v === 'number' && Number.isFinite(v) && v > 0)
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .slice(0, 14);
    for (const [k, v] of entries) {
      bestTimesByDate[k] = Math.round(v as number);
    }
  }

  const streak =
    typeof obj.streak === 'number' && Number.isFinite(obj.streak) && obj.streak >= 0
      ? Math.floor(obj.streak)
      : 0;
  const bestStreak =
    typeof obj.bestStreak === 'number' && Number.isFinite(obj.bestStreak) && obj.bestStreak >= 0
      ? Math.max(streak, Math.floor(obj.bestStreak))
      : streak;
  const completedDatesCount =
    typeof obj.completedDatesCount === 'number' &&
    Number.isFinite(obj.completedDatesCount) &&
    obj.completedDatesCount >= 0
      ? Math.floor(obj.completedDatesCount)
      : 0;

  return {
    lastCompletedDate,
    streak,
    bestStreak,
    completedDatesCount,
    bestTimesByDate,
  };
}

function sanitizeTimeAttackSave(raw: unknown): {
  bestScore: number;
  bestStages: number;
  bestTimeMs: number;
  stageBestMs: Record<string, number>;
} {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} };
  }
  const obj = raw as Record<string, unknown>;
  return {
    bestScore:
      typeof obj.bestScore === 'number' && Number.isFinite(obj.bestScore) && obj.bestScore >= 0
        ? Math.floor(obj.bestScore)
        : 0,
    bestStages:
      typeof obj.bestStages === 'number' && Number.isFinite(obj.bestStages) && obj.bestStages >= 0
        ? Math.floor(obj.bestStages)
        : 0,
    bestTimeMs:
      typeof obj.bestTimeMs === 'number' && Number.isFinite(obj.bestTimeMs) && obj.bestTimeMs >= 0
        ? Math.round(obj.bestTimeMs)
        : 0,
    stageBestMs: sanitizeTimeTrialBestMs(obj.stageBestMs),
  };
}

function readLocalTimeAttack(): {
  bestScore: number;
  bestStages: number;
  bestTimeMs: number;
  stageBestMs: Record<string, number>;
} {
  try {
    const raw = window.localStorage.getItem(TA_LOCAL_KEY);
    if (raw) return sanitizeTimeAttackSave(JSON.parse(raw));
  } catch {
    // Ignore restricted localStorage
  }
  return { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} };
}

function writeLocalTimeAttack(ta: {
  bestScore: number;
  bestStages: number;
  bestTimeMs: number;
  stageBestMs: Record<string, number>;
}): void {
  try {
    window.localStorage.setItem(TA_LOCAL_KEY, JSON.stringify(ta));
  } catch {
    // Ignore restricted localStorage
  }
}

function sanitizeEndlessBlizzardSave(raw: unknown): {
  bestScore: number;
  bestRings: number;
  bestDistance: number;
} {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ENDLESS_BLIZZARD_SAVE };
  }
  const obj = raw as Record<string, unknown>;
  return {
    bestScore:
      typeof obj.bestScore === 'number' && Number.isFinite(obj.bestScore) && obj.bestScore >= 0
        ? Math.floor(obj.bestScore)
        : 0,
    bestRings:
      typeof obj.bestRings === 'number' && Number.isFinite(obj.bestRings) && obj.bestRings >= 0
        ? Math.floor(obj.bestRings)
        : 0,
    bestDistance:
      typeof obj.bestDistance === 'number' && Number.isFinite(obj.bestDistance) && obj.bestDistance >= 0
        ? Math.floor(obj.bestDistance)
        : 0,
  };
}

function readLocalEndlessBlizzard(): { bestScore: number; bestRings: number; bestDistance: number } {
  try {
    const raw = window.localStorage.getItem(EB_LOCAL_KEY);
    if (raw) return sanitizeEndlessBlizzardSave(JSON.parse(raw));
  } catch {
    // Ignore restricted localStorage
  }
  return { ...DEFAULT_ENDLESS_BLIZZARD_SAVE };
}

function writeLocalEndlessBlizzard(eb: { bestScore: number; bestRings: number; bestDistance: number }): void {
  try {
    window.localStorage.setItem(EB_LOCAL_KEY, JSON.stringify(eb));
  } catch {
    // Ignore restricted localStorage
  }
}

function sanitizeFishingSave(raw: unknown): FishingSave {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] };
  }
  const obj = raw as Record<string, unknown>;
  const caughtSpecies = Array.isArray(obj.caughtSpecies)
    ? Array.from(new Set(obj.caughtSpecies.filter((s): s is string => typeof s === 'string' && s.length > 0)))
    : [];
  return {
    totalCaught:
      typeof obj.totalCaught === 'number' && Number.isFinite(obj.totalCaught) && obj.totalCaught >= 0
        ? Math.floor(obj.totalCaught)
        : 0,
    rareCaught:
      typeof obj.rareCaught === 'number' && Number.isFinite(obj.rareCaught) && obj.rareCaught >= 0
        ? Math.floor(obj.rareCaught)
        : 0,
    legendaryCaught:
      typeof obj.legendaryCaught === 'number' && Number.isFinite(obj.legendaryCaught) && obj.legendaryCaught >= 0
        ? Math.floor(obj.legendaryCaught)
        : 0,
    caughtSpecies,
    biggestWeightKg:
      typeof obj.biggestWeightKg === 'number' && Number.isFinite(obj.biggestWeightKg) && obj.biggestWeightKg >= 0
        ? Math.round(obj.biggestWeightKg * 10) / 10
        : 0,
  };
}

function readLocalFishing(): FishingSave {
  try {
    const raw = window.localStorage.getItem(FISHING_LOCAL_KEY);
    if (raw) return sanitizeFishingSave(JSON.parse(raw));
  } catch {
    // Ignore restricted localStorage
  }
  return { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] };
}

function writeLocalFishing(f: FishingSave): void {
  try {
    window.localStorage.setItem(FISHING_LOCAL_KEY, JSON.stringify(f));
  } catch {
    // Ignore restricted localStorage
  }
}

function sanitizeSave(raw: unknown): SaveData {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SAVE,
      wardrobe: sanitizeWardrobe(null),
      daily: { ...DEFAULT_DAILY_SAVE, bestTimesByDate: {} },
      timeTrialBestMs: {},
      timeAttackBest: { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} },
      endlessBlizzardBest: { ...DEFAULT_ENDLESS_BLIZZARD_SAVE },
      frozenCanyonCleared: [],
      fishing: { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] },
    };
  }
  const obj = raw as Record<string, unknown>;
  const frozenCanyonCleared = Array.isArray(obj.frozenCanyonCleared)
    ? Array.from(
        new Set(
          obj.frozenCanyonCleared.filter(
            (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 57 && n <= 99
          )
        )
      )
    : [];
  return {
    schemaVersion: 2,
    bestScore:
      typeof obj.bestScore === 'number' && Number.isFinite(obj.bestScore) && obj.bestScore >= 0
        ? Math.floor(obj.bestScore)
        : DEFAULT_SAVE.bestScore,
    highestLevelUnlocked:
      typeof obj.highestLevelUnlocked === 'number' &&
      Number.isFinite(obj.highestLevelUnlocked) &&
      obj.highestLevelUnlocked >= 1
        ? Math.floor(obj.highestLevelUnlocked)
        : DEFAULT_SAVE.highestLevelUnlocked,
    muted: typeof obj.muted === 'boolean' ? obj.muted : DEFAULT_SAVE.muted,
    graphicsQuality:
      obj.graphicsQuality === 'ultra' ||
      obj.graphicsQuality === 'high' ||
      obj.graphicsQuality === 'balanced'
        ? obj.graphicsQuality
        : undefined,
    cameraMode:
      obj.cameraMode === 'topdown' || obj.cameraMode === 'cinematic'
        ? obj.cameraMode
        : undefined,
    gemBalance:
      typeof obj.gemBalance === 'number' && Number.isFinite(obj.gemBalance) && obj.gemBalance >= 0
        ? Math.floor(obj.gemBalance)
        : DEFAULT_SAVE.gemBalance,
    wardrobe: sanitizeWardrobe(obj.wardrobe),
    customMaze: sanitizeCustomMaze(obj.customMaze),
    daily: sanitizeDaily(obj.daily),
    timeTrialBestMs: sanitizeTimeTrialBestMs(obj.timeTrialBestMs),
    timeAttackBest: sanitizeTimeAttackSave(obj.timeAttackBest),
    endlessBlizzardBest: sanitizeEndlessBlizzardSave(obj.endlessBlizzardBest),
    frozenCanyonCleared,
    fishing: sanitizeFishingSave(obj.fishing),
  };
}

function applyLocalMirrors(
  hydrated: SaveData,
  localTT: Record<string, number>,
  localWardrobe: LocalWardrobeBackup | null,
  localTA: { bestScore: number; bestStages: number; bestTimeMs: number; stageBestMs: Record<string, number> },
  localEB: { bestScore: number; bestRings: number; bestDistance: number },
  localFish: FishingSave
): SaveData {
  hydrated.timeTrialBestMs = mergeBestTimes(hydrated.timeTrialBestMs, localTT);
  const ta = hydrated.timeAttackBest ?? { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} };
  hydrated.timeAttackBest = {
    bestScore: Math.max(ta.bestScore, localTA.bestScore),
    bestStages: Math.max(ta.bestStages, localTA.bestStages),
    bestTimeMs: Math.max(ta.bestTimeMs, localTA.bestTimeMs),
    stageBestMs: mergeBestTimes(ta.stageBestMs, localTA.stageBestMs),
  };
  const eb = hydrated.endlessBlizzardBest ?? { ...DEFAULT_ENDLESS_BLIZZARD_SAVE };
  hydrated.endlessBlizzardBest = {
    bestScore: Math.max(eb.bestScore, localEB.bestScore),
    bestRings: Math.max(eb.bestRings, localEB.bestRings),
    bestDistance: Math.max(eb.bestDistance, localEB.bestDistance),
  };
  const fi = hydrated.fishing ?? { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] };
  hydrated.fishing = {
    totalCaught: Math.max(fi.totalCaught, localFish.totalCaught),
    rareCaught: Math.max(fi.rareCaught, localFish.rareCaught),
    legendaryCaught: Math.max(fi.legendaryCaught, localFish.legendaryCaught),
    caughtSpecies: Array.from(new Set([...fi.caughtSpecies, ...localFish.caughtSpecies])),
    biggestWeightKg: Math.max(fi.biggestWeightKg, localFish.biggestWeightKg),
  };
  if (localWardrobe) {
    hydrated.gemBalance = Math.max(hydrated.gemBalance, localWardrobe.gemBalance);
    hydrated.wardrobe = mergeWardrobe(hydrated.wardrobe, localWardrobe.wardrobe);
  }
  return hydrated;
}

export async function loadSave(): Promise<SaveData> {
  if (isInPlayablesEnv()) {
    const rawStr = await loadCloudSaveRaw();
    if (rawStr && rawStr.trim().length > 0) {
      try {
        const parsed = JSON.parse(rawStr);
        lastPersistedCloudJson = rawStr;
        return sanitizeSave(parsed);
      } catch {
        return sanitizeSave(null);
      }
    }
    return sanitizeSave(null);
  }
  const localTT = readLocalTimeTrialTimes();
  const localWardrobe = readLocalWardrobeBackup();
  const localTA = readLocalTimeAttack();
  const localEB = readLocalEndlessBlizzard();
  const localFish = readLocalFishing();
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage) {
    try {
      const raw = await Promise.race([
        pfStorage.get<unknown>(SAVE_KEY, null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ]);
      return applyLocalMirrors(sanitizeSave(raw), localTT, localWardrobe, localTA, localEB, localFish);
    } catch {
      return applyLocalMirrors(sanitizeSave(null), localTT, localWardrobe, localTA, localEB, localFish);
    }
  }
  try {
    const rawStr = window.localStorage.getItem(SAVE_KEY);
    if (rawStr) {
      return applyLocalMirrors(sanitizeSave(JSON.parse(rawStr)), localTT, localWardrobe, localTA, localEB, localFish);
    }
  } catch {
    const mem = memoryFallback.get(SAVE_KEY);
    if (mem) {
      return applyLocalMirrors(sanitizeSave(mem), localTT, localWardrobe, localTA, localEB, localFish);
    }
  }
  return applyLocalMirrors(sanitizeSave(null), localTT, localWardrobe, localTA, localEB, localFish);
}

function flushCloudSaveInternal(): void {
  if (pendingCloudSaveTimer !== null) {
    window.clearTimeout(pendingCloudSaveTimer);
    pendingCloudSaveTimer = null;
  }
  if (!pendingCloudSaveJson || !cloudSaveDirty) return;
  const payload = pendingCloudSaveJson;
  if (payload === lastPersistedCloudJson) {
    cloudSaveDirty = false;
    return;
  }
  lastPersistedCloudJson = payload;
  cloudSaveDirty = false;
  saveCloudSaveRaw(payload).catch(() => {});
}

export function flushSaveNow(data?: SaveData): void {
  if (data) {
    persistSave(data, true);
    return;
  }
  if (isInPlayablesEnv()) {
    flushCloudSaveInternal();
  }
}

export function persistSave(data: SaveData, immediate = false): void {
  const clean = sanitizeSave(data);
  if (isInPlayablesEnv()) {
    const json = JSON.stringify(clean);
    memoryFallback.set(SAVE_KEY, clean);
    pendingCloudSaveJson = json;
    cloudSaveDirty = json !== lastPersistedCloudJson;
    if (immediate) {
      flushCloudSaveInternal();
    } else if (cloudSaveDirty && pendingCloudSaveTimer === null) {
      pendingCloudSaveTimer = window.setTimeout(() => {
        flushCloudSaveInternal();
      }, 250);
    }
    return;
  }
  writeLocalTimeTrialTimes(clean.timeTrialBestMs);
  writeLocalWardrobeBackup(clean.gemBalance, clean.wardrobe);
  if (clean.timeAttackBest) {
    writeLocalTimeAttack(clean.timeAttackBest);
  }
  if (clean.endlessBlizzardBest) {
    writeLocalEndlessBlizzard(clean.endlessBlizzardBest);
  }
  if (clean.fishing) {
    writeLocalFishing(clean.fishing);
  }
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage) {
    pfStorage.set(SAVE_KEY, clean).catch(() => {});
    return;
  }
  memoryFallback.set(SAVE_KEY, clean);
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(clean));
  } catch {
    // Sandboxed iframe fallback already stored in memoryFallback
  }
}

export function registerAutoSave(getSave: () => SaveData): () => void {
  if (isInPlayablesEnv()) {
    return () => {
      flushCloudSaveInternal();
    };
  }
  const pfStorage = window.pillowfort?.storage;
  if (pfStorage?.onAutoSave) {
    try {
      return pfStorage.onAutoSave(
        () => ({ [SAVE_KEY]: sanitizeSave(getSave()) }),
        { intervalMs: 15000 }
      );
    } catch {
      return () => {};
    }
  }
  return () => {};
}

export function isCoarsePointer(): boolean {
  try {
    return window.matchMedia?.('(pointer: coarse)').matches ?? false;
  } catch {
    return false;
  }
}

export function triggerHaptic(ms: number): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Ignore unsupported platforms
  }
}
