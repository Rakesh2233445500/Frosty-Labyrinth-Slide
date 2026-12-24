import * as THREE from 'three';
import { AudioManager } from './audio';
import {
  cloneCustomMaze,
  compileCustomMazeToLevelDef,
  createEmptyCustomMaze,
  createStarterCustomMaze,
  decodeCustomMazeCode,
  encodeCustomMazeCode,
  pickEditorCellTarget,
  pickEditorWallTarget,
} from './customLevel';
import {
  formatDailySeedCode,
  generateDailyLevel,
  getActiveDailyStreak,
  getTodayDateKey,
  recordDailyCompletion,
} from './dailyPuzzle';
import {
  compileLevel,
  createTimeAttackStageLevel,
  FROZEN_CANYON_LEVELS,
  LEVELS,
  SECRET_BONUS_CAVE_LEVEL,
} from './levels';
import { PenguinBody, stepMazePhysics } from './physics';
import {
  DEFAULT_ENDLESS_BLIZZARD_SAVE,
  DEFAULT_FISHING_SAVE,
  DEFAULT_SAVE,
  DEFAULT_TIME_ATTACK_SAVE,
  flushSaveNow,
  loadSave,
  persistSave,
  registerAutoSave,
  triggerHaptic,
} from './platform';
import {
  YT_REWARD_GEMS_BONUS_ID,
  YT_REWARD_GEMS_WARDROBE_ID,
  fetchSystemLanguage,
  getInitialAudioEnabled,
  installGlobalErrorHandlers,
  isInPlayablesEnv,
  notifyFirstFrameReady,
  notifyGameReady,
  requestInterstitialAdSafely,
  requestRewardedAdSafely,
  submitHighScore,
  subscribeAudioEnabledChange,
  subscribeSystemPauseResume,
} from './ytPlayables';
import { IceFishingSession } from './iceFishing';
import { levelToBaseCyclePos, phaseToCyclePos } from './dayNight';
import {
  BLIZZARD_RING_RADII,
  createInitialBlizzardState,
  EndlessBlizzardState,
  generateEndlessBlizzardSector,
  getBlizzardSectorPacing,
} from './endlessBlizzard';
import { Scene3D } from './scene3d';
import {
  SNOWBOARD_AVALANCHE_START_DIST,
  SNOWBOARD_COMBO_DURATION,
  SNOWBOARD_MAX_HEARTS,
  SNOWBOARD_TOTAL_DISTANCE,
  SNOWBOARD_WEATHERS,
  SnowboardRun,
  getSnowboardWeatherInfo,
} from './snowboard';
import { evaluateTimeTrialMedal, getLevelMedalTargets } from './timeTrial';
import {
  CameraMode,
  CompiledLevel,
  CustomMazeGrid,
  DayNightPhase,
  EditorTool,
  EmoteKind,
  GameHandle,
  GameMode,
  GameStateSnapshot,
  GraphicsQuality,
  LevelSelectTab,
  PhotoFilterId,
  SaveData,
  ScreenState,
  SnowboardWeather,
  TrickKind,
  VictoryAnimStyle,
} from './types';
import { TitleDailyInfo, UIController, WardrobeProgressInfo } from './ui';
import {
  HAT_CATALOG,
  HatId,
  SCARF_CATALOG,
  ScarfId,
  TRAIL_CATALOG,
  TrailId,
  WardrobeCategory,
} from './wardrobe';

const DEG2RAD = Math.PI / 180;
const KEY_ROT_ACCEL = 8.4;
const MAX_ANG_VEL = 2.65;
const ANG_DAMPING = 7.2;
const SPEED_BOOST_DURATION = 6.0;
const BONUS_MILESTONE_INTERVAL = 5;
const MAZE_COMBO_DURATION = 4.5;
const MAZE_TRICK_SPEED_THRESHOLD = 180;
const TIME_ATTACK_START_SEC = 25.0;
const TIME_ATTACK_MAX_SEC = 35.0;
const TIME_ATTACK_STAGE_BONUS_SEC = 8.0;

const AIR_TRICK_SEQUENCE: { kind: TrickKind; label: string }[] = [
  { kind: 'backflip', label: 'ARCTIC BACKFLIP!' },
  { kind: 'spin360', label: '360° FROST SPIN!' },
  { kind: 'barrel_roll', label: 'GLACIER BARREL ROLL!' },
  { kind: 'frontflip', label: 'CRYSTAL FRONTFLIP!' },
];

class FrostyLabyrinthGame {
  private readonly scene3d: Scene3D;
  private readonly audio: AudioManager;
  private readonly ui: UIController;
  private readonly timer = new THREE.Timer();

  private save: SaveData = {
    ...DEFAULT_SAVE,
    wardrobe: {
      unlockedHats: [...DEFAULT_SAVE.wardrobe.unlockedHats],
      unlockedScarves: [...DEFAULT_SAVE.wardrobe.unlockedScarves],
      unlockedTrails: [...DEFAULT_SAVE.wardrobe.unlockedTrails],
      equippedHat: DEFAULT_SAVE.wardrobe.equippedHat,
      equippedScarf: DEFAULT_SAVE.wardrobe.equippedScarf,
      equippedTrail: DEFAULT_SAVE.wardrobe.equippedTrail,
    },
    daily: { ...DEFAULT_SAVE.daily, bestTimesByDate: {} },
    timeTrialBestMs: {},
    timeAttackBest: { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} },
    endlessBlizzardBest: { ...DEFAULT_ENDLESS_BLIZZARD_SAVE },
    frozenCanyonCleared: [],
    fishing: { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] },
  };
  private customMaze: CustomMazeGrid = createStarterCustomMaze();
  private screen: ScreenState = 'title';
  private mode: GameMode = 'campaign';
  private paused = false;
  private systemPaused = false;
  private adPaused = false;
  private adInFlight = false;
  private lastInterstitialAtMs = 0;
  private runsSinceInterstitial = 0;
  private endRewardClaimedForRun = false;
  private currentLevelIdx = 0;
  private frozenCanyonIdx = 0;
  private lastTimeTrialLevelIdx = 0;
  private compiled: CompiledLevel = compileLevel(LEVELS[0]);

  // Cozy Ice Fishing & Photo Mode state
  private fishingSession = new IceFishingSession();
  private fishingReturnContext: 'title' | 'next_campaign' | 'next_canyon' | 'resume_level' = 'title';
  private photoModeActive = false;
  private photosTaken = 0;

  // Dynamic Day-Night Cycle, Rideable Husky Companion & Endless Blizzard Survival state
  private dayNightCyclePos = 3.0; // 0=dawn, 1=day, 2=twilight, 3=night
  private dayNightAutoAdvance = true;
  private ridingHusky = false;
  private blocksSmashedTotal = 0;
  private lastBreakableHintAt = 0;
  private blizzardState: EndlessBlizzardState | null = null;
  private lastBlizzardCollapseSfxAt = 0;

  // Daily Puzzle state
  private dailyDateKey = getTodayDateKey();
  private dailySeedCode = formatDailySeedCode(this.dailyDateKey);
  private dailyElapsedSec = 0;

  // Time Trial state
  private timeTrialElapsedMs = 0;

  // Ice Slide Time Attack state
  private timeAttackStage = 1;
  private timeAttackTimeRemaining = TIME_ATTACK_START_SEC;
  private timeAttackTotalElapsedMs = 0;
  private timeAttackStagesCleared = 0;
  private timeAttackCheckpointsHit = 0;
  private timeAttackLastUrgentTickSec = 6;

  // Bonus Snowboarding Descent state
  private snowboardRun: SnowboardRun | null = null;
  private pendingCampaignNextIdx: number | null = null;
  private pendingBonusAfterLevel = false;
  private snowboardDragDeltaX = 0;
  private dragLastClientX = 0;
  private snowboardRunCount = 0;

  // Maze gameplay & trick state
  private score = 0;
  private falls = 0;
  private mazeAngle = 0;
  private mazeAngVel = 0;
  private mazeElapsedSec = 0;
  private hasShield = false;
  private shieldInvulnTimer = 0;
  private speedBoostRemaining = 0;
  private abyssProximity = 0;
  private chasmProximity = 0;
  private windGustIntensity = 0;
  private lastWindGustBurstAt = 0;
  private emoteCount = 0;
  private emoteCooldown = 0;
  private wasInSecretCave = false;
  private hitStopTimer = 0;
  private fallAnim = 0;
  private winAnim = 0;
  private victoryStyleIdx = 0;
  private pendingEndModalDelay = 0;
  private pendingEndModalCb: (() => void) | null = null;
  private readonly VICTORY_STYLES: VictoryAnimStyle[] = ['hop_spin', 'wing_dance', 'slide_twirl'];
  private levelCleared = false;
  private editorTool: EditorTool = 'wall';

  // Ice skating & ramp trick system state
  private activeTrick: TrickKind | null = null;
  private trickTimer = 0;
  private trickDuration = 0.44;
  private trickCooldown = 0;
  private trickCycleIdx = 0;
  private mazeComboCount = 0;
  private mazeComboTimer = 0;
  private mazeTrickBonusScore = 0;
  private mazeTricksLanded = 0;
  private lastSlideSpeed = 0;
  private pendingTrickLanding = false;

  private body: PenguinBody = {
    wx: 0,
    wy: 0,
    z: 0,
    vz: 0,
    vx: 0,
    vy: 0,
    facingRad: 0,
  };

  // Input state
  private keys = new Set<string>();
  private touchRotDir: -1 | 0 | 1 = 0;
  private dragging = false;
  private dragLastAngle = 0;
  private dragPointerId: number | null = null;
  private gamepadJumpPrev = false;
  private unsubscribeAutoSave: () => void = () => {};
  private unsubscribeYtAudio: () => void = () => {};
  private unsubscribeYtLifecycle: () => void = () => {};

  constructor(container: HTMLElement, uiRoot: HTMLElement) {
    installGlobalErrorHandlers();
    this.scene3d = new Scene3D(container);
    this.audio = new AudioManager(isInPlayablesEnv() ? !getInitialAudioEnabled() : false);

    this.ui = new UIController(uiRoot, {
      onStartGame: () => this.startGame(),
      onStartTimeTrial: () => this.startTimeTrial(this.lastTimeTrialLevelIdx),
      onStartTimeAttack: () => this.startTimeAttack(),
      onStartEndlessBlizzard: () => this.startEndlessBlizzard(),
      onStartSecretCaveLevel: () => this.startSecretCaveLevel(),
      onStartDailyPuzzle: () => this.startDailyPuzzle(),
      onStartSnowboardBonus: () => this.startSnowboardBonus(null),
      onOpenIceFishing: () => this.openIceFishing(),
      onFishingAction: () => this.handleFishingAction(),
      onExitIceFishing: () => this.exitIceFishing(),
      onTogglePhotoMode: () => this.togglePhotoMode(),
      onSelectPhotoFilter: (filter) => this.setPhotoFilter(filter),
      onSelectPhotoSky: (phase) => this.setPhotoSky(phase),
      onCapturePhoto: () => this.capturePhoto(),
      onResetPhotoCamera: () => {
        this.audio.playClick();
        this.scene3d.resetPhotoCamera();
      },
      onZoomPhotoCamera: (delta) => this.scene3d.zoomPhotoCamera(delta),
      onToggleHusky: () => this.toggleHusky(),
      onOpenLevelSelect: () =>
        this.openLevelSelect(
          this.mode === 'frozen_canyon'
            ? 'frozen_canyon'
            : this.mode === 'time_trial'
              ? 'time_trial'
              : this.mode === 'secret_cave'
                ? 'secret_cave'
                : 'campaign'
        ),
      onSelectLevel: (idx, selectedMode) => {
        if (selectedMode === 'time_trial') {
          this.startTimeTrial(idx);
        } else {
          this.loadLevel(idx);
        }
      },
      onSelectFrozenCanyon: (idx) => this.startFrozenCanyon(idx),
      onOpenWardrobe: () => this.openWardrobe(),
      onWardrobeAction: (category, itemId) => this.handleWardrobeAction(category, itemId),
      onWatchWardrobeRewardAd: () => {
        void this.watchWardrobeRewardAd();
      },
      onWatchBonusRewardAd: () => {
        void this.watchBonusRewardAd();
      },
      onOpenEditor: () => this.openEditor(),
      onRestartLevel: () => this.restartLevel(),
      onToggleMute: () => this.toggleMute(),
      onCycleGraphicsQuality: () => this.cycleGraphicsQuality(),
      onToggleCameraMode: () => this.toggleCameraMode(),
      onNextLevel: () => this.handleEndPrimary(),
      onBackToTitle: () => this.returnToTitle(),
      onEditorSelectTool: (tool) => {
        this.audio.playClick();
        this.editorTool = tool;
        this.syncSnapshot();
      },
      onEditorTest: () => this.testCustomLevel(),
      onEditorStarter: () => {
        this.audio.playClick();
        this.customMaze = createStarterCustomMaze();
        this.saveCustomMaze();
        this.rebuildEditorPreview();
        this.ui.showToast('Starter layout loaded');
      },
      onEditorClear: () => {
        this.audio.playClick();
        this.customMaze = createEmptyCustomMaze();
        this.saveCustomMaze();
        this.rebuildEditorPreview();
        this.ui.showToast('Canvas cleared');
      },
      onEditorShareCode: () => {
        this.audio.playClick();
        return encodeCustomMazeCode(this.customMaze);
      },
      onEditorImportCode: (code) => this.importCustomLevelCode(code),
      onEditorBack: () => this.returnToTitle(),
      onTouchRotate: (dir) => {
        this.audio.unlockAndStartBgm();
        this.touchRotDir = dir;
      },
      onTouchJump: () => {
        this.audio.unlockAndStartBgm();
        if (this.screen === 'playing' && !this.levelCleared && !this.ui.isAnyModalOpen()) {
          if (this.mode === 'snowboard') {
            this.snowboardRun?.requestJump();
          } else {
            this.triggerMazeTrick();
          }
        }
      },
      onTriggerEmote: (kind) => this.triggerEmote(kind),
    });

    this.ui.setGraphicsQuality(this.scene3d.getGraphicsQuality());
    this.ui.setCameraMode(this.scene3d.getCameraMode());
    this.ui.setMuted(this.audio.isMuted());
    this.bindInputs();
    this.registerWindowHandle();

    // Subscribe to YouTube Playables system audio & pause/resume events
    this.unsubscribeYtAudio = subscribeAudioEnabledChange((enabled) => {
      this.audio.setSystemAudioEnabled(enabled);
      this.ui.setMuted(!enabled);
    });
    this.unsubscribeYtLifecycle = subscribeSystemPauseResume(
      () => {
        this.systemPaused = true;
        this.syncPauseState();
        flushSaveNow(this.save);
      },
      () => {
        this.systemPaused = false;
        this.syncPauseState();
        this.timer.reset();
      }
    );
    void fetchSystemLanguage();

    // Load initial level onto the live 3D title backdrop and paint frame 0 immediately
    this.loadLevelInternal(0, 'campaign', true);
    this.scene3d.updatePenguin(this.body.wx, this.body.wy, 0, 0, 0, false, false, 0, 0, 0.016);
    this.scene3d.update(0.016, this.body.wx, this.body.wy, 0, true);
    this.scene3d.warmupShaders();
    this.scene3d.render();
    this.ui.showTitle(this.save.bestScore, this.getTitleDailyInfo(), this.save.gemBalance);
    notifyFirstFrameReady();

    // Hydrate saved progress asynchronously without blocking first frame
    loadSave().then((loaded) => {
      this.save = loaded;
      if (loaded.customMaze) {
        this.customMaze = cloneCustomMaze(loaded.customMaze);
      }
      this.fishingSession.syncKnownSpecies(loaded.fishing?.caughtSpecies ?? []);
      if (isInPlayablesEnv()) {
        // Inside YouTube Playables, startup audio strictly follows ytgame.system.isAudioEnabled()
        const ytAudioEnabled = getInitialAudioEnabled();
        this.audio.setSystemAudioEnabled(ytAudioEnabled);
        this.ui.setMuted(!ytAudioEnabled);
      } else {
        this.audio.setMuted(loaded.muted);
        this.ui.setMuted(loaded.muted);
      }
      if (loaded.graphicsQuality) {
        this.scene3d.applyGraphicsQuality(loaded.graphicsQuality);
        this.ui.setGraphicsQuality(loaded.graphicsQuality);
      }
      if (loaded.cameraMode) {
        this.scene3d.setCameraMode(loaded.cameraMode);
        this.ui.setCameraMode(loaded.cameraMode);
      }
      this.checkMilestoneCosmeticUnlocks(false);
      this.scene3d.applyWardrobe(
        loaded.wardrobe.equippedHat,
        loaded.wardrobe.equippedScarf,
        loaded.wardrobe.equippedTrail
      );
      if (this.screen === 'title') {
        this.ui.showTitle(this.save.bestScore, this.getTitleDailyInfo(), this.save.gemBalance);
      }
      this.ui.refreshPlayablesAdButtons();
      this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
      this.syncSnapshot();
      this.unsubscribeAutoSave = registerAutoSave(() => ({
        ...this.save,
        customMaze: this.customMaze,
      }));
      notifyGameReady();
    }).catch(() => {
      notifyGameReady();
    });

    requestAnimationFrame((t) => this.loop(t));
  }

  private syncPauseState(): void {
    const shouldPause = this.systemPaused || this.adPaused;
    this.paused = shouldPause;
    this.audio.setSystemPaused(shouldPause);
    if (shouldPause) {
      this.keys.clear();
      this.touchRotDir = 0;
      this.dragging = false;
      this.dragPointerId = null;
      this.snowboardDragDeltaX = 0;
    }
  }

  private updateBestScore(candidate: number): boolean {
    if (!Number.isFinite(candidate)) return false;
    const rounded = Math.max(0, Math.floor(candidate));
    if (rounded > this.save.bestScore) {
      this.save.bestScore = rounded;
      void submitHighScore(this.save.bestScore);
      return true;
    }
    return false;
  }

  private async maybeShowInterstitialBeforeAction(proceed: () => void): Promise<void> {
    this.runsSinceInterstitial += 1;
    const now = Date.now();
    const cooldownElapsed = this.lastInterstitialAtMs === 0 || now - this.lastInterstitialAtMs >= 60_000;
    const shouldRequest =
      isInPlayablesEnv() && !this.adInFlight && (this.runsSinceInterstitial >= 2 || cooldownElapsed);
    if (!shouldRequest) {
      proceed();
      return;
    }
    this.adInFlight = true;
    this.lastInterstitialAtMs = now;
    this.runsSinceInterstitial = 0;
    try {
      await requestInterstitialAdSafely({
        onAdStart: () => {
          this.adPaused = true;
          this.syncPauseState();
        },
        onAdEnd: () => {
          this.adPaused = false;
          this.syncPauseState();
          this.timer.reset();
        },
      });
    } finally {
      this.adInFlight = false;
      proceed();
    }
  }

  private async watchWardrobeRewardAd(): Promise<void> {
    if (!isInPlayablesEnv() || this.adInFlight) return;
    this.adInFlight = true;
    this.ui.setWardrobeRewardAdBusy(true);
    try {
      const res = await requestRewardedAdSafely(YT_REWARD_GEMS_WARDROBE_ID, {
        onAdStart: () => {
          this.adPaused = true;
          this.syncPauseState();
        },
        onAdEnd: () => {
          this.adPaused = false;
          this.syncPauseState();
          this.timer.reset();
        },
      });
      if (res.earned) {
        this.save.gemBalance += 50;
        flushSaveNow(this.save);
        this.audio.playRareTreasure(false);
        this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
        if (this.screen === 'title') {
          this.ui.showTitle(this.save.bestScore, this.getTitleDailyInfo(), this.save.gemBalance);
        }
        this.ui.showToast('💎 +50 Bonus Gems Earned!');
        this.syncSnapshot();
      } else if (res.failed) {
        this.ui.showToast('Ad unavailable right now — try again later');
      } else {
        this.ui.showToast('Watch the full ad to earn +50 Gems');
      }
    } finally {
      this.adInFlight = false;
      this.ui.setWardrobeRewardAdBusy(false);
    }
  }

  private async watchBonusRewardAd(): Promise<void> {
    if (!isInPlayablesEnv() || this.adInFlight || this.endRewardClaimedForRun) return;
    this.adInFlight = true;
    this.ui.setEndRewardAdState(true, false, true);
    try {
      const res = await requestRewardedAdSafely(YT_REWARD_GEMS_BONUS_ID, {
        onAdStart: () => {
          this.adPaused = true;
          this.syncPauseState();
        },
        onAdEnd: () => {
          this.adPaused = false;
          this.syncPauseState();
          this.timer.reset();
        },
      });
      if (res.earned) {
        this.endRewardClaimedForRun = true;
        this.save.gemBalance += 30;
        flushSaveNow(this.save);
        this.audio.playRareTreasure(false);
        this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
        this.ui.setEndRewardAdState(true, true, false);
        this.ui.showToast('💎 +30 Bonus Gems Earned!');
        this.syncSnapshot();
      } else if (res.failed) {
        this.ui.setEndRewardAdState(true, false, false);
        this.ui.showToast('Ad unavailable right now — try again later');
      } else {
        this.ui.setEndRewardAdState(true, false, false);
        this.ui.showToast('Watch the full ad to earn +30 Bonus Gems');
      }
    } finally {
      this.adInFlight = false;
    }
  }

  private getWardrobeProgress(): WardrobeProgressInfo {
    const timeAttackBestStages = Math.max(
      this.save.timeAttackBest?.bestStages ?? 0,
      this.timeAttackStagesCleared
    );
    let timeTrialMedalCount = 0;
    for (const lvl of LEVELS) {
      const best = this.save.timeTrialBestMs[String(lvl.id)];
      if (best !== undefined && evaluateTimeTrialMedal(best, getLevelMedalTargets(lvl)) !== 'none') {
        timeTrialMedalCount++;
      }
    }
    const fi = this.save.fishing ?? DEFAULT_FISHING_SAVE;
    return {
      timeAttackBestStages,
      timeTrialMedalCount,
      fishingTotalCaught: fi.totalCaught,
      fishingRareCaught: fi.rareCaught,
      fishingLegendaryCaught: fi.legendaryCaught,
    };
  }

  private meetsFishingReq(req: string | undefined, prog: WardrobeProgressInfo): boolean {
    if (!req) return false;
    switch (req) {
      case 'catch_1':
        return prog.fishingTotalCaught >= 1;
      case 'catch_2':
        return prog.fishingTotalCaught >= 2;
      case 'catch_3':
        return prog.fishingTotalCaught >= 3;
      case 'rare_fish':
        return prog.fishingRareCaught >= 1 || prog.fishingLegendaryCaught >= 1;
      case 'legendary_fish':
        return prog.fishingLegendaryCaught >= 1;
      default:
        return false;
    }
  }

  private checkMilestoneCosmeticUnlocks(showToast: boolean): string[] {
    const prog = this.getWardrobeProgress();
    const w = this.save.wardrobe;
    const newlyUnlocked: string[] = [];

    for (const item of HAT_CATALOG) {
      if (w.unlockedHats.includes(item.id)) continue;
      if (
        (item.timeAttackStagesReq && prog.timeAttackBestStages >= item.timeAttackStagesReq) ||
        this.meetsFishingReq(item.fishingReq, prog)
      ) {
        w.unlockedHats = [...w.unlockedHats, item.id];
        newlyUnlocked.push(`🎩 ${item.name}`);
      }
    }
    for (const item of SCARF_CATALOG) {
      if (w.unlockedScarves.includes(item.id)) continue;
      if (item.timeTrialMedalsReq && prog.timeTrialMedalCount >= item.timeTrialMedalsReq) {
        w.unlockedScarves = [...w.unlockedScarves, item.id];
        newlyUnlocked.push(`🧣 ${item.name}`);
      }
    }
    for (const item of TRAIL_CATALOG) {
      if (w.unlockedTrails.includes(item.id)) continue;
      if (
        (item.timeAttackStagesReq && prog.timeAttackBestStages >= item.timeAttackStagesReq) ||
        this.meetsFishingReq(item.fishingReq, prog)
      ) {
        w.unlockedTrails = [...w.unlockedTrails, item.id];
        newlyUnlocked.push(`✨ ${item.name}`);
      }
    }

    if (newlyUnlocked.length > 0) {
      persistSave(this.save);
      this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, prog);
      if (showToast) {
        this.audio.playRareTreasure(true);
        this.ui.showToast(`🎁 Wardrobe Unlocked: ${newlyUnlocked.join(' & ')}!`);
      }
    }
    return newlyUnlocked;
  }

  private getTitleDailyInfo(): TitleDailyInfo {
    const todayKey = getTodayDateKey();
    this.dailyDateKey = todayKey;
    this.dailySeedCode = formatDailySeedCode(todayKey);
    const bestTimeMs = this.save.daily.bestTimesByDate[todayKey] ?? null;
    return {
      dateKey: todayKey,
      seedCode: this.dailySeedCode,
      completedToday: this.save.daily.lastCompletedDate === todayKey || bestTimeMs !== null,
      bestTimeMs,
      streak: getActiveDailyStreak(this.save.daily, todayKey),
    };
  }

  private bindInputs(): void {
    window.addEventListener('keydown', (e) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') {
        if (e.code === 'Escape' && this.ui.isShareModalOpen()) {
          this.ui.hideShareModal();
        }
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.audio.unlockAndStartBgm();
      this.keys.add(e.code);

      if (
        e.code === 'KeyP' &&
        this.screen === 'playing' &&
        !this.ui.isAnyModalOpen()
      ) {
        this.togglePhotoMode();
        return;
      }

      if (this.photoModeActive) {
        if (e.code === 'Escape') {
          this.togglePhotoMode(false);
        }
        return;
      }

      if (
        e.code === 'KeyR' &&
        this.screen === 'playing' &&
        this.mode !== 'fishing' &&
        (!this.levelCleared || this.mode === 'time_trial' || this.mode === 'time_attack') &&
        !this.ui.isAnyModalOpen()
      ) {
        this.restartLevel();
      } else if (
        e.code === 'KeyC' &&
        this.screen === 'playing' &&
        this.mode !== 'snowboard' &&
        this.mode !== 'fishing' &&
        !this.ui.isAnyModalOpen()
      ) {
        this.toggleCameraMode();
      } else if (
        e.code === 'KeyH' &&
        this.screen === 'playing' &&
        this.mode !== 'snowboard' &&
        this.mode !== 'fishing' &&
        !this.levelCleared &&
        !this.ui.isAnyModalOpen()
      ) {
        this.toggleHusky();
      } else if (e.code === 'Escape') {
        if (this.ui.isShareModalOpen()) {
          this.ui.hideShareModal();
        } else if (this.ui.isWardrobeOpen()) {
          this.ui.hideWardrobe();
        } else if (this.ui.isLevelSelectOpen()) {
          this.ui.hideLevelSelect();
        } else if (this.mode === 'fishing') {
          this.exitIceFishing();
        } else if (this.screen === 'editor') {
          this.returnToTitle();
        }
      } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
        if (this.screen === 'playing' && this.mode !== 'fishing' && !this.levelCleared && !this.ui.isAnyModalOpen()) {
          if (this.mode === 'snowboard') {
            this.snowboardRun?.requestJump();
          } else {
            this.triggerMazeTrick();
          }
        }
      } else if (e.code === 'Digit1' || e.code === 'Numpad1') {
        if (this.screen === 'playing' && this.mode !== 'snowboard' && this.mode !== 'fishing' && !this.ui.isAnyModalOpen()) {
          this.triggerEmote('slide');
        }
      } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
        if (this.screen === 'playing' && this.mode !== 'snowboard' && this.mode !== 'fishing' && !this.ui.isAnyModalOpen()) {
          this.triggerEmote('flip');
        }
      } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
        if (this.screen === 'playing' && this.mode !== 'snowboard' && this.mode !== 'fishing' && !this.ui.isAnyModalOpen()) {
          this.triggerEmote('squawk');
        }
      } else if (e.code === 'Enter' || e.code === 'Space') {
        if (this.screen === 'title' && !this.ui.isAnyModalOpen()) {
          this.startGame();
        } else if (this.mode === 'fishing' && !this.ui.isAnyModalOpen()) {
          this.handleFishingAction();
        } else if (this.levelCleared && !this.ui.isAnyModalOpen()) {
          this.handleEndPrimary();
        } else if (e.code === 'Space' && this.screen === 'playing' && !this.ui.isAnyModalOpen()) {
          if (this.mode === 'snowboard') {
            this.snowboardRun?.requestJump();
          } else {
            this.triggerMazeTrick();
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    const canvas = this.scene3d.canvas;

    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlockAndStartBgm();
      if (this.photoModeActive) return;
      if (this.ui.isAnyModalOpen()) return;
      if (this.mode === 'fishing') {
        this.handleFishingAction();
        return;
      }
      if (this.screen === 'editor') {
        this.handleEditorClick(e.clientX, e.clientY);
        return;
      }
      if (this.screen !== 'playing' || this.levelCleared) return;

      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.dragLastClientX = e.clientX;
      canvas.setPointerCapture(e.pointerId);

      if (this.mode !== 'snowboard') {
        const pt = this.scene3d.screenToCanonical(e.clientX, e.clientY);
        if (pt) {
          this.dragLastAngle = Math.atan2(pt.wy, pt.wx);
        } else {
          const r = canvas.getBoundingClientRect();
          this.dragLastAngle = Math.atan2(
            e.clientY - (r.top + r.height * 0.5),
            e.clientX - (r.left + r.width * 0.5)
          );
        }
      }
    });

    canvas.addEventListener('pointermove', (e) => {
      if (this.screen === 'editor') {
        this.handleEditorHover(e.clientX, e.clientY);
        return;
      }
      if (!this.dragging || e.pointerId !== this.dragPointerId) return;

      if (this.mode === 'snowboard') {
        const dxPx = e.clientX - this.dragLastClientX;
        this.dragLastClientX = e.clientX;
        const width = Math.max(320, canvas.clientWidth || window.innerWidth);
        this.snowboardDragDeltaX += (dxPx / width) * 21.5;
        return;
      }

      const pt = this.scene3d.screenToCanonical(e.clientX, e.clientY);
      let curAngle: number;
      if (pt) {
        curAngle = Math.atan2(pt.wy, pt.wx);
      } else {
        const r = canvas.getBoundingClientRect();
        curAngle = Math.atan2(
          e.clientY - (r.top + r.height * 0.5),
          e.clientX - (r.left + r.width * 0.5)
        );
      }

      let delta = curAngle - this.dragLastAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      this.dragLastAngle = curAngle;

      const clampedDelta = THREE.MathUtils.clamp(delta, -0.22, 0.22);
      this.mazeAngle += clampedDelta;
      this.mazeAngVel = THREE.MathUtils.clamp(clampedDelta * 42, -MAX_ANG_VEL * 1.4, MAX_ANG_VEL * 1.4);
    });

    const endDrag = (e: PointerEvent) => {
      if (this.dragging && e.pointerId === this.dragPointerId) {
        this.dragging = false;
        this.dragPointerId = null;
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if already released
        }
      }
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
  }

  private pollGamepad(): number {
    try {
      const pads = navigator.getGamepads?.();
      if (!pads) return 0;
      for (const pad of pads) {
        if (!pad) continue;
        const axis = pad.axes[0] ?? 0;
        if (Math.abs(axis) > 0.18) return axis;
        if (pad.buttons[14]?.pressed) return -1;
        if (pad.buttons[15]?.pressed) return 1;
      }
    } catch {
      // Ignore unsupported gamepad API
    }
    return 0;
  }

  private handleEditorHover(clientX: number, clientY: number): void {
    const pt = this.scene3d.screenToCanonical(clientX, clientY);
    if (!pt) {
      this.scene3d.updateEditorHover(this.editorTool, null, null);
      return;
    }
    if (this.editorTool === 'wall') {
      const wall = pickEditorWallTarget(pt.wx, pt.wy);
      this.scene3d.updateEditorHover('wall', wall, null);
    } else {
      const cell = pickEditorCellTarget(pt.wx, pt.wy);
      this.scene3d.updateEditorHover(this.editorTool, null, cell);
    }
  }

  private handleEditorClick(clientX: number, clientY: number): void {
    const pt = this.scene3d.screenToCanonical(clientX, clientY);
    if (!pt) return;

    let changed = false;
    if (this.editorTool === 'wall') {
      const wall = pickEditorWallTarget(pt.wx, pt.wy);
      if (wall) {
        if (wall.kind === 'ring') {
          this.customMaze.ringWalls[wall.ringIdx][wall.segIdx] =
            !this.customMaze.ringWalls[wall.ringIdx][wall.segIdx];
        } else {
          this.customMaze.radialWalls[wall.laneIdx][wall.spokeIdx] =
            !this.customMaze.radialWalls[wall.laneIdx][wall.spokeIdx];
        }
        changed = true;
      }
    } else {
      const cell = pickEditorCellTarget(pt.wx, pt.wy);
      if (cell) {
        const same = (a: { lane: number; sector: number }) =>
          a.lane === cell.laneIdx && a.sector === cell.sectorIdx;

        if (this.editorTool === 'start') {
          this.customMaze.start = { lane: cell.laneIdx, sector: cell.sectorIdx };
          this.customMaze.holes = this.customMaze.holes.filter((h) => !same(h));
          this.customMaze.spikes = (this.customMaze.spikes ?? []).filter((s) => !same(s));
          changed = true;
        } else if (this.editorTool === 'hole') {
          if (same(this.customMaze.start)) {
            this.ui.showToast('Cannot place an abyss on the start cell');
            return;
          }
          const exists = this.customMaze.holes.some(same);
          this.customMaze.holes = exists
            ? this.customMaze.holes.filter((h) => !same(h))
            : [...this.customMaze.holes, { lane: cell.laneIdx, sector: cell.sectorIdx }];
          this.customMaze.ramps = (this.customMaze.ramps ?? []).filter((r) => !same(r));
          this.customMaze.spikes = (this.customMaze.spikes ?? []).filter((s) => !same(s));
          this.customMaze.gems = this.customMaze.gems.filter((g) => !same(g));
          this.customMaze.powerUps = this.customMaze.powerUps.filter((p) => !same(p));
          changed = true;
        } else if (this.editorTool === 'ramp') {
          const ramps = this.customMaze.ramps ?? [];
          const exists = ramps.some(same);
          this.customMaze.ramps = exists
            ? ramps.filter((r) => !same(r))
            : [...ramps, { lane: cell.laneIdx, sector: cell.sectorIdx }];
          this.customMaze.holes = this.customMaze.holes.filter((h) => !same(h));
          this.customMaze.spikes = (this.customMaze.spikes ?? []).filter((s) => !same(s));
          changed = true;
        } else if (this.editorTool === 'spike') {
          if (same(this.customMaze.start)) {
            this.ui.showToast('Cannot place spikes on the start cell');
            return;
          }
          const spikes = this.customMaze.spikes ?? [];
          const exists = spikes.some(same);
          this.customMaze.spikes = exists
            ? spikes.filter((s) => !same(s))
            : [...spikes, { lane: cell.laneIdx, sector: cell.sectorIdx }];
          this.customMaze.holes = this.customMaze.holes.filter((h) => !same(h));
          this.customMaze.ramps = (this.customMaze.ramps ?? []).filter((r) => !same(r));
          this.customMaze.gems = this.customMaze.gems.filter((g) => !same(g));
          this.customMaze.powerUps = this.customMaze.powerUps.filter((p) => !same(p));
          changed = true;
        } else if (this.editorTool === 'gem') {
          const exists = this.customMaze.gems.some(same);
          this.customMaze.gems = exists
            ? this.customMaze.gems.filter((g) => !same(g))
            : [...this.customMaze.gems, { lane: cell.laneIdx, sector: cell.sectorIdx }];
          this.customMaze.holes = this.customMaze.holes.filter((h) => !same(h));
          this.customMaze.spikes = (this.customMaze.spikes ?? []).filter((s) => !same(s));
          changed = true;
        } else if (this.editorTool === 'shield' || this.editorTool === 'speed') {
          const existing = this.customMaze.powerUps.find(same);
          if (existing && existing.type === this.editorTool) {
            this.customMaze.powerUps = this.customMaze.powerUps.filter((p) => !same(p));
          } else {
            this.customMaze.powerUps = [
              ...this.customMaze.powerUps.filter((p) => !same(p)),
              { lane: cell.laneIdx, sector: cell.sectorIdx, type: this.editorTool },
            ];
          }
          this.customMaze.holes = this.customMaze.holes.filter((h) => !same(h));
          this.customMaze.spikes = (this.customMaze.spikes ?? []).filter((s) => !same(s));
          changed = true;
        }
      }
    }

    if (changed) {
      this.audio.playClick();
      this.saveCustomMaze();
      this.rebuildEditorPreview();
    }
  }

  private saveCustomMaze(): void {
    this.save.customMaze = cloneCustomMaze(this.customMaze);
    persistSave(this.save);
  }

  private rebuildEditorPreview(): void {
    if (this.photoModeActive) this.togglePhotoMode(false);
    this.scene3d.setFishingMode(false);
    this.scene3d.setSnowboardMode(false);
    const def = compileCustomMazeToLevelDef(this.customMaze);
    this.compiled = compileLevel(def);
    this.mazeAngle = 0;
    this.mazeAngVel = 0;
    this.resetPenguinToStart();
    this.scene3d.buildLevel(this.compiled);
    this.scene3d.setMazeAngle(0);
    this.scene3d.setEditorMode(true, this.customMaze);
    this.scene3d.updatePenguin(this.body.wx, this.body.wy, 0, 0, 0, false, false, 0, 0, 0.016);
    this.syncSnapshot();
  }

  private loadLevelInternal(
    index: number,
    targetMode:
      | 'campaign'
      | 'frozen_canyon'
      | 'time_trial'
      | 'time_attack'
      | 'endless_blizzard'
      | 'secret_cave'
      | 'daily'
      | 'custom',
    keepTitleScreen = false
  ): void {
    if (this.photoModeActive) this.togglePhotoMode(false);
    this.scene3d.setFishingMode(false);
    this.mode = targetMode;
    this.snowboardRun = null;
    this.pendingBonusAfterLevel = false;
    this.scene3d.setSnowboardMode(false);
    this.audio.setBgmMode('maze');
    this.audio.updateAvalancheRumble(0, false);

    if (targetMode === 'custom') {
      const def = compileCustomMazeToLevelDef(this.customMaze);
      this.compiled = compileLevel(def);
    } else if (targetMode === 'daily') {
      this.dailyDateKey = getTodayDateKey();
      this.dailySeedCode = formatDailySeedCode(this.dailyDateKey);
      this.dailyElapsedSec = 0;
      const dailyDef = generateDailyLevel(this.dailyDateKey);
      this.compiled = compileLevel(dailyDef);
    } else if (targetMode === 'time_attack') {
      const taDef = createTimeAttackStageLevel(this.timeAttackStage);
      this.compiled = compileLevel(taDef);
    } else if (targetMode === 'endless_blizzard') {
      if (!this.blizzardState) {
        this.blizzardState = createInitialBlizzardState();
      }
      this.compiled = generateEndlessBlizzardSector(
        this.blizzardState.seed,
        this.blizzardState.sector
      );
      const pacing = getBlizzardSectorPacing(this.blizzardState.sector);
      this.blizzardState.collapseRadius = pacing.startCollapseRadius;
      this.blizzardState.collapseSpeed = pacing.collapseSpeed;
      this.blizzardState.blizzardIntensity = pacing.blizzardIntensity;
      this.blizzardState.deepestLaneReached = 2;
      this.blizzardState.collapseDanger = 0;
    } else if (targetMode === 'secret_cave') {
      this.compiled = compileLevel(SECRET_BONUS_CAVE_LEVEL);
    } else if (targetMode === 'frozen_canyon') {
      const safeIdx = Math.max(0, Math.min(FROZEN_CANYON_LEVELS.length - 1, index));
      this.frozenCanyonIdx = safeIdx;
      this.compiled = compileLevel(FROZEN_CANYON_LEVELS[safeIdx]);
    } else {
      const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, index));
      this.currentLevelIdx = safeIdx;
      if (targetMode === 'time_trial') {
        this.lastTimeTrialLevelIdx = safeIdx;
        this.timeTrialElapsedMs = 0;
      }
      this.compiled = compileLevel(LEVELS[safeIdx]);
    }

    if (targetMode !== 'endless_blizzard') {
      this.blizzardState = null;
      this.scene3d.setEndlessBlizzardVisuals(false, 340, 0);
      this.ridingHusky = false;
      this.scene3d.setRidingHusky(false);
    } else if (this.blizzardState) {
      this.scene3d.setEndlessBlizzardVisuals(
        true,
        this.blizzardState.collapseRadius,
        this.blizzardState.blizzardIntensity
      );
      this.scene3d.setRidingHusky(this.ridingHusky);
    }

    // Dynamic Day-Night Cycle progression across levels:
    // Title & Secret Cave showcase Deep Starry Night with shimmering Aurora Borealis;
    // Campaign/Trial/Canyon levels cycle Dawn -> Glacial Day -> Golden Twilight -> Aurora Night!
    this.dayNightAutoAdvance = true;
    if (keepTitleScreen || targetMode === 'secret_cave') {
      this.dayNightCyclePos = 3.0;
    } else if (targetMode === 'endless_blizzard') {
      const sec = this.blizzardState?.sector ?? 1;
      this.dayNightCyclePos = (2.15 + (sec - 1) * 0.65) % 4;
    } else if (targetMode === 'time_attack') {
      this.dayNightCyclePos = levelToBaseCyclePos(this.timeAttackStage);
    } else if (targetMode === 'frozen_canyon') {
      this.dayNightCyclePos = levelToBaseCyclePos(this.frozenCanyonIdx + 1);
    } else {
      this.dayNightCyclePos = levelToBaseCyclePos(this.compiled.def.id);
    }
    this.scene3d.applyDayNightCycle(this.dayNightCyclePos);

    this.mazeAngle = this.compiled.def.initialAngleDeg * DEG2RAD;
    this.mazeAngVel = 0;
    this.mazeElapsedSec = 0;
    this.hasShield = targetMode === 'endless_blizzard' ? this.hasShield : false;
    this.shieldInvulnTimer = 0;
    this.speedBoostRemaining = 0;
    this.abyssProximity = 0;
    this.chasmProximity = 0;
    this.wasInSecretCave = targetMode === 'secret_cave';
    this.hitStopTimer = 0;
    this.fallAnim = 0;
    this.winAnim = 0;
    this.pendingEndModalDelay = 0;
    this.pendingEndModalCb = null;
    this.levelCleared = false;
    this.endRewardClaimedForRun = false;
    this.touchRotDir = 0;
    this.activeTrick = null;
    this.trickTimer = 0;
    this.trickCooldown = 0;
    this.mazeComboCount = 0;
    this.mazeComboTimer = 0;
    this.mazeTrickBonusScore = 0;
    this.mazeTricksLanded = 0;
    this.lastSlideSpeed = 0;
    this.pendingTrickLanding = false;

    this.resetPenguinToStart();

    this.scene3d.setEditorMode(false);
    this.scene3d.setAbyssDanger(0, null);
    this.scene3d.buildLevel(this.compiled);
    this.scene3d.setMazeAngle(this.mazeAngle);
    this.scene3d.clearFrostTrail();
    this.audio.updateCavernAmbience(targetMode === 'secret_cave', targetMode === 'secret_cave' ? 0.55 : 0);
    this.audio.updateCanyonAmbience(false);

    if (!keepTitleScreen) {
      this.screen = 'playing';
      this.ui.showPlaying(targetMode);
      this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
    }
    this.syncSnapshot();
  }

  private resetPenguinToStart(): void {
    const cosA = Math.cos(this.mazeAngle);
    const sinA = Math.sin(this.mazeAngle);
    const sl = this.compiled.startLocal;
    this.body.wx = sl.x * cosA - sl.y * sinA;
    this.body.wy = sl.x * sinA + sl.y * cosA;
    this.body.z = 0;
    this.body.vz = 0;
    this.body.vx = 0;
    this.body.vy = 0;
    this.body.facingRad = 0;
    this.activeTrick = null;
    this.trickTimer = 0;
    this.pendingTrickLanding = false;
  }

  public openWardrobe(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.checkMilestoneCosmeticUnlocks(false);
    this.ui.showWardrobe(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
  }

  private handleWardrobeAction(category: WardrobeCategory, itemId: string): void {
    this.audio.unlockAndStartBgm();
    const w = this.save.wardrobe;

    const handleLockedMilestone = (item: {
      name: string;
      unlockSource: string;
      unlockRequirement: string;
      caveLevelId?: number;
    }): boolean => {
      if (item.unlockSource === 'secret_cave') {
        const where =
          item.caveLevelId === 56
            ? 'Aurora Prism Cavern (Levels → Secret Cave)'
            : `the Secret Ice Cave on Level ${item.caveLevelId}`;
        this.ui.showToast(`🔮 Explore ${where} to unlock ${item.name}!`);
        return true;
      }
      if (item.unlockSource === 'time_attack') {
        this.ui.showToast(`⚡ ${item.unlockRequirement} to unlock ${item.name}!`);
        return true;
      }
      if (item.unlockSource === 'time_trial') {
        this.ui.showToast(`⏱ ${item.unlockRequirement} to unlock ${item.name}!`);
        return true;
      }
      return false;
    };

    if (category === 'hat') {
      const item = HAT_CATALOG.find((i) => i.id === itemId);
      if (!item) return;
      const unlocked = w.unlockedHats.includes(item.id as HatId);
      if (!unlocked) {
        if (handleLockedMilestone(item)) return;
        if (this.save.gemBalance < item.cost) {
          this.ui.showToast(`Need ${item.cost} 💎 to unlock ${item.name}`);
          return;
        }
        this.save.gemBalance -= item.cost;
        w.unlockedHats = [...w.unlockedHats, item.id as HatId];
        this.audio.playTrickCombo(3);
        this.ui.showToast(`🎩 Unlocked & Equipped ${item.name}!`);
      } else {
        this.audio.playClick();
        this.ui.showToast(`🎩 Equipped ${item.name}`);
      }
      w.equippedHat = item.id as HatId;
    } else if (category === 'scarf') {
      const item = SCARF_CATALOG.find((i) => i.id === itemId);
      if (!item) return;
      const unlocked = w.unlockedScarves.includes(item.id as ScarfId);
      if (!unlocked) {
        if (handleLockedMilestone(item)) return;
        if (this.save.gemBalance < item.cost) {
          this.ui.showToast(`Need ${item.cost} 💎 to unlock ${item.name}`);
          return;
        }
        this.save.gemBalance -= item.cost;
        w.unlockedScarves = [...w.unlockedScarves, item.id as ScarfId];
        this.audio.playTrickCombo(3);
        this.ui.showToast(`🧣 Unlocked & Equipped ${item.name}!`);
      } else {
        this.audio.playClick();
        this.ui.showToast(`🧣 Equipped ${item.name}`);
      }
      w.equippedScarf = item.id as ScarfId;
    } else {
      const item = TRAIL_CATALOG.find((i) => i.id === itemId);
      if (!item) return;
      const unlocked = w.unlockedTrails.includes(item.id as TrailId);
      if (!unlocked) {
        if (handleLockedMilestone(item)) return;
        if (this.save.gemBalance < item.cost) {
          this.ui.showToast(`Need ${item.cost} 💎 to unlock ${item.name}`);
          return;
        }
        this.save.gemBalance -= item.cost;
        w.unlockedTrails = [...w.unlockedTrails, item.id as TrailId];
        this.audio.playTrickCombo(3);
        this.ui.showToast(`✨ Unlocked & Equipped ${item.name}!`);
      } else {
        this.audio.playClick();
        this.ui.showToast(`✨ Equipped ${item.name}`);
      }
      w.equippedTrail = item.id as TrailId;
    }

    this.scene3d.applyWardrobe(w.equippedHat, w.equippedScarf, w.equippedTrail);
    this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.7, this.body.wy * 0.04, 24, false);
    this.scene3d.triggerPenguinBounce(0.28);
    persistSave(this.save);
    const prog = this.getWardrobeProgress();
    this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, prog);
    if (this.screen === 'title') {
      this.ui.showTitle(this.save.bestScore, this.getTitleDailyInfo(), this.save.gemBalance);
      this.ui.showWardrobe(this.save.gemBalance, this.save.wardrobe, prog);
    }
    this.syncSnapshot();
  }

  public importCustomLevelCode(code: string): boolean {
    const decoded = decodeCustomMazeCode(code);
    if (!decoded) {
      this.ui.showToast('Invalid level code — check and try again');
      return false;
    }
    this.audio.playTrickCombo(2);
    this.customMaze = decoded;
    this.saveCustomMaze();
    if (this.screen === 'editor') {
      this.rebuildEditorPreview();
    }
    this.ui.showToast('📥 Custom labyrinth imported!');
    this.syncSnapshot();
    return true;
  }

  public triggerMazeTrick(): void {
    if (
      this.screen !== 'playing' ||
      this.mode === 'snowboard' ||
      this.levelCleared ||
      this.fallAnim > 0 ||
      this.winAnim > 0 ||
      this.ui.isAnyModalOpen() ||
      this.trickCooldown > 0
    ) {
      return;
    }

    const isAirborne = this.body.z > 0.12;
    const isFastSlide = this.lastSlideSpeed >= MAZE_TRICK_SPEED_THRESHOLD || this.speedBoostRemaining > 0;

    if (!isAirborne && !isFastSlide) {
      // Gentle responsive hop on slow ice so the trick key always feels alive
      this.body.z = Math.max(this.body.z, 0.04);
      this.body.vz = 5.4;
      this.trickCooldown = 0.42;
      this.audio.playSnowboardJump();
      this.scene3d.triggerPenguinBounce(0.2);
      this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.25, this.body.wy * 0.04, 10, false);
      if (this.mazeTricksLanded === 0) {
        this.ui.showToast('⛷️ Launch off a ramp or build sliding speed for Spins & Flips!');
      }
      return;
    }

    let kind: TrickKind;
    let label: string;
    let basePoints: number;

    if (isAirborne) {
      const entry = AIR_TRICK_SEQUENCE[this.trickCycleIdx % AIR_TRICK_SEQUENCE.length];
      this.trickCycleIdx++;
      kind = entry.kind;
      label = entry.label;
      basePoints = 150;
      // Add a crisp hang-time lift so mid-air flips finish cleanly!
      this.body.vz = Math.max(this.body.vz, 3.6);
    } else {
      // High-speed ice skating spin hop!
      kind = this.trickCycleIdx % 2 === 0 ? 'spin360' : 'barrel_roll';
      this.trickCycleIdx++;
      label = kind === 'spin360' ? 'ICE SKATE 360°!' : 'FROST CARVE ROLL!';
      basePoints = 100;
      this.body.z = Math.max(this.body.z, 0.06);
      this.body.vz = 6.9;
    }

    this.activeTrick = kind;
    this.trickDuration = 0.44;
    this.trickTimer = this.trickDuration;
    this.trickCooldown = 0.38;
    this.pendingTrickLanding = true;

    this.mazeComboCount = this.mazeComboTimer > 0 ? this.mazeComboCount + 1 : 1;
    this.mazeComboTimer = MAZE_COMBO_DURATION;
    const mult = Math.min(5, this.mazeComboCount);
    const points = basePoints * mult;
    this.score += points;
    this.mazeTrickBonusScore += points;
    this.mazeTricksLanded++;

    const popupLabel = mult >= 2 ? `${label} ${mult}x` : label;
    this.audio.playTrickCombo(this.mazeComboCount);
    triggerHaptic(18);
    this.scene3d.triggerShake(0.16, 0.12);
    this.scene3d.triggerPenguinBounce(0.26);
    this.scene3d.emitFrostSparkleBurst(
      this.body.wx * 0.04,
      this.body.z + 0.5,
      this.body.wy * 0.04,
      22,
      true
    );
    this.scene3d.spawnWorldShockwaveAtCanonical(
      this.body.wx,
      this.body.wy,
      this.scene3d.getTrailPrimaryColorHex(),
      1.85,
      0.45
    );
    this.ui.showTrickPopup(popupLabel, points, this.mazeComboCount);
    this.syncSnapshot();
  }

  /**
   * Triggers a celebratory penguin emote & dance ('slide' | 'flip' | 'squawk')
   * with 3D animation, synthesized Web Audio SFX, and frost sparkle bursts.
   * Works during free-play, after discovering a Secret Cave, and on the Level Complete screen!
   */
  public triggerEmote(kind: EmoteKind, opts?: { silentToast?: boolean }): void {
    this.audio.unlockAndStartBgm();
    if (this.screen !== 'playing' || this.mode === 'snowboard' || this.fallAnim > 0) {
      return;
    }
    if (this.emoteCooldown > 0 && !opts?.silentToast) {
      return;
    }

    this.emoteCooldown = 0.25;
    this.emoteCount++;
    this.scene3d.triggerPenguinEmote(kind);

    const px = this.body.wx * 0.04;
    const py = this.body.z + (this.winAnim > 0 ? 1.4 : 0.45);
    const pz = this.body.wy * 0.04;

    if (kind === 'slide') {
      this.audio.playEmoteSlide();
      this.scene3d.emitFrostSparkleBurst(px, py, pz, 22, false);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0x7ef6ff, 1.85, 0.52);
      if (!opts?.silentToast) {
        this.ui.showToast('🐧 Belly Slide Dance!');
      }
    } else if (kind === 'flip') {
      this.audio.playEmoteFlip();
      this.scene3d.emitTrickLandingBurst(px, py + 0.2, pz, 2, true);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0xffe27a, 2.2, 0.56);
      if (!opts?.silentToast) {
        this.ui.showToast('🤸 Victory Flip Dance!');
      }
    } else {
      this.audio.playPenguinSquawk(this.emoteCount);
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 18, 0x6ef7d2, 4.4);
      this.scene3d.emitFrostSparkleBurst(px, py + 0.35, pz, 18, true);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0x6ef7d2, 1.95, 0.5);
      if (!opts?.silentToast) {
        this.ui.showToast('📣 Cheerful Squawk! Kwek-kwek!');
      }
    }

    triggerHaptic(14);
    this.syncSnapshot();
  }

  public startGame(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    const startIdx = Math.min(Math.max(0, this.save.highestLevelUnlocked - 1), LEVELS.length - 1);
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(startIdx, 'campaign');
  }

  public startTimeTrial(levelIndex = 0): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, levelIndex));
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(safeIdx, 'time_trial');
    this.ui.showToast(`⏱ Time Trial • Level ${safeIdx + 1}: ${LEVELS[safeIdx].name}`);
  }

  public startTimeAttack(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.timeAttackStage = 1;
    this.timeAttackTimeRemaining = TIME_ATTACK_START_SEC;
    this.timeAttackTotalElapsedMs = 0;
    this.timeAttackStagesCleared = 0;
    this.timeAttackCheckpointsHit = 0;
    this.timeAttackLastUrgentTickSec = 6;
    this.loadLevelInternal(0, 'time_attack');
    this.ui.showToast('⚡ Ice Slide Time Attack! Hit Time Crystals (+5s) before the crystal fades!');
  }

  public startSecretCaveLevel(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(0, 'secret_cave');
    this.audio.playCavernEntryEcho();
    this.ui.showToast('🌌 Aurora Prism Cavern! Activate Crystal Switches & claim the Aurora Crown!');
  }

  public startFrozenCanyon(index = 0): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    const safeIdx = Math.max(0, Math.min(FROZEN_CANYON_LEVELS.length - 1, index));
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(safeIdx, 'frozen_canyon');
    const lvl = FROZEN_CANYON_LEVELS[safeIdx];
    if (lvl.boss) {
      this.audio.playBossTelegraph();
      this.ui.showToast(`👑 BOSS: ${lvl.name} — Hit 3 Glowing Crystal Pillars!`);
    } else {
      this.ui.showToast(`⛰️ Frozen Canyon ${safeIdx + 1}: ${lvl.name}`);
    }
  }

  private finishTimeAttackRun(): void {
    if (this.levelCleared) return;
    this.levelCleared = true;
    this.timeAttackTimeRemaining = 0;
    this.abyssProximity = 0;
    this.chasmProximity = 0;
    this.scene3d.setAbyssDanger(0, null);
    this.ui.updateAbyssVignette(0);
    this.audio.updateSlideWind(0, false, false);
    this.audio.updateCavernAmbience(false, 0);
    this.audio.updateCanyonAmbience(false);

    if (this.timeAttackStagesCleared > 0) {
      // Celebratory 3D penguin victory dance & confetti burst when finishing a successful Time Attack run!
      this.winAnim = 0.01;
      const style = this.VICTORY_STYLES[this.victoryStyleIdx % this.VICTORY_STYLES.length];
      this.victoryStyleIdx++;
      this.scene3d.startVictoryCelebration(style, this.body.wx, this.body.wy, this.timeAttackStagesCleared >= 3);
      this.audio.playVictoryCelebration(false);
    } else {
      this.audio.playAbyssFall();
    }
    this.scene3d.triggerShake(0.35, 0.22);

    const prev = this.save.timeAttackBest ?? { ...DEFAULT_TIME_ATTACK_SAVE, stageBestMs: {} };
    const totalMs = Math.round(this.timeAttackTotalElapsedMs);
    const isNewBest =
      this.score > prev.bestScore ||
      this.timeAttackStagesCleared > prev.bestStages ||
      (prev.bestScore === 0 && totalMs > 0);
    const updated = {
      bestScore: Math.max(prev.bestScore, this.score),
      bestStages: Math.max(prev.bestStages, this.timeAttackStagesCleared),
      bestTimeMs: Math.max(prev.bestTimeMs, totalMs),
      stageBestMs: { ...prev.stageBestMs },
    };
    this.save.timeAttackBest = updated;
    this.updateBestScore(this.score);
    persistSave(this.save, true);
    this.checkMilestoneCosmeticUnlocks(true);

    const showModal = () => {
      this.ui.showTimeAttackComplete({
        stagesCleared: this.timeAttackStagesCleared,
        score: this.score,
        totalElapsedMs: totalMs,
        checkpointsHit: this.timeAttackCheckpointsHit,
        bestScore: updated.bestScore,
        bestStages: updated.bestStages,
        bestTimeMs: updated.bestTimeMs,
        isNewBest,
      });
    };

    if (this.timeAttackStagesCleared > 0) {
      this.pendingEndModalDelay = 0.85;
      this.pendingEndModalCb = showModal;
    } else {
      showModal();
    }
    this.syncSnapshot();
  }

  public startDailyPuzzle(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.score = 0;
    this.falls = 0;
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(0, 'daily');
    this.ui.showToast(`📅 Daily Labyrinth ${this.dailyDateKey} (${this.dailySeedCode})`);
  }

  public startSnowboardBonus(
    nextCampaignIdx: number | null = null,
    forcedWeather?: SnowboardWeather
  ): void {
    if (this.photoModeActive) this.togglePhotoMode(false);
    this.scene3d.setFishingMode(false);
    this.audio.unlockAndStartBgm();
    this.audio.setBgmMode('snowboard', true);
    this.audio.playClick();
    this.audio.playWindWhooshBurst(0.95);
    this.audio.updateCavernAmbience(false, 0);

    this.mode = 'snowboard';
    this.screen = 'playing';
    this.levelCleared = false;
    this.endRewardClaimedForRun = false;
    this.pendingBonusAfterLevel = false;
    this.pendingCampaignNextIdx = nextCampaignIdx;
    this.touchRotDir = 0;
    this.snowboardDragDeltaX = 0;

    // Cycle distinct snowy environments & weather conditions across runs
    const weather: SnowboardWeather =
      forcedWeather ??
      SNOWBOARD_WEATHERS[this.snowboardRunCount % SNOWBOARD_WEATHERS.length].id;
    this.snowboardRunCount++;

    const seed =
      ((nextCampaignIdx ?? 0) + 1) * 7919 +
      this.snowboardRunCount * 104729 +
      (Date.now() & 0xffff);
    this.snowboardRun = new SnowboardRun(seed, weather);
    const weatherInfo = getSnowboardWeatherInfo(weather);

    this.scene3d.setEditorMode(false);
    this.scene3d.setAbyssDanger(0, null);
    this.scene3d.setSnowboardMode(true, this.snowboardRun);
    this.ui.showPlaying('snowboard');
    this.ui.showBonusIntroBanner(true, weatherInfo);
    this.ui.updateHud(this.getSnapshot(), weatherInfo.label);
    this.syncSnapshot();
  }

  public setSnowboardWeather(weather: SnowboardWeather): void {
    if (this.mode !== 'snowboard' || !this.snowboardRun) return;
    this.snowboardRun.weather = weather;
    this.scene3d.applySnowboardWeather(weather);
    const info = getSnowboardWeatherInfo(weather);
    this.ui.updateHud(this.getSnapshot(), info.label);
    this.syncSnapshot();
  }

  public loadLevel(index: number): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.pendingCampaignNextIdx = null;
    this.loadLevelInternal(index, 'campaign');
  }

  public startEndlessBlizzard(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.score = 0;
    this.falls = 0;
    this.hasShield = false;
    this.ridingHusky = false;
    this.pendingCampaignNextIdx = null;
    this.blizzardState = createInitialBlizzardState();
    this.loadLevelInternal(0, 'endless_blizzard');
    this.audio.playWindWhooshBurst(0.95);
    this.ui.showToast('❄️ Endless Blizzard! Escape collapsing rings — Press H to ride Husky!');
  }

  public toggleHusky(forceMount?: boolean): boolean {
    if (this.mode === 'snowboard') return false;
    this.audio.unlockAndStartBgm();
    const next = forceMount !== undefined ? forceMount : !this.ridingHusky;
    if (next === this.ridingHusky) return this.ridingHusky;
    this.ridingHusky = next;
    this.scene3d.setRidingHusky(next);
    this.scene3d.triggerPenguinBounce(0.28);
    if (next) {
      this.audio.playHuskyBark();
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 20, 0xffe27a, 4.6);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0xffe27a, 2.2, 0.52);
      this.ui.showToast('🐺 Mounted Husky Pup! Faster sliding & smash breakable ice blocks!');
      triggerHaptic(18);
    } else {
      this.audio.playClick();
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 10, 0xb8f4ff, 2.8);
      this.ui.showToast('🐧 Dismounted Husky Companion');
    }
    this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
    this.syncSnapshot();
    return this.ridingHusky;
  }

  public setDayNightPhase(phase: DayNightPhase): void {
    this.dayNightAutoAdvance = false;
    this.dayNightCyclePos = phaseToCyclePos(phase);
    this.scene3d.applyDayNightCycle(this.dayNightCyclePos);
    this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
    this.syncSnapshot();
  }

  private finishEndlessBlizzardRun(reason: string): void {
    if (this.levelCleared || !this.blizzardState) return;
    this.levelCleared = true;
    const eb = this.blizzardState;
    eb.active = false;
    this.abyssProximity = 0;
    this.chasmProximity = 0;
    this.scene3d.setAbyssDanger(0, null);
    this.ui.updateAbyssVignette(0);
    this.audio.updateSlideWind(0, false, false);
    this.audio.updateCavernAmbience(false, 0);
    this.audio.updateCanyonAmbience(false);
    this.audio.playAbyssFall();
    this.scene3d.triggerShake(0.65, 0.35);

    const prev = this.save.endlessBlizzardBest ?? { ...DEFAULT_ENDLESS_BLIZZARD_SAVE };
    const distM = Math.round(eb.distanceMeters);
    const isNewBest =
      this.score > prev.bestScore ||
      eb.ringsCleared > prev.bestRings ||
      distM > prev.bestDistance;
    const updated = {
      bestScore: Math.max(prev.bestScore, this.score),
      bestRings: Math.max(prev.bestRings, eb.ringsCleared),
      bestDistance: Math.max(prev.bestDistance, distM),
    };
    this.save.endlessBlizzardBest = updated;
    this.updateBestScore(this.score);
    persistSave(this.save, true);

    this.ui.showEndlessBlizzardComplete({
      sector: eb.sector,
      ringsCleared: eb.ringsCleared,
      distanceMeters: distM,
      blocksSmashed: eb.blocksSmashed,
      score: this.score,
      bestScore: updated.bestScore,
      bestRings: updated.bestRings,
      bestDistance: updated.bestDistance,
      isNewBest,
      reason,
    });
    this.syncSnapshot();
  }

  public restartLevel(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    if (this.mode === 'snowboard') {
      this.startSnowboardBonus(this.pendingCampaignNextIdx);
      return;
    }
    if (this.mode === 'endless_blizzard') {
      this.startEndlessBlizzard();
      return;
    }
    if (this.mode === 'frozen_canyon') {
      this.loadLevelInternal(this.frozenCanyonIdx, 'frozen_canyon');
      return;
    }
    if (this.mode === 'daily') {
      this.loadLevelInternal(0, 'daily');
      return;
    }
    if (this.mode === 'time_trial') {
      this.loadLevelInternal(this.currentLevelIdx, 'time_trial');
      return;
    }
    if (this.mode === 'time_attack') {
      this.startTimeAttack();
      return;
    }
    if (this.mode === 'secret_cave') {
      this.startSecretCaveLevel();
      return;
    }
    this.loadLevelInternal(this.currentLevelIdx, this.mode === 'custom' ? 'custom' : 'campaign');
  }

  public openLevelSelect(tab: LevelSelectTab = 'campaign'): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.ui.showLevelSelect(
      this.save.highestLevelUnlocked,
      this.currentLevelIdx + 1,
      this.save.timeTrialBestMs,
      tab,
      this.save.frozenCanyonCleared ?? []
    );
  }

  public openEditor(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.screen = 'editor';
    this.mode = 'editor';
    this.levelCleared = false;
    this.snowboardRun = null;
    this.scene3d.setSnowboardMode(false);
    this.scene3d.setAbyssDanger(0, null);
    this.audio.setBgmMode('maze');
    this.audio.updateSlideWind(0, false, false);
    this.audio.updateCavernAmbience(false, 0);
    this.audio.updateAvalancheRumble(0, false);
    this.ui.showEditor(this.editorTool);
    this.rebuildEditorPreview();
  }

  public testCustomLevel(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    this.saveCustomMaze();
    this.loadLevelInternal(0, 'custom');
  }

  // =========================================================================
  // COZY ICE FISHING HUB
  // =========================================================================

  public openIceFishing(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    if (this.photoModeActive) this.togglePhotoMode(false);

    // Remember where to return after a cozy fishing break between levels
    if (this.screen === 'title') {
      this.fishingReturnContext = 'title';
    } else if (this.levelCleared && this.mode === 'campaign' && this.currentLevelIdx < LEVELS.length - 1) {
      this.fishingReturnContext = 'next_campaign';
    } else if (this.levelCleared && this.mode === 'frozen_canyon' && this.frozenCanyonIdx < FROZEN_CANYON_LEVELS.length - 1) {
      this.fishingReturnContext = 'next_canyon';
    } else if (this.screen === 'playing' && this.mode !== 'fishing') {
      this.fishingReturnContext = 'resume_level';
    } else {
      this.fishingReturnContext = 'title';
    }

    this.mode = 'fishing';
    this.screen = 'playing';
    this.levelCleared = false;
    this.snowboardRun = null;
    this.touchRotDir = 0;

    // Set cozy Aurora Night sky so northern lights & wind chimes welcome the player!
    this.dayNightCyclePos = 3.0;
    this.scene3d.applyDayNightCycle(this.dayNightCyclePos);
    this.scene3d.setFishingMode(true);
    this.scene3d.setAbyssDanger(0, null);
    this.audio.setBgmMode('maze');
    this.audio.updateSlideWind(0, false, false);
    this.audio.updateCavernAmbience(false, 0);
    this.audio.updateCanyonAmbience(false);
    this.audio.updateAvalancheRumble(0, false);

    this.fishingSession.syncKnownSpecies(this.save.fishing?.caughtSpecies ?? []);
    this.fishingSession.resetToReady();

    const exitLabel =
      this.fishingReturnContext === 'next_campaign'
        ? `▶ Level ${this.currentLevelIdx + 2}`
        : this.fishingReturnContext === 'next_canyon'
          ? `▶ Canyon ${this.frozenCanyonIdx + 2}`
          : this.fishingReturnContext === 'resume_level'
            ? '← Back to Maze'
            : '← Main Menu';
    this.ui.showIceFishing(exitLabel);
    this.ui.updateFishingHud(this.getSnapshot());
    this.syncSnapshot();
  }

  public handleFishingAction(): void {
    if (this.mode !== 'fishing' || this.photoModeActive || this.ui.isAnyModalOpen()) return;
    this.audio.unlockAndStartBgm();
    const aurora = this.scene3d.getDayNightState().auroraStrength;
    const outcome = this.fishingSession.handlePrimaryAction(aurora);

    if (outcome.type === 'cast') {
      this.ui.hideFishingCatch();
      this.audio.playFishingCast();
      triggerHaptic(12);
    } else if (outcome.type === 'reel_hit') {
      this.audio.playFishingReelHit(Boolean(outcome.perfect));
      this.scene3d.spawnFishingSplash(outcome.perfect ? 0xffe478 : 0x7ef8ff, 16);
      this.ui.showToast(outcome.perfect ? '✨ PERFECT REEL!' : '⚡ Nice pull! Keep going!');
      triggerHaptic(16);
    } else if (outcome.type === 'reel_miss') {
      this.audio.playFishingEscape();
      this.ui.showToast('💦 Missed! Watch the glowing zone!');
    } else if (outcome.type === 'escaped') {
      this.audio.playFishingEscape();
      this.scene3d.spawnFishingSplash(0x52a8ff, 14);
      this.ui.showToast('🐟 The fish slipped away! Cast again!');
    } else if (outcome.type === 'caught' && outcome.catchResult) {
      const res = outcome.catchResult;
      const f = res.fish;
      this.audio.playFishingCatch(f.rarity);
      this.scene3d.spawnFishingSplash(f.colorHex, f.rarity === 'legendary' ? 42 : 28);
      triggerHaptic(f.rarity === 'legendary' ? 35 : 22);

      // Award gems & update persistent fishing progress
      this.save.gemBalance += res.gemsAwarded;
      const fi = this.save.fishing ?? { ...DEFAULT_FISHING_SAVE, caughtSpecies: [] };
      fi.totalCaught += 1;
      if (f.rarity === 'rare') fi.rareCaught += 1;
      if (f.rarity === 'legendary') fi.legendaryCaught += 1;
      if (!fi.caughtSpecies.includes(f.id)) {
        fi.caughtSpecies = [...fi.caughtSpecies, f.id];
      }
      if (res.weightKg > fi.biggestWeightKg) {
        fi.biggestWeightKg = res.weightKg;
      }
      this.save.fishing = fi;
      persistSave(this.save);

      const newlyUnlocked = this.checkMilestoneCosmeticUnlocks(false);
      this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
      this.ui.showFishingCatch(res, newlyUnlocked);
      if (newlyUnlocked.length > 0) {
        this.audio.playRareTreasure(true);
      }
    }

    this.ui.updateFishingHud(this.getSnapshot());
    this.syncSnapshot();
  }

  public exitIceFishing(): void {
    this.audio.playClick();
    if (this.photoModeActive) this.togglePhotoMode(false);
    this.scene3d.setFishingMode(false);
    const ctx = this.fishingReturnContext;
    this.fishingReturnContext = 'title';
    if (ctx === 'next_campaign' && this.currentLevelIdx < LEVELS.length - 1) {
      this.loadLevelInternal(this.currentLevelIdx + 1, 'campaign');
    } else if (ctx === 'next_canyon' && this.frozenCanyonIdx < FROZEN_CANYON_LEVELS.length - 1) {
      this.loadLevelInternal(this.frozenCanyonIdx + 1, 'frozen_canyon');
    } else if (ctx === 'resume_level') {
      this.loadLevelInternal(this.currentLevelIdx, 'campaign');
    } else {
      this.returnToTitle();
    }
  }

  // =========================================================================
  // DEDICATED PHOTO MODE
  // =========================================================================

  public togglePhotoMode(force?: boolean): boolean {
    const next = force !== undefined ? force : !this.photoModeActive;
    if (next === this.photoModeActive) return this.photoModeActive;
    if (next && this.screen !== 'playing') return false;

    this.audio.playClick();
    this.photoModeActive = next;
    this.touchRotDir = 0;
    this.dragging = false;

    if (next) {
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateAvalancheRumble(0, false);
      this.scene3d.enterPhotoMode();
      const skyPhase = this.scene3d.getDayNightState().phase;
      this.ui.setPhotoModeVisible(true, this.scene3d.getPhotoFilter(), skyPhase, this.mode === 'fishing');
    } else {
      this.scene3d.exitPhotoMode();
      const skyPhase = this.scene3d.getDayNightState().phase;
      this.ui.setPhotoModeVisible(false, this.scene3d.getPhotoFilter(), skyPhase, this.mode === 'fishing');
    }

    this.syncSnapshot();
    return this.photoModeActive;
  }

  public setPhotoFilter(filter: PhotoFilterId): void {
    this.audio.playClick();
    this.scene3d.setPhotoFilter(filter);
    this.ui.setPhotoFilterActive(filter);
    this.syncSnapshot();
  }

  public setPhotoSky(phase: DayNightPhase): void {
    this.audio.playClick();
    this.dayNightCyclePos = phaseToCyclePos(phase);
    this.scene3d.applyDayNightCycle(this.dayNightCyclePos);
    this.ui.setPhotoSkyActive(phase);
    this.syncSnapshot();
  }

  public capturePhoto(): boolean {
    const dataUrl = this.scene3d.capturePhotoDataUrl();
    if (!dataUrl) {
      this.ui.showToast('Unable to capture screenshot');
      return false;
    }
    this.audio.playCameraShutter();
    this.ui.triggerShutterFlash();
    this.photosTaken += 1;

    try {
      const a = document.createElement('a');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      a.href = dataUrl;
      a.download = `frosty-labyrinth-photo-${stamp}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      // Ignore download restrictions in headless environments
    }

    this.ui.showToast('📸 Screenshot saved as PNG!');
    this.syncSnapshot();
    return true;
  }

  public returnToTitle(): void {
    if (this.photoModeActive) this.togglePhotoMode(false);
    this.scene3d.setFishingMode(false);
    this.audio.playClick();
    this.screen = 'title';
    this.mode = 'campaign';
    this.levelCleared = false;
    this.snowboardRun = null;
    this.pendingCampaignNextIdx = null;
    this.pendingBonusAfterLevel = false;
    this.scene3d.setSnowboardMode(false);
    this.scene3d.setAbyssDanger(0, null);
    this.audio.setBgmMode('maze');
    this.audio.updateSlideWind(0, false, false);
    this.audio.updateCavernAmbience(false, 0);
    this.audio.updateAvalancheRumble(0, false);
    this.loadLevelInternal(this.currentLevelIdx, 'campaign', true);
    this.ui.showTitle(this.save.bestScore, this.getTitleDailyInfo(), this.save.gemBalance);
    this.syncSnapshot();
  }

  private handleEndPrimary(): void {
    this.audio.playClick();
    if (this.adInFlight) return;

    const proceed = () => {
      if (this.mode === 'snowboard') {
        if (this.pendingCampaignNextIdx !== null && this.pendingCampaignNextIdx < LEVELS.length) {
          const nextIdx = this.pendingCampaignNextIdx;
          this.pendingCampaignNextIdx = null;
          this.loadLevelInternal(nextIdx, 'campaign');
        } else {
          this.startSnowboardBonus(null);
        }
        return;
      }

      if (this.mode === 'frozen_canyon') {
        const nextCanyon =
          this.frozenCanyonIdx + 1 < FROZEN_CANYON_LEVELS.length ? this.frozenCanyonIdx + 1 : 0;
        this.loadLevelInternal(nextCanyon, 'frozen_canyon');
        return;
      }

      if (this.mode === 'time_attack') {
        this.startTimeAttack();
        return;
      }

      if (this.mode === 'endless_blizzard') {
        this.startEndlessBlizzard();
        return;
      }

      if (this.mode === 'secret_cave') {
        this.startSecretCaveLevel();
        return;
      }

      if (this.mode === 'time_trial') {
        const nextIdx = this.currentLevelIdx + 1 < LEVELS.length ? this.currentLevelIdx + 1 : 0;
        this.loadLevelInternal(nextIdx, 'time_trial');
        return;
      }

      if (this.mode === 'daily') {
        this.loadLevelInternal(0, 'daily');
        return;
      }

      if (this.mode === 'custom') {
        this.openEditor();
        return;
      }

      // Campaign milestone bonus trigger (after every 5th level)
      if (this.pendingBonusAfterLevel && this.currentLevelIdx + 1 < LEVELS.length) {
        this.pendingBonusAfterLevel = false;
        this.startSnowboardBonus(this.currentLevelIdx + 1);
        return;
      }

      if (this.currentLevelIdx + 1 < LEVELS.length) {
        this.loadLevelInternal(this.currentLevelIdx + 1, 'campaign');
      } else {
        this.score = 0;
        this.falls = 0;
        this.loadLevelInternal(0, 'campaign');
      }
    };

    void this.maybeShowInterstitialBeforeAction(proceed);
  }

  private toggleMute(): void {
    const muted = this.audio.toggleMute();
    this.save.muted = muted;
    this.ui.setMuted(muted);
    persistSave(this.save);
  }

  private pollGamepadJump(): boolean {
    try {
      const pads = navigator.getGamepads?.();
      if (!pads) return false;
      for (const pad of pads) {
        if (!pad) continue;
        if (pad.buttons[0]?.pressed || pad.buttons[12]?.pressed) return true;
      }
    } catch {
      // Ignore unsupported gamepad API
    }
    return false;
  }

  private stepSnowboardSimulation(dt: number): void {
    const run = this.snowboardRun;
    if (!run) return;

    if (this.levelCleared) {
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateAvalancheRumble(0, false);
      this.scene3d.updateSnowboardVisuals(run, dt);
      return;
    }

    let steerInput = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) steerInput -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) steerInput += 1;
    if (this.touchRotDir !== 0) steerInput = this.touchRotDir;
    const padAxis = this.pollGamepad();
    if (Math.abs(padAxis) > 0.18) steerInput = padAxis;

    if (this.pollGamepadJump()) {
      run.requestJump();
    }

    const dragDx = this.snowboardDragDeltaX;
    this.snowboardDragDeltaX = 0;

    const prevIntro = run.introTimer;
    const events = run.step(dt, steerInput, dragDx);

    if (prevIntro > 0 && run.introTimer <= 0) {
      this.ui.showBonusIntroBanner(false);
    }

    // Dynamic downhill alpine wind (intensifies with carving & Blinding Blizzard) + continuous avalanche rumble!
    const blizzardIntensity =
      run.weather === 'blinding_blizzard'
        ? 1.0
        : run.weather === 'twilight_sunset'
          ? 0.38
          : 0.16;
    const stormWindBoost = run.weather === 'blinding_blizzard' ? 1.35 : 1.0;
    this.audio.updateSlideWind(run.speed * 7.5 * stormWindBoost, run.boostRemaining > 0, true, {
      carveIntensity: Math.min(1, Math.abs(run.carveAngle)),
      blizzardIntensity,
    });
    this.audio.updateAvalancheRumble(run.avalancheDanger, true);

    if (events.jumped) {
      this.audio.playSnowboardJump();
      triggerHaptic(10);
      this.scene3d.emitFrostSparkleBurst(run.playerX, 0.16, 0.35, 10, false);
    }

    if (events.trickClears.length > 0) {
      for (const trick of events.trickClears) {
        this.score += trick.points;
        this.audio.playTrickCombo(trick.comboCount);
        triggerHaptic(16);
        this.scene3d.triggerShake(0.16, 0.12);
        this.scene3d.emitFrostSparkleBurst(run.playerX, run.playerY + 0.5, 0, 20, true);
        this.ui.showTrickPopup(trick.label, trick.points, trick.comboCount);
      }
    }

    if (events.collectedGems > 0) {
      this.score += events.collectedGems * 100;
      this.save.gemBalance += events.collectedGems;
      persistSave(this.save);
      this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe);
      this.audio.playGemPickup();
      triggerHaptic(12);
      this.scene3d.triggerShake(0.13, 0.11);
      this.ui.triggerImpactPulse('gem');
      this.scene3d.emitFrostSparkleBurst(run.playerX, run.playerY + 0.65, 0, 14, false);
    }

    if (events.hitRamp) {
      this.score += 75;
      this.audio.playSpeedPickup();
      triggerHaptic(20);
      this.scene3d.triggerShake(0.24, 0.16);
      this.ui.triggerImpactPulse('speed');
      this.scene3d.emitFrostSparkleBurst(run.playerX, run.playerY + 0.3, 0, 22, true);
      this.ui.showToast('⚡ Speed Ramp Boost! Pulling Ahead!');
    }

    if (events.landed) {
      if (run.comboCount > 0) {
        this.scene3d.emitTrickLandingBurst(run.playerX, 0.14, 0.35, run.comboCount, run.boostRemaining > 0);
      } else {
        this.scene3d.emitFrostSparkleBurst(run.playerX, 0.12, 0.4, 14, run.boostRemaining > 0);
      }
    }

    if (events.hitObstacle) {
      this.audio.playShieldBreak();
      this.scene3d.triggerShake(0.55, 0.28);
      this.scene3d.spawnBurst(run.playerX, run.playerY + 0.6, 0, 18, 0x72f2ff, 4.4, 0.62);
      triggerHaptic(32);
      if (!events.wipedOut) {
        this.ui.showToast(
          `❄️ Hit! Avalanche Closing (${Math.ceil(run.avalancheDistance)}m)!`
        );
      }
    }

    if (events.finished || events.wipedOut) {
      this.levelCleared = true;
      this.audio.updateAvalancheRumble(0, false);
      if (events.finished) {
        this.score += 500;
        this.audio.playLevelComplete();
        this.scene3d.emitFrostSparkleBurst(run.playerX, run.playerY + 1.0, 0, 36, true);
        triggerHaptic(28);
      } else {
        this.audio.playAbyssFall();
        if (events.wipedOutByAvalanche) {
          this.scene3d.triggerShake(0.85, 0.45);
        }
      }

      if (this.updateBestScore(this.score)) {
        persistSave(this.save, true);
      }

      const weatherInfo = getSnowboardWeatherInfo(run.weather);
      const hasNext =
        this.pendingCampaignNextIdx !== null && this.pendingCampaignNextIdx < LEVELS.length;
      this.ui.showSnowboardComplete({
        finished: events.finished,
        wipedOutByAvalanche: events.wipedOutByAvalanche,
        weatherLabel: weatherInfo.label,
        gemsCollected: run.gemsCollected,
        trickBonusScore: run.trickBonusScore,
        maxCombo: run.maxCombo,
        scoreEarned: run.scoreEarned,
        totalScore: this.score,
        distanceTraveled: run.distanceTraveled,
        totalDistance: run.totalDistance,
        hasNextCampaignLevel: hasNext,
        nextLevelNum: (this.pendingCampaignNextIdx ?? 0) + 1,
      });
    }

    const weatherInfo = getSnowboardWeatherInfo(run.weather);
    this.scene3d.updateSnowboardVisuals(run, dt);
    this.ui.updateHud(this.getSnapshot(), weatherInfo.label);
    this.syncSnapshot();
  }

  private stepSimulation(dt: number): void {
    if (this.paused) return;

    // Ethereal Aurora Borealis wind-chime ambient soundscape smoothly fades in during Aurora twilight/night and fades out at dawn
    const dnAudio = this.scene3d.getDayNightState();
    this.audio.updateAuroraWindChimes(dnAudio.auroraStrength, this.mode !== 'snowboard', dt);

    // Dedicated Photo Mode freezes gameplay simulation while allowing free-roaming OrbitControls & subtle aurora shimmer
    if (this.photoModeActive) {
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.scene3d.updatePhotoMode(dt);
      this.syncSnapshot();
      return;
    }

    if (this.screen === 'title') {
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.mazeAngle += dt * 0.24;
      this.scene3d.setMazeAngle(this.mazeAngle);
      this.resetPenguinToStart();
      this.scene3d.updatePenguin(this.body.wx, this.body.wy, 45, 0, this.mazeAngle, false, false, 0, 0, dt);
      this.scene3d.update(dt, this.body.wx, this.body.wy, 0.24, true);
      return;
    }

    if (this.screen === 'editor') {
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.scene3d.update(dt, 0, 0, 0, false);
      return;
    }

    if (this.screen !== 'playing') {
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.scene3d.update(dt, this.body.wx, this.body.wy, 0, false);
      return;
    }

    if (this.mode === 'fishing') {
      this.audio.updateAdaptiveMusic(0.08, true, dt);
      if (!this.ui.isAnyModalOpen()) {
        const events = this.fishingSession.update(dt);
        if (events.splashed) {
          this.audio.playFishingSplash();
          this.scene3d.spawnFishingSplash(0x7ef8ff, 14);
        }
        if (events.nibbled) {
          this.audio.playFishingNibble(false);
          this.scene3d.spawnFishingSplash(0x9cf4ff, 8);
        }
        if (events.biteStarted) {
          this.audio.playFishingNibble(true);
          this.scene3d.spawnFishingSplash(0x26ffb8, 22);
          triggerHaptic(20);
        }
        if (events.escaped) {
          this.audio.playFishingEscape();
          this.ui.showToast('🐟 Too slow! The fish slipped away!');
        }
      }
      this.scene3d.updateFishingScene(dt, this.fishingSession);
      this.ui.updateFishingHud(this.getSnapshot());
      this.syncSnapshot();
      return;
    }

    if (this.mode === 'snowboard') {
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.stepSnowboardSimulation(dt);
      return;
    }

    // Pause simulation while any modal (Level Select / Wardrobe / Share) is open
    if (this.ui.isAnyModalOpen()) {
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateCanyonAmbience(false);
      this.audio.updateAdaptiveMusic(0, false, dt);
      this.scene3d.setAbyssDanger(0, null);
      this.ui.updateAbyssVignette(0);
      this.scene3d.update(dt, this.body.wx, this.body.wy, 0, false);
      return;
    }

    // Track live elapsed timers & smooth Day-Night atmospheric cycle progression
    if (!this.levelCleared) {
      this.mazeElapsedSec += dt;
      if (this.dayNightAutoAdvance && this.mode !== 'secret_cave') {
        const cycleRate = this.mode === 'endless_blizzard' ? 0.045 : 0.018;
        this.dayNightCyclePos = (this.dayNightCyclePos + dt * cycleRate) % 4;
        this.scene3d.applyDayNightCycle(this.dayNightCyclePos);
      }
    }
    if (this.mode === 'endless_blizzard' && this.blizzardState && !this.levelCleared) {
      const eb = this.blizzardState;
      eb.elapsedSec += dt;
      eb.distanceMeters += Math.hypot(this.body.vx, this.body.vy) * dt * 0.045;
      eb.collapseRadius = Math.max(24, eb.collapseRadius - eb.collapseSpeed * dt);
      const playerR = Math.hypot(this.body.wx, this.body.wy);
      const margin = eb.collapseRadius - playerR;
      eb.collapseDanger = Math.max(0, Math.min(1, 1 - margin / 75));

      // Detect inward ring crossings to award Rings Cleared!
      const curLane =
        playerR < BLIZZARD_RING_RADII[0]
          ? -1
          : playerR < BLIZZARD_RING_RADII[1]
            ? 0
            : playerR < BLIZZARD_RING_RADII[2]
              ? 1
              : 2;
      if (curLane < eb.deepestLaneReached && curLane >= 0) {
        const clearedDelta = eb.deepestLaneReached - curLane;
        eb.deepestLaneReached = curLane;
        eb.ringsCleared += clearedDelta;
        this.score += clearedDelta * 120;
        this.audio.playBlizzardCollapse();
        this.scene3d.triggerShake(0.22, 0.16);
        this.ui.showTimeBonusFloat(`🌀 +${clearedDelta} RING!`);
      }

      // Periodic subtle ice-crack warning audio when collapsing rim closes in
      if (eb.collapseDanger > 0.62 && performance.now() - this.lastBlizzardCollapseSfxAt > 2400) {
        this.lastBlizzardCollapseSfxAt = performance.now();
        this.audio.playBlizzardCollapse();
      }
      this.scene3d.setEndlessBlizzardVisuals(true, eb.collapseRadius, eb.blizzardIntensity);
    }
    if (this.mode === 'daily' && !this.levelCleared) {
      this.dailyElapsedSec += dt;
    } else if (this.mode === 'time_trial' && !this.levelCleared) {
      this.timeTrialElapsedMs += dt * 1000;
    } else if (this.mode === 'time_attack' && !this.levelCleared) {
      this.timeAttackTotalElapsedMs += dt * 1000;
      this.timeAttackTimeRemaining = Math.max(0, this.timeAttackTimeRemaining - dt);
      if (this.timeAttackTimeRemaining <= 5.0 && this.timeAttackTimeRemaining > 0) {
        const whole = Math.ceil(this.timeAttackTimeRemaining);
        if (whole < this.timeAttackLastUrgentTickSec) {
          this.timeAttackLastUrgentTickSec = whole;
          this.audio.playTimerUrgentTick();
        }
      }
      if (this.timeAttackTimeRemaining <= 0) {
        this.finishTimeAttackRun();
        this.scene3d.update(dt, this.body.wx, this.body.wy, 0, false);
        this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
        return;
      }
    }

    // Brief tactile hit-stop on gem / power-up / boss hits (keep camera & sparkles crisp)
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      this.scene3d.update(dt * 0.35, this.body.wx, this.body.wy, this.mazeAngVel, false);
      this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
      this.syncSnapshot();
      return;
    }

    // Handle active abyss/spike/boulder fall animation
    if (this.fallAnim > 0) {
      this.fallAnim += dt * 1.48;
      this.abyssProximity = 0;
      this.chasmProximity = 0;
      this.scene3d.setAbyssDanger(0, null);
      this.ui.updateAbyssVignette(0);
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateCanyonAmbience(false);
      this.audio.updateAdaptiveMusic(0.05, true, dt);
      this.scene3d.updatePenguin(
        this.body.wx,
        this.body.wy,
        this.body.vx,
        this.body.vy,
        this.body.facingRad,
        false,
        false,
        this.fallAnim,
        0,
        dt
      );
      if (this.fallAnim >= 1) {
        this.fallAnim = 0;
        this.resetPenguinToStart();
        this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 12, 0x9ef4ff, 2.8);
      }
      this.scene3d.update(dt, this.body.wx, this.body.wy, 0, false);
      this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
      return;
    }

    // Handle active portal victory celebration (penguin dances & showers 3D confetti before & during clear overlay!)
    if (this.winAnim > 0) {
      if (this.emoteCooldown > 0) {
        this.emoteCooldown = Math.max(0, this.emoteCooldown - dt);
      }
      if (this.pendingEndModalCb) {
        this.pendingEndModalDelay -= dt;
        if (this.pendingEndModalDelay <= 0) {
          const cb = this.pendingEndModalCb;
          this.pendingEndModalCb = null;
          cb();
        }
      }
      this.winAnim = Math.min(1, this.winAnim + dt * 1.15);
      this.abyssProximity = 0;
      this.chasmProximity = 0;
      this.windGustIntensity = 0;
      this.scene3d.setAbyssDanger(0, null);
      this.ui.updateAbyssVignette(0);
      this.ui.setWindGustFrost(0);
      this.audio.updateSlideWind(0, false, false);
      this.audio.updateCanyonAmbience(false);
      this.audio.updateAdaptiveMusic(0.15, false, dt);
      this.scene3d.updatePenguin(
        this.body.wx,
        this.body.wy,
        0,
        0,
        this.body.facingRad,
        this.hasShield,
        this.speedBoostRemaining > 0,
        0,
        this.winAnim,
        dt
      );
      this.scene3d.update(dt, this.body.wx, this.body.wy, 0.4, false);
      this.syncSnapshot();
      return;
    }

    // 1. Gather rotation & trick input (keyboard + touch buttons + gamepad)
    let rotInput = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) rotInput -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) rotInput += 1;
    if (this.touchRotDir !== 0) rotInput = this.touchRotDir;
    const padAxis = this.pollGamepad();
    if (Math.abs(padAxis) > 0.18) rotInput = padAxis;

    const padJump = this.pollGamepadJump();
    if (padJump && !this.gamepadJumpPrev) {
      this.triggerMazeTrick();
    }
    this.gamepadJumpPrev = padJump;

    if (!this.dragging) {
      if (Math.abs(rotInput) > 0.01) {
        this.mazeAngVel += rotInput * KEY_ROT_ACCEL * dt;
        this.mazeAngVel = THREE.MathUtils.clamp(this.mazeAngVel, -MAX_ANG_VEL, MAX_ANG_VEL);
      } else {
        this.mazeAngVel *= Math.exp(-ANG_DAMPING * dt);
        if (Math.abs(this.mazeAngVel) < 0.005) this.mazeAngVel = 0;
      }
      this.mazeAngle += this.mazeAngVel * dt;
    }

    // 2. Tick power-up, trick & emote timers
    if (this.emoteCooldown > 0) {
      this.emoteCooldown = Math.max(0, this.emoteCooldown - dt);
    }
    if (this.shieldInvulnTimer > 0) {
      this.shieldInvulnTimer = Math.max(0, this.shieldInvulnTimer - dt);
    }
    if (this.speedBoostRemaining > 0) {
      this.speedBoostRemaining = Math.max(0, this.speedBoostRemaining - dt);
    }
    if (this.trickCooldown > 0) {
      this.trickCooldown = Math.max(0, this.trickCooldown - dt);
    }
    if (this.trickTimer > 0) {
      this.trickTimer = Math.max(0, this.trickTimer - dt);
      if (this.trickTimer <= 0) {
        this.activeTrick = null;
      }
    }
    if (this.mazeComboTimer > 0) {
      this.mazeComboTimer = Math.max(0, this.mazeComboTimer - dt);
      if (this.mazeComboTimer <= 0) {
        this.mazeComboCount = 0;
      }
    }

    // 3. Step smooth icy momentum, ramp launch, secret caves, wind gusts, Husky ice smash & collapsing rings
    const events = stepMazePhysics(this.body, this.compiled, this.mazeAngle, this.mazeAngVel, dt, {
      speedBoostActive: this.speedBoostRemaining > 0,
      ridingHusky: this.ridingHusky,
      hasShield: this.hasShield,
      shieldInvuln: this.shieldInvulnTimer > 0,
      elapsedSec: this.mazeElapsedSec,
      collapseRadius:
        this.mode === 'endless_blizzard' && this.blizzardState
          ? this.blizzardState.collapseRadius
          : 0,
    });
    this.lastSlideSpeed = events.slideSpeed;
    this.windGustIntensity =
      this.mode === 'endless_blizzard' && this.blizzardState
        ? Math.max(events.windGustIntensity, this.blizzardState.blizzardIntensity * 0.85)
        : events.windGustIntensity;
    this.ui.setWindGustFrost(this.windGustIntensity);

    // 3b. Husky smashed through breakable glacial ice blocks!
    if (events.smashedBlockIndices.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const bIdx of events.smashedBlockIndices) {
        const bb = this.compiled.breakableBlocks[bIdx];
        if (!bb) continue;
        const bx = bb.cx * cosA - bb.cy * sinA;
        const by = bb.cx * sinA + bb.cy * cosA;
        this.score += 150;
        this.blocksSmashedTotal++;
        if (this.blizzardState) {
          this.blizzardState.blocksSmashed++;
        }
        this.audio.playIceSmash();
        triggerHaptic(26);
        this.scene3d.triggerShake(0.32, 0.22);
        this.scene3d.triggerPenguinBounce(0.28);
        this.scene3d.spawnWorldBurstAtCanonical(bx, by, 28, 0xa8f8ff, 6.2);
        this.scene3d.spawnWorldBurstAtCanonical(bx, by, 12, 0xffffff, 4.8);
        this.scene3d.spawnWorldShockwaveAtCanonical(bx, by, 0x86f6ff, 2.5, 0.52);
        this.ui.showTrickPopup('🐺 ICE SMASH!', 150, 2);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.032);
      }
      this.scene3d.syncCollectibleVisibility(this.compiled);
    } else if (
      events.bumpedBreakableBlock &&
      !this.ridingHusky &&
      performance.now() - this.lastBreakableHintAt > 3500
    ) {
      this.lastBreakableHintAt = performance.now();
      this.ui.showToast('🧊 Cracked Ice Block! Summon Husky (H) to smash straight through!');
    }
    this.scene3d.syncSpikePositions(this.compiled);

    // 3b. Ice Launch Ramp takeoff & trick landing crystal dust bursts
    if (events.hitRampIndex !== -1) {
      this.pendingTrickLanding = true;
      this.audio.playSnowboardJump();
      this.audio.playWindWhooshBurst(0.8);
      triggerHaptic(18);
      this.scene3d.triggerPenguinBounce(0.24);
      this.scene3d.triggerPenguinSquash(0.32);
      this.scene3d.triggerShake(0.18, 0.14);
      this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.35, this.body.wy * 0.04, 22, true);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0xffdf62, 2.0, 0.48);
      if (this.mazeTricksLanded === 0) {
        this.ui.showToast('⛷️ Ramp Launch! Press Space for a Spin or Flip!');
      }
    }

    if (events.landed) {
      this.scene3d.triggerPenguinBounce(0.16);
      this.scene3d.triggerPenguinSquash(-0.26);
      if (this.pendingTrickLanding || this.activeTrick !== null || this.mazeComboCount > 0) {
        this.pendingTrickLanding = false;
        this.scene3d.emitTrickLandingBurst(
          this.body.wx * 0.04,
          0.14,
          this.body.wy * 0.04,
          Math.max(1, this.mazeComboCount),
          this.speedBoostRemaining > 0
        );
      } else {
        this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.14, this.body.wy * 0.04, 14, false);
      }
    }

    // 4. Dynamic Adaptive Soundtrack + wind whoosh, Frozen Canyon wind gusts, icy echoes & abyss-edge draft
    const speedIntensity = THREE.MathUtils.clamp((events.slideSpeed - 110) / 250, 0, 1);
    const comboIntensity =
      this.mazeComboCount > 0 && this.mazeComboTimer > 0
        ? Math.min(0.85, 0.32 + this.mazeComboCount * 0.14)
        : 0;
    const boostBonus = this.speedBoostRemaining > 0 ? 0.42 : 0;
    const airBonus = this.body.z > 0.15 ? 0.22 : 0;
    const musicTarget = THREE.MathUtils.clamp(
      Math.max(speedIntensity, comboIntensity) + boostBonus + airBonus,
      0,
      1
    );
    this.audio.updateAdaptiveMusic(musicTarget, !this.levelCleared, dt);

    this.abyssProximity = events.abyssProximity;
    this.chasmProximity = events.chasmProximity;
    this.scene3d.setAbyssDanger(events.abyssProximity, events.nearestHoleEdgeWorld);
    this.ui.updateAbyssVignette(events.abyssProximity);
    const gustBlizzard = Math.max(
      this.speedBoostRemaining > 0 ? 0.36 : 0.08,
      events.windGustIntensity * 0.92
    );
    this.audio.updateSlideWind(
      events.slideSpeed + events.windGustIntensity * 140,
      this.speedBoostRemaining > 0,
      true,
      {
        carveIntensity: Math.min(1, Math.abs(this.mazeAngVel) / MAX_ANG_VEL),
        blizzardIntensity: gustBlizzard,
        abyssProximity: events.abyssProximity,
      }
    );
    // Dynamic Frozen Canyon howling wind & subtle creaking ice SFX (intensifies in windiest sections & near chasms/bridges!)
    if (this.mode === 'frozen_canyon') {
      const windZoneCount = this.compiled.windGusts.length;
      const canyonWindiness = Math.min(
        1,
        0.3 + (this.frozenCanyonIdx / Math.max(1, FROZEN_CANYON_LEVELS.length - 1)) * 0.45 + Math.min(0.25, windZoneCount * 0.08)
      );
      this.audio.updateCanyonAmbience(true, {
        windGustIntensity: events.windGustIntensity,
        chasmProximity: events.chasmProximity,
        onMovingBridge: events.onMovingBridge,
        canyonWindiness,
      });
    } else {
      this.audio.updateCanyonAmbience(false);
    }
    if (events.windGustIntensity > 0.65 && performance.now() - this.lastWindGustBurstAt > 1400) {
      this.lastWindGustBurstAt = performance.now();
      this.audio.playWindWhooshBurst(Math.min(1, events.windGustIntensity));
    }

    // Atmospheric cavern echo on sliding into a Secret Ice Cave + subtle continuous resonance inside
    if (events.inSecretCave && !this.wasInSecretCave) {
      this.audio.playCavernEntryEcho();
    }
    this.wasInSecretCave = events.inSecretCave;
    this.audio.updateCavernAmbience(events.inSecretCave, events.caveDepth01);

    // Movable Glacial Barrier sliding audio feedback
    if (events.barrierSlideIntensity > 0.12) {
      this.audio.playBarrierSlide(events.barrierSlideIntensity);
    }

    if (events.wallBumpIntensity > 0) {
      this.audio.playWallBump(events.wallBumpIntensity);
      this.scene3d.triggerPenguinBounce(events.wallBumpIntensity * 0.22);
      this.scene3d.triggerPenguinSquash(-Math.min(0.28, events.wallBumpIntensity * 0.26));
      if (events.wallBumpIntensity > 0.55) {
        this.scene3d.triggerShake(events.wallBumpIntensity * 0.25, 0.14);
        this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 8, 0xcff8ff, 2.7);
        this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.25, this.body.wy * 0.04, 10, false);
      }
    }

    // 4b. Secret Bonus Ice Cave discovery & treasure collection!
    if (events.openedSecretCaves.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const cIdx of events.openedSecretCaves) {
        const cave = this.compiled.secretCaves[cIdx];
        const gx = cave.gateX * cosA - cave.gateY * sinA;
        const gy = cave.gateX * sinA + cave.gateY * cosA;
        this.audio.playSecretCaveOpen();
        triggerHaptic(24);
        this.scene3d.triggerShake(0.38, 0.26);
        this.triggerEmote('squawk', { silentToast: true });
        this.scene3d.spawnWorldBurstAtCanonical(gx, gy, 28, 0x7efcff, 5.4);
        this.scene3d.emitTrickLandingBurst(gx * 0.04, 0.4, gy * 0.04, 3, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(gx, gy, 0xffe27a, 2.8, 0.65);
        this.ui.triggerImpactPulse('speed');
        this.ui.showToast('🔮 Secret Ice Cave Discovered! Press 1/2/3 to Celebrate!');
      }
      this.scene3d.syncSecretCaves(this.compiled);
    }

    if (events.collectedRareGems.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const item of events.collectedRareGems) {
        const rg = this.compiled.secretCaves[item.caveIndex].rareGems[item.gemIndex];
        const gx = rg.x * cosA - rg.y * sinA;
        const gy = rg.x * sinA + rg.y * cosA;
        this.save.gemBalance += item.value;
        this.score += item.value * 100;
        persistSave(this.save);
        this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());
        this.audio.playRareTreasure(false);
        triggerHaptic(20);
        this.scene3d.triggerShake(0.22, 0.16);
        this.scene3d.triggerPenguinCelebrate(0.6);
        this.scene3d.spawnWorldBurstAtCanonical(gx, gy, 24, 0xffe27a, 5.2);
        this.scene3d.emitTrickLandingBurst(gx * 0.04, 0.5, gy * 0.04, 2, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(gx, gy, 0xffd54f, 2.3, 0.55);
        this.ui.triggerImpactPulse('speed');
        this.ui.showToast(`🌟 RARE CAVE GEM! +${item.value} 💎`);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.032);
      }
      this.scene3d.syncSecretCaves(this.compiled);
    }

    if (events.collectedOutfitRelics.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const cIdx of events.collectedOutfitRelics) {
        const relic = this.compiled.secretCaves[cIdx].outfitRelic;
        if (!relic) continue;
        const rx = relic.x * cosA - relic.y * sinA;
        const ry = relic.x * sinA + relic.y * cosA;

        const w = this.save.wardrobe;
        let newlyUnlocked = false;
        if (relic.category === 'hat') {
          if (!w.unlockedHats.includes(relic.itemId as HatId)) {
            w.unlockedHats = [...w.unlockedHats, relic.itemId as HatId];
            newlyUnlocked = true;
          }
          w.equippedHat = relic.itemId as HatId;
        } else if (relic.category === 'scarf') {
          if (!w.unlockedScarves.includes(relic.itemId as ScarfId)) {
            w.unlockedScarves = [...w.unlockedScarves, relic.itemId as ScarfId];
            newlyUnlocked = true;
          }
          w.equippedScarf = relic.itemId as ScarfId;
        } else {
          if (!w.unlockedTrails.includes(relic.itemId as TrailId)) {
            w.unlockedTrails = [...w.unlockedTrails, relic.itemId as TrailId];
            newlyUnlocked = true;
          }
          w.equippedTrail = relic.itemId as TrailId;
        }

        if (!newlyUnlocked) {
          // Already unlocked on an earlier visit — award +5 bonus gems instead!
          this.save.gemBalance += 5;
        }
        this.score += 500;
        this.scene3d.applyWardrobe(w.equippedHat, w.equippedScarf, w.equippedTrail);
        persistSave(this.save);
        this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());

        this.audio.playRareTreasure(true);
        triggerHaptic(26);
        this.scene3d.triggerShake(0.26, 0.2);
        this.scene3d.triggerPenguinCelebrate(0.8);
        this.scene3d.spawnWorldBurstAtCanonical(rx, ry, 28, 0xc882ff, 5.5);
        this.scene3d.emitTrickLandingBurst(rx * 0.04, 0.55, ry * 0.04, 3, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(rx, ry, 0xc882ff, 2.6, 0.62);
        this.ui.triggerImpactPulse('gem');
        this.ui.showToast(
          newlyUnlocked
            ? `🎁 SECRET OUTFIT UNLOCKED & EQUIPPED: ${relic.label}!`
            : `🎁 ${relic.label} Relic Bonus: +5 💎!`
        );
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.04);
      }
      this.scene3d.syncSecretCaves(this.compiled);
    }

    // 5. Collected Ice Gems (adds to persistent Wardrobe gem wallet!)
    if (events.collectedGems.length > 0) {
      this.save.gemBalance += events.collectedGems.length;
      persistSave(this.save);
      this.ui.updateWardrobeState(this.save.gemBalance, this.save.wardrobe, this.getWardrobeProgress());

      for (const idx of events.collectedGems) {
        this.score += 100;
        this.audio.playGemPickup();
        if (events.inSecretCave || this.mode === 'frozen_canyon') {
          this.audio.playCrystalChime('gem');
        }
        triggerHaptic(14);
        const g = this.compiled.gems[idx];
        const cosA = Math.cos(this.mazeAngle);
        const sinA = Math.sin(this.mazeAngle);
        const gx = g.x * cosA - g.y * sinA;
        const gy = g.x * sinA + g.y * cosA;
        this.scene3d.spawnWorldBurstAtCanonical(gx, gy, 18, 0x64f4ff, 4.6);
        this.scene3d.emitFrostSparkleBurst(gx * 0.04, 0.45, gy * 0.04, 18, false);
        this.scene3d.spawnWorldShockwaveAtCanonical(gx, gy, 0x6ef8ff, 1.65, 0.48);
        this.scene3d.spawnWorldShockwaveAtCanonical(gx, gy, 0xffffff, 1.05, 0.32);
        this.scene3d.triggerPenguinBounce(0.2);
        this.scene3d.triggerPenguinCelebrate(0.45);
        this.scene3d.triggerShake(0.14, 0.12);
        this.ui.triggerImpactPulse('gem');
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.024);
      }
      this.scene3d.syncCollectibleVisibility(this.compiled);
    }

    // 5b. Crystal Pressure-Plate Switches (Secret Cave puzzle gates & Frozen Canyon glacial barriers)
    if (events.activatedSwitches.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const sw of events.activatedSwitches) {
        const sx = sw.x * cosA - sw.y * sinA;
        const sy = sw.x * sinA + sw.y * cosA;
        const hex = sw.color === 'emerald' ? 0x22ffb8 : sw.color === 'violet' ? 0xb46bff : 0xffd85a;
        this.score += 200;
        this.audio.playSwitchActivate();
        triggerHaptic(22);
        this.scene3d.triggerShake(0.24, 0.18);
        this.scene3d.triggerPenguinCelebrate(0.55);
        this.scene3d.spawnWorldBurstAtCanonical(sx, sy, 22, hex, 4.8);
        this.scene3d.emitFrostSparkleBurst(sx * 0.04, 0.4, sy * 0.04, 22, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(sx, sy, hex, 2.6, 0.6);
        this.ui.triggerImpactPulse('gem');
        const label =
          this.mode === 'frozen_canyon'
            ? '🧊 Glacial Barrier Sliding Open!'
            : sw.color === 'emerald'
              ? '🔷 Emerald Crystal Gate Unlocked!'
              : sw.color === 'violet'
                ? '🔮 Violet Crystal Gate Unlocked!'
                : '✨ Golden Crystal Gate Unlocked!';
        this.ui.showToast(label);
      }
      this.scene3d.syncPuzzleMechanics(this.compiled);
    }

    // 5c. Time-Crystal Checkpoints (Ice Slide Time Attack +Xs bonus!)
    if (events.collectedTimeCrystals.length > 0) {
      const cosA = Math.cos(this.mazeAngle);
      const sinA = Math.sin(this.mazeAngle);
      for (const tc of events.collectedTimeCrystals) {
        const tx = tc.x * cosA - tc.y * sinA;
        const ty = tc.x * sinA + tc.y * cosA;
        this.timeAttackTimeRemaining = Math.min(
          TIME_ATTACK_MAX_SEC,
          this.timeAttackTimeRemaining + tc.bonusSec
        );
        if (this.timeAttackTimeRemaining > 5.0) {
          this.timeAttackLastUrgentTickSec = 6;
        }
        this.timeAttackCheckpointsHit++;
        this.score += 150;
        this.audio.playTimeBonus(false);
        triggerHaptic(16);
        this.scene3d.triggerShake(0.16, 0.12);
        this.scene3d.triggerPenguinBounce(0.22);
        this.scene3d.spawnWorldBurstAtCanonical(tx, ty, 20, 0x38ffd8, 5.0);
        this.scene3d.emitFrostSparkleBurst(tx * 0.04, 0.45, ty * 0.04, 20, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(tx, ty, 0x38ffd8, 2.2, 0.52);
        this.ui.triggerImpactPulse('gem');
        this.ui.showTimeBonusFloat(`+${tc.bonusSec}s`);
      }
      this.scene3d.syncPuzzleMechanics(this.compiled);
    }

    // 6. Collected Power-ups (Ice Shield / Speed Boost)
    if (events.collectedPowerUps.length > 0) {
      for (const idx of events.collectedPowerUps) {
        const pu = this.compiled.powerUps[idx];
        const cosA = Math.cos(this.mazeAngle);
        const sinA = Math.sin(this.mazeAngle);
        const wx = pu.x * cosA - pu.y * sinA;
        const wy = pu.x * sinA + pu.y * cosA;
        this.scene3d.triggerPenguinBounce(0.3);
        this.scene3d.triggerPenguinCelebrate(0.6);
        this.scene3d.triggerShake(0.24, 0.18);
        this.hitStopTimer = Math.max(this.hitStopTimer, 0.04);
        if (pu.type === 'shield') {
          this.hasShield = true;
          this.audio.playShieldPickup();
          this.ui.triggerImpactPulse('shield');
          this.scene3d.spawnWorldBurstAtCanonical(wx, wy, 22, 0x52e5ff, 4.9);
          this.scene3d.emitFrostSparkleBurst(wx * 0.04, 0.5, wy * 0.04, 22, false);
          this.scene3d.spawnWorldShockwaveAtCanonical(wx, wy, 0x52e5ff, 2.2, 0.56);
          this.scene3d.spawnWorldShockwaveAtCanonical(wx, wy, 0xffffff, 1.25, 0.35);
          this.ui.showToast('🛡️ Ice Shield Activated!');
        } else if (pu.type === 'husky') {
          this.ridingHusky = true;
          this.scene3d.setRidingHusky(true);
          this.audio.playHuskyBark();
          this.ui.triggerImpactPulse('speed');
          this.scene3d.spawnWorldBurstAtCanonical(wx, wy, 26, 0xffe27a, 5.4);
          this.scene3d.emitFrostSparkleBurst(wx * 0.04, 0.5, wy * 0.04, 24, true);
          this.scene3d.spawnWorldShockwaveAtCanonical(wx, wy, 0xffe27a, 2.6, 0.6);
          this.ui.showToast('🐺 Husky Companion Joined! Faster sliding & smash ice blocks!');
        } else {
          this.speedBoostRemaining = SPEED_BOOST_DURATION;
          this.audio.playSpeedPickup();
          this.ui.triggerImpactPulse('speed');
          this.scene3d.spawnWorldBurstAtCanonical(wx, wy, 22, 0xffd54f, 5.4);
          this.scene3d.emitFrostSparkleBurst(wx * 0.04, 0.5, wy * 0.04, 24, true);
          this.scene3d.spawnWorldShockwaveAtCanonical(wx, wy, 0xffd54f, 2.3, 0.56);
          this.scene3d.spawnWorldShockwaveAtCanonical(wx, wy, 0xffffff, 1.3, 0.35);
          this.ui.showToast('⚡ Speed Boost!');
        }
        triggerHaptic(18);
      }
      this.scene3d.syncCollectibleVisibility(this.compiled);
    }

    // 7. Ice Shield saved from abyss hole, deep chasm, crystal spikes, or hurled Ice Boulder!
    if (
      events.shieldSavedHoleIndex !== -1 ||
      events.shieldSavedChasmIndex !== -1 ||
      events.shieldSavedSpikeIndex !== -1 ||
      events.shieldSavedBoulderIndex !== -1
    ) {
      this.hasShield = false;
      this.shieldInvulnTimer = 0.75;
      this.audio.playShieldBreak();
      this.scene3d.triggerShake(0.45, 0.24);
      this.scene3d.triggerPenguinBounce(0.32);
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 26, 0x72f2ff, 5.6);
      this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.45, this.body.wy * 0.04, 24, false);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0x72f2ff, 2.5, 0.6);
      this.ui.showToast(
        events.shieldSavedBoulderIndex !== -1
          ? '🛡️ Ice Shield Deflected Ice Boulder!'
          : events.shieldSavedSpikeIndex !== -1
            ? '🛡️ Ice Shield Blocked Spikes!'
            : events.shieldSavedChasmIndex !== -1
              ? '🛡️ Ice Shield Saved You From Chasm!'
              : '🛡️ Ice Shield Saved You!'
      );
      triggerHaptic(28);
    }

    // 7b. Frost Elemental Boss Encounter events (telegraph, boulder throw, Resonance Pillar strikes & defeat!)
    if (this.compiled.boss) {
      const boss = this.compiled.boss;
      if (events.bossAttackTelegraphed) {
        this.audio.playBossTelegraph();
      }
      if (events.bossBouldersLaunched > 0) {
        this.audio.playBossThrow();
        this.scene3d.triggerShake(0.22, 0.16);
      }
      if (events.hitBossNodeIndices.length > 0) {
        const cosA = Math.cos(this.mazeAngle);
        const sinA = Math.sin(this.mazeAngle);
        for (const nIdx of events.hitBossNodeIndices) {
          const node = boss.nodes[nIdx];
          const wx = node.x * cosA - node.y * sinA;
          const wy = node.x * sinA + node.y * cosA;
          const colHex = node.color === 'gold' ? 0xffd85a : node.color === 'emerald' ? 0x36ffc8 : 0x4ef6ff;
          this.score += 400;
          this.scene3d.spawnWorldBurstAtCanonical(wx, wy, 26, colHex, 5.4);
          this.scene3d.spawnWorldBurstAtCanonical(0, 0, 34, 0x8ef8ff, 6.2);
          this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, colHex, 3.8, 0.72);
          this.scene3d.emitFrostSparkleBurst(0, 1.5, 0, 30, true);
          this.scene3d.triggerShake(0.55, 0.32);
          this.scene3d.triggerPenguinCelebrate(0.7);
          this.ui.triggerImpactPulse('speed');
          this.hitStopTimer = Math.max(this.hitStopTimer, 0.05);
          triggerHaptic(30);
        }
        if (events.bossDefeatedNow) {
          this.score += 1000;
          this.audio.playBossDefeat();
          this.scene3d.spawnWorldBurstAtCanonical(0, 0, 56, 0x62fff2, 7.6);
          this.scene3d.spawnConfettiBurst(0, 1.4, 0, 44);
          this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0xffe27a, 4.8, 0.9);
          this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0x5ef6ff, 3.6, 0.7);
          this.scene3d.triggerShake(0.75, 0.45);
          this.ui.showToast('👑 FROST ELEMENTAL SHATTERED! Slide into the Exit Portal!');
        } else {
          this.audio.playBossHit(boss.hp);
          this.ui.showToast(
            boss.phase === 3
              ? '⚡ BOSS ENRAGED (1 HP LEFT)! Watch out for triple ice boulders!'
              : `⚡ CRYSTAL STRIKE! Frost Elemental HP: ${boss.hp}/${boss.maxHp}`
          );
        }
      }
    }

    // 7b. Ice Shield saved penguin from collapsing Blizzard ring!
    if (events.shieldSavedCollapsedRing) {
      this.hasShield = false;
      this.shieldInvulnTimer = 0.85;
      this.audio.playShieldBreak();
      this.scene3d.triggerShake(0.38, 0.22);
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 24, 0x6ce8ff, 5.2);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, 0x6ce8ff, 2.4, 0.55);
      this.ui.showToast('🛡️ Ice Shield deflected the collapsing ring!');
      triggerHaptic(28);
    }

    // 8. Fell into abyss hole, deep canyon chasm, collapsing ring, struck crystal spikes, or crushed by hurled Ice Boulder
    if (
      events.fellHoleIndex !== -1 ||
      events.fellChasmIndex !== -1 ||
      events.fellCollapsedRing ||
      events.hitSpikeIndex !== -1 ||
      events.hitBoulderIndex !== -1
    ) {
      if (this.mode === 'endless_blizzard') {
        const reason = events.fellCollapsedRing
          ? 'The collapsing ice ring swallowed the outer corridor!'
          : events.hitSpikeIndex !== -1
            ? 'Impaled by patrolling blizzard crystal spikes!'
            : 'Dropped into a frozen blizzard abyss!';
        this.finishEndlessBlizzardRun(reason);
        this.scene3d.update(dt, this.body.wx, this.body.wy, 0, false);
        this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
        return;
      }
      this.falls++;
      this.fallAnim = 0.01;
      this.mazeComboCount = 0;
      this.mazeComboTimer = 0;
      this.activeTrick = null;
      this.trickTimer = 0;
      this.audio.playAbyssFall();
      this.scene3d.triggerShake(0.45, 0.26);
      const burstCol =
        events.hitBoulderIndex !== -1
          ? 0x6ce8ff
          : events.hitSpikeIndex !== -1
            ? 0xff4d7a
            : 0x6e52ff;
      this.scene3d.spawnWorldBurstAtCanonical(this.body.wx, this.body.wy, 22, burstCol, 4.2);
      this.scene3d.emitFrostSparkleBurst(this.body.wx * 0.04, 0.3, this.body.wy * 0.04, 18, false);
      this.scene3d.spawnWorldShockwaveAtCanonical(this.body.wx, this.body.wy, burstCol, 2.1, 0.58);
      if (events.hitBoulderIndex !== -1) {
        this.ui.showToast('❄️ Smashed by Ice Boulder! Dodge the warning lanes!');
      }
      triggerHaptic(35);
    }

    // 9. Reached glowing exit portal!
    if (events.reachedPortal) {
      if (this.mode === 'endless_blizzard' && this.blizzardState) {
        const eb = this.blizzardState;
        eb.ringsCleared++;
        eb.sector++;
        eb.distanceMeters += 45;
        this.score += 350 + eb.sector * 80;
        this.audio.playTimeBonus(true);
        triggerHaptic(26);
        this.scene3d.triggerShake(0.26, 0.18);
        this.scene3d.spawnWorldBurstAtCanonical(0, 0, 36, 0x7ef6ff, 6.2);
        this.scene3d.spawnConfettiBurst(0, 1.0, 0, 32);
        this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0x5ef6ff, 3.6, 0.72);
        // Seamlessly generate the next deeper Endless Blizzard labyrinth sector!
        this.loadLevelInternal(0, 'endless_blizzard');
        this.ui.showTimeBonusFloat(`❄️ SECTOR ${eb.sector}!`);
        this.syncSnapshot();
        return;
      }

      if (this.mode === 'time_attack') {
        this.timeAttackStagesCleared++;
        this.timeAttackStage++;
        this.timeAttackTimeRemaining = Math.min(
          TIME_ATTACK_MAX_SEC,
          this.timeAttackTimeRemaining + TIME_ATTACK_STAGE_BONUS_SEC
        );
        if (this.timeAttackTimeRemaining > 5.0) {
          this.timeAttackLastUrgentTickSec = 6;
        }
        this.score += 400 + this.timeAttackStagesCleared * 100;
        this.audio.playTimeBonus(true);
        triggerHaptic(24);
        this.scene3d.triggerShake(0.22, 0.16);
        this.scene3d.spawnWorldBurstAtCanonical(0, 0, 32, 0x38ffd8, 6.0);
        this.scene3d.spawnConfettiBurst(0, 1.0, 0, 38);
        this.scene3d.emitFrostSparkleBurst(0, 0.85, 0, 30, true);
        this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0x38ffd8, 3.4, 0.7);
        this.checkMilestoneCosmeticUnlocks(true);

        // Immediately advance to the next shifting corridor stage!
        this.loadLevelInternal(0, 'time_attack');
        this.ui.showTimeBonusFloat(`+${TIME_ATTACK_STAGE_BONUS_SEC}s STAGE ${this.timeAttackStage}!`);
        this.syncSnapshot();
        return;
      }

      this.levelCleared = true;
      this.winAnim = 0.01;
      this.body.wx = 0;
      this.body.wy = 0;
      this.body.vx = 0;
      this.body.vy = 0;
      this.abyssProximity = 0;
      this.chasmProximity = 0;
      this.scene3d.setAbyssDanger(0, null);
      this.ui.updateAbyssVignette(0);
      this.audio.updateCavernAmbience(false, 0);
      this.audio.updateCanyonAmbience(false);
      const isBossDefeat = Boolean(this.compiled.boss?.defeated);
      const gemsCount = this.compiled.gems.filter((g) => g.collected).length;
      const levelBonus =
        this.mode === 'secret_cave'
          ? 800
          : this.mode === 'frozen_canyon'
            ? 600 + (this.frozenCanyonIdx + 1) * 100 + (isBossDefeat ? 500 : 0)
            : this.mode === 'daily'
              ? 400
              : 250 + (this.currentLevelIdx + 1) * 25;
      this.score += levelBonus;

      // Trigger joyful 3D penguin victory dance & 3D confetti sparkle explosion right at the portal!
      const victoryStyle = this.VICTORY_STYLES[this.victoryStyleIdx % this.VICTORY_STYLES.length];
      this.victoryStyleIdx++;
      this.audio.playVictoryCelebration(isBossDefeat);
      this.scene3d.triggerShake(isBossDefeat ? 0.35 : 0.2, 0.18);
      this.scene3d.startVictoryCelebration(victoryStyle, 0, 0, isBossDefeat);
      this.scene3d.spawnWorldBurstAtCanonical(0, 0, isBossDefeat ? 50 : 36, 0x62fff2, 6.2);
      this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0x62fff2, 3.8, 0.8);
      this.scene3d.spawnWorldShockwaveAtCanonical(0, 0, 0xffe27a, 2.6, 0.58);
      triggerHaptic(isBossDefeat ? 35 : 25);

      let showClearOverlay: () => void;

      if (this.mode === 'frozen_canyon') {
        const canyonId = this.compiled.def.id;
        const cleared = new Set(this.save.frozenCanyonCleared ?? []);
        cleared.add(canyonId);
        this.save.frozenCanyonCleared = Array.from(cleared);
        this.updateBestScore(this.score);
        persistSave(this.save, true);
        showClearOverlay = () => {
          this.ui.showFrozenCanyonComplete({
            canyonNum: this.frozenCanyonIdx + 1,
            totalCanyonLevels: FROZEN_CANYON_LEVELS.length,
            levelName: this.compiled.def.name,
            score: this.score,
            gems: gemsCount,
            totalGems: this.compiled.gems.length,
            trickBonus: this.mazeTrickBonusScore,
            isFinalCanyon: this.frozenCanyonIdx === FROZEN_CANYON_LEVELS.length - 1,
            bossDefeated: isBossDefeat,
          });
        };
      } else if (this.mode === 'secret_cave') {
        if (this.updateBestScore(this.score)) {
          persistSave(this.save, true);
        }
        const firstCave = this.compiled.secretCaves?.[0];
        const rareCollected = firstCave ? firstCave.rareGems.filter((g) => g.collected).length : 0;
        const totalRare = firstCave ? firstCave.rareGems.length : 0;
        const outfitUnlocked = this.save.wardrobe.unlockedHats.includes('aurora_prism_crown');
        showClearOverlay = () => {
          this.ui.showSecretCaveComplete({
            score: this.score,
            gems: gemsCount,
            totalGems: this.compiled.gems.length,
            rareGemsCollected: rareCollected,
            totalRareGems: totalRare,
            outfitUnlocked,
          });
        };
      } else if (this.mode === 'time_trial') {
        const levelNum = this.currentLevelIdx + 1;
        const levelKey = String(levelNum);
        const elapsedMs = Math.max(100, Math.round(this.timeTrialElapsedMs));
        const prevBestMs = this.save.timeTrialBestMs[levelKey] ?? null;
        const isNewBest = prevBestMs === null || elapsedMs < prevBestMs;
        if (isNewBest) {
          this.save.timeTrialBestMs = {
            ...this.save.timeTrialBestMs,
            [levelKey]: elapsedMs,
          };
          persistSave(this.save);
        }
        this.checkMilestoneCosmeticUnlocks(true);
        const bestTimeMs = this.save.timeTrialBestMs[levelKey] ?? elapsedMs;
        const targets = getLevelMedalTargets(this.compiled.def);
        const medal = evaluateTimeTrialMedal(elapsedMs, targets);

        showClearOverlay = () => {
          this.ui.showTimeTrialComplete({
            levelNum,
            levelName: this.compiled.def.name,
            elapsedMs,
            prevBestMs,
            bestTimeMs,
            isNewBest,
            medal,
            targets,
            gems: gemsCount,
            totalGems: this.compiled.gems.length,
            isFinalLevel: this.currentLevelIdx === LEVELS.length - 1,
          });
        };
      } else if (this.mode === 'daily') {
        const elapsedMs = Math.max(100, Math.round(this.dailyElapsedSec * 1000));
        const res = recordDailyCompletion(this.save.daily, this.dailyDateKey, elapsedMs);
        this.save.daily = res.updated;
        this.updateBestScore(this.score);
        persistSave(this.save, true);
        showClearOverlay = () => {
          this.ui.showDailyComplete({
            dateKey: this.dailyDateKey,
            seedCode: this.dailySeedCode,
            levelName: this.compiled.def.name,
            elapsedMs,
            bestTimeMs: this.save.daily.bestTimesByDate[this.dailyDateKey] ?? elapsedMs,
            isNewBest: res.isNewBest,
            streak: this.save.daily.streak,
            gems: gemsCount,
            totalGems: this.compiled.gems.length,
            score: this.score,
          });
        };
      } else {
        const isCustom = this.mode === 'custom';
        const levelNum = this.currentLevelIdx + 1;
        const isFinal = !isCustom && this.currentLevelIdx === LEVELS.length - 1;
        const triggersBonus =
          !isCustom && !isFinal && levelNum % BONUS_MILESTONE_INTERVAL === 0;
        this.pendingBonusAfterLevel = triggersBonus;

        if (!isCustom) {
          this.updateBestScore(this.score);
          const nextUnlock = Math.min(LEVELS.length, this.currentLevelIdx + 2);
          if (nextUnlock > this.save.highestLevelUnlocked) {
            this.save.highestLevelUnlocked = nextUnlock;
          }
          persistSave(this.save, true);
        }

        showClearOverlay = () => {
          this.ui.showLevelComplete(
            levelNum,
            this.compiled.def.name,
            this.score,
            gemsCount,
            this.compiled.gems.length,
            isCustom,
            isFinal,
            triggersBonus,
            this.mazeTrickBonusScore
          );
        };
      }

      // Let the player enjoy the 3D penguin victory dance & confetti explosion before fading in the overlay!
      this.pendingEndModalDelay = isBossDefeat ? 1.15 : 0.85;
      this.pendingEndModalCb = showClearOverlay;
    }

    // 10. Sync 3D visuals & HUD
    const trickProgress =
      this.activeTrick && this.trickDuration > 0
        ? Math.max(0, Math.min(1, 1 - this.trickTimer / this.trickDuration))
        : 0;
    this.scene3d.setMazeAngle(this.mazeAngle);
    this.scene3d.updatePenguin(
      this.body.wx,
      this.body.wy,
      this.body.vx,
      this.body.vy,
      this.body.facingRad,
      this.hasShield,
      this.speedBoostRemaining > 0,
      this.fallAnim,
      this.winAnim,
      dt,
      this.body.z,
      this.activeTrick,
      trickProgress
    );
    this.scene3d.update(dt, this.body.wx, this.body.wy, this.mazeAngVel, false);
    this.ui.updateHud(this.getSnapshot(), this.compiled.def.name);
    this.syncSnapshot();
  }

  private loop(time: number): void {
    this.timer.update(time);
    const dt = Math.min(0.05, Math.max(0.001, this.timer.getDelta()));
    this.stepSimulation(dt);
    this.scene3d.render();
    requestAnimationFrame((t) => this.loop(t));
  }

  private getSnapshot(): GameStateSnapshot {
    const gemsCollected =
      this.mode === 'snowboard' && this.snowboardRun
        ? this.snowboardRun.gemsCollected
        : this.compiled.gems.filter((g) => g.collected).length;
    const todayKey = this.dailyDateKey;
    const bestTimeMs = this.save.daily.bestTimesByDate[todayKey] ?? null;
    const sb = this.snowboardRun;

    const isTimeTrial = this.mode === 'time_trial';
    const isTimeAttack = this.mode === 'time_attack';
    const isEndlessBlizzard = this.mode === 'endless_blizzard';
    const isSecretCaveLevel = this.mode === 'secret_cave';
    const isFrozenCanyon = this.mode === 'frozen_canyon';
    const ttLevelNum = this.currentLevelIdx + 1;
    const ttTargets = getLevelMedalTargets(this.compiled.def);
    const ttBestMs = this.save.timeTrialBestMs[String(ttLevelNum)] ?? null;
    const ttElapsedMs = Math.round(this.timeTrialElapsedMs);
    const ttCompareMs = ttBestMs ?? ttTargets.goldMs;
    const ttSplitDeltaMs = isTimeTrial ? ttElapsedMs - ttCompareMs : null;

    const taBest = this.save.timeAttackBest ?? DEFAULT_TIME_ATTACK_SAVE;
    const ebBest = this.save.endlessBlizzardBest ?? DEFAULT_ENDLESS_BLIZZARD_SAVE;
    const eb = this.blizzardState;
    const dn = this.scene3d.getDayNightState();

    const isFinalCampaignClear =
      this.levelCleared && this.mode === 'campaign' && this.currentLevelIdx === LEVELS.length - 1;
    const isTimeAttackOver = this.levelCleared && isTimeAttack && this.timeAttackTimeRemaining <= 0;
    const isEndlessBlizzardOver = this.levelCleared && isEndlessBlizzard;

    const isAirborne = this.body.z > 0.12;
    const canTrick =
      isAirborne || this.lastSlideSpeed >= MAZE_TRICK_SPEED_THRESHOLD || this.speedBoostRemaining > 0;
    const w = this.save.wardrobe;

    const firstCave = this.compiled.secretCaves?.[0] ?? null;
    const totalRareGems = firstCave ? firstCave.rareGems.length : 0;
    const rareGemsCollected = firstCave
      ? firstCave.rareGems.filter((g) => g.collected).length
      : 0;
    const switchesActivated = this.compiled.crystalSwitches.filter((s) => s.activated).length;
    const totalSwitches = this.compiled.crystalSwitches.length;

    return {
      screen: isFinalCampaignClear || isTimeAttackOver || isEndlessBlizzardOver ? 'gameover' : this.screen,
      mode: this.mode,
      score: this.score,
      lives: sb ? sb.hearts : 3,
      level: isEndlessBlizzard
        ? eb?.sector ?? 1
        : isTimeAttack
          ? this.timeAttackStage
          : isSecretCaveLevel
            ? 56
            : isFrozenCanyon
              ? FROZEN_CANYON_LEVELS[this.frozenCanyonIdx]?.id ?? 57
              : this.mode === 'campaign' || isTimeTrial
                ? ttLevelNum
                : 0,
      totalLevels: isFrozenCanyon ? FROZEN_CANYON_LEVELS.length : LEVELS.length,
      gemsCollected,
      totalGems: this.compiled.gems.length,
      falls: this.falls,
      mazeAngle: Math.round(this.mazeAngle * 1000) / 1000,
      hasShield: this.hasShield,
      speedBoostRemaining: Math.round(this.speedBoostRemaining * 100) / 100,
      abyssProximity: Math.round(this.abyssProximity * 100) / 100,
      chasmProximity: Math.round(this.chasmProximity * 100) / 100,
      musicIntensity: Math.round(this.audio.getMusicIntensity() * 100) / 100,
      canyonAudioIntensity: Math.round(this.audio.getCanyonAudioIntensity() * 100) / 100,
      auroraChimeLevel: Math.round(this.audio.getAuroraChimeLevel() * 100) / 100,
      switchesActivated,
      totalSwitches,
      secretCave: {
        hasCave: firstCave !== null,
        opened: firstCave ? firstCave.opened : false,
        inCave: this.wasInSecretCave,
        rareGemsCollected,
        totalRareGems,
        outfitCollected: firstCave?.outfitRelic ? firstCave.outfitRelic.collected : false,
        hasOutfit: Boolean(firstCave?.outfitRelic),
      },
      isCustomLevel: this.mode === 'custom',
      isDailyPuzzle: this.mode === 'daily',
      isTimeTrial,
      isTimeAttack,
      isEndlessBlizzard,
      isSecretCaveLevel,
      isFrozenCanyon,
      frozenCanyonIndex: this.frozenCanyonIdx,
      windGustIntensity: Math.round(this.windGustIntensity * 100) / 100,
      dayNight: {
        phase: dn.phase,
        label: dn.label,
        icon: dn.icon,
        cyclePos: Math.round(dn.cyclePos * 100) / 100,
        auroraStrength: Math.round(dn.auroraStrength * 100) / 100,
        starStrength: Math.round(dn.starStrength * 100) / 100,
      },
      husky: {
        riding: this.ridingHusky,
        blocksSmashed: this.blocksSmashedTotal,
        remainingBreakableBlocks: this.compiled.breakableBlocks.filter((b) => !b.broken).length,
      },
      endlessBlizzard: {
        active: isEndlessBlizzard && Boolean(eb?.active),
        sector: eb?.sector ?? 1,
        ringsCleared: eb?.ringsCleared ?? 0,
        distanceMeters: Math.round(eb?.distanceMeters ?? 0),
        collapseRadius: Math.round(eb?.collapseRadius ?? 320),
        collapseDanger: Math.round((eb?.collapseDanger ?? 0) * 100) / 100,
        blizzardIntensity: Math.round((eb?.blizzardIntensity ?? 0) * 100) / 100,
        bestScore: ebBest.bestScore,
        bestRings: ebBest.bestRings,
        bestDistance: ebBest.bestDistance,
      },
      boss: {
        active: Boolean(this.compiled.boss),
        name: this.compiled.boss?.name ?? '',
        hp: this.compiled.boss?.hp ?? 0,
        maxHp: this.compiled.boss?.maxHp ?? 0,
        phase: this.compiled.boss?.phase ?? 1,
        defeated: this.compiled.boss?.defeated ?? false,
        portalLocked: Boolean(this.compiled.boss && !this.compiled.boss.defeated),
        activeBoulders: this.compiled.boss?.boulders.length ?? 0,
        nodesRemaining: this.compiled.boss
          ? this.compiled.boss.nodes.filter((n) => !n.activated).length
          : 0,
      },
      victoryAnim: {
        active: this.winAnim > 0,
        style: this.winAnim > 0 ? this.scene3d.getVictoryAnimStyle() : null,
        confettiActive: this.scene3d.hasActiveConfetti(),
      },
      activeEmote: this.scene3d.getActiveEmote(),
      emoteCount: this.emoteCount,
      graphicsQuality: this.scene3d.getGraphicsQuality(),
      cameraMode: this.scene3d.getCameraMode(),
      editorTool: this.editorTool,
      tricks: {
        airborne: isAirborne,
        height: Math.round(this.body.z * 100) / 100,
        canTrick,
        activeTrick: this.activeTrick,
        comboCount: this.mazeComboCount,
        comboMultiplier: Math.max(1, Math.min(5, this.mazeComboCount)),
        comboTimer: Math.round(this.mazeComboTimer * 100) / 100,
        comboMaxTimer: MAZE_COMBO_DURATION,
        trickBonusScore: this.mazeTrickBonusScore,
        tricksLanded: this.mazeTricksLanded,
      },
      wardrobe: {
        gemBalance: this.save.gemBalance,
        equippedHat: w.equippedHat,
        equippedScarf: w.equippedScarf,
        equippedTrail: w.equippedTrail,
        unlockedCount: w.unlockedHats.length + w.unlockedScarves.length + w.unlockedTrails.length,
      },
      daily: {
        dateKey: todayKey,
        seedCode: this.dailySeedCode,
        elapsedSec: Math.round(this.dailyElapsedSec * 10) / 10,
        completedToday: this.save.daily.lastCompletedDate === todayKey || bestTimeMs !== null,
        bestTimeMs,
        streak: getActiveDailyStreak(this.save.daily, todayKey),
        bestStreak: this.save.daily.bestStreak,
      },
      timeTrial: {
        active: isTimeTrial,
        elapsedMs: ttElapsedMs,
        bestTimeMs: ttBestMs,
        goldMs: ttTargets.goldMs,
        silverMs: ttTargets.silverMs,
        bronzeMs: ttTargets.bronzeMs,
        currentMedal: evaluateTimeTrialMedal(ttElapsedMs, ttTargets),
        splitDeltaMs: ttSplitDeltaMs,
      },
      timeAttack: {
        active: isTimeAttack,
        stage: this.timeAttackStage,
        timeRemaining: Math.round(this.timeAttackTimeRemaining * 100) / 100,
        maxTime: TIME_ATTACK_MAX_SEC,
        totalElapsedMs: Math.round(this.timeAttackTotalElapsedMs),
        stagesCleared: this.timeAttackStagesCleared,
        checkpointsHit: this.timeAttackCheckpointsHit,
        bestScore: taBest.bestScore,
        bestStages: taBest.bestStages,
        bestTimeMs: taBest.bestTimeMs,
        isLowTime: isTimeAttack && this.timeAttackTimeRemaining <= 6.0,
      },
      snowboard: {
        active: this.mode === 'snowboard' && sb !== null,
        weather: sb ? sb.weather : 'alpine_day',
        weatherLabel: sb ? getSnowboardWeatherInfo(sb.weather).label : 'Crisp Alpine Day',
        distanceRemaining: sb ? Math.round(sb.distanceRemaining) : SNOWBOARD_TOTAL_DISTANCE,
        totalDistance: sb ? sb.totalDistance : SNOWBOARD_TOTAL_DISTANCE,
        speed: sb ? Math.round(sb.speed * 10) / 10 : 0,
        gemsCollected: sb ? sb.gemsCollected : 0,
        hearts: sb ? sb.hearts : SNOWBOARD_MAX_HEARTS,
        maxHearts: SNOWBOARD_MAX_HEARTS,
        airborne: sb ? sb.airborne : false,
        boostRemaining: sb ? Math.round(sb.boostRemaining * 10) / 10 : 0,
        playerX: sb ? Math.round(sb.playerX * 100) / 100 : 0,
        playerY: sb ? Math.round(sb.playerY * 100) / 100 : 0,
        avalancheDistance: sb ? Math.round(sb.avalancheDistance * 10) / 10 : SNOWBOARD_AVALANCHE_START_DIST,
        avalancheDanger: sb ? Math.round(sb.avalancheDanger * 100) / 100 : 0,
        wipedOutByAvalanche: sb ? sb.wipedOutByAvalanche : false,
        comboCount: sb ? sb.comboCount : 0,
        comboMultiplier: sb ? sb.comboMultiplier : 1,
        comboTimer: sb ? Math.round(sb.comboTimer * 100) / 100 : 0,
        comboMaxTimer: sb ? sb.comboMaxTimer : SNOWBOARD_COMBO_DURATION,
        trickBonusScore: sb ? sb.trickBonusScore : 0,
        tricksLanded: sb ? sb.tricksLanded : 0,
        maxCombo: sb ? sb.maxCombo : 0,
      },
      fishing: {
        active: this.mode === 'fishing',
        phase: this.fishingSession.phase,
        totalCaught: this.save.fishing?.totalCaught ?? 0,
        rareCaught: this.save.fishing?.rareCaught ?? 0,
        legendaryCaught: this.save.fishing?.legendaryCaught ?? 0,
        speciesCount: this.save.fishing?.caughtSpecies.length ?? 0,
        sessionCatches: this.fishingSession.sessionCatches,
        sessionGems: this.fishingSession.sessionGems,
        activeFishName: this.fishingSession.activeFish?.name ?? null,
        activeFishRarity: this.fishingSession.activeFish?.rarity ?? null,
        hitsLanded: this.fishingSession.hitsLanded,
        hitsRequired: this.fishingSession.hitsRequired,
        markerPos: Math.round(this.fishingSession.markerPos * 1000) / 1000,
        sweetSpotCenter: Math.round(this.fishingSession.sweetSpotCenter * 1000) / 1000,
        sweetSpotWidth: Math.round(this.fishingSession.sweetSpotWidth * 1000) / 1000,
      },
      photoMode: {
        active: this.photoModeActive,
        filter: this.scene3d.getPhotoFilter(),
        uiHidden: this.ui.isPhotoUiHidden(),
        photosTaken: this.photosTaken,
      },
      player: {
        x: sb ? Math.round(sb.playerX * 100) / 100 : Math.round(this.body.wx * 100) / 100,
        y: sb ? Math.round(sb.playerY * 100) / 100 : Math.round(this.body.wy * 100) / 100,
        z: sb ? Math.round(sb.playerY * 100) / 100 : Math.round(this.body.z * 100) / 100,
        vx: sb ? Math.round(sb.vx * 100) / 100 : Math.round(this.body.vx * 100) / 100,
        vy: sb ? Math.round(sb.vy * 100) / 100 : Math.round(this.body.vy * 100) / 100,
      },
    };
  }

  public setGraphicsQuality(quality: GraphicsQuality, showToast = false): void {
    this.scene3d.applyGraphicsQuality(quality);
    this.ui.setGraphicsQuality(quality);
    this.save.graphicsQuality = quality;
    persistSave(this.save);
    this.syncSnapshot();
    if (showToast) {
      const desc =
        quality === 'ultra'
          ? '✨ Graphics: Ultra 8K (Supersampled • 4K Shadows • 4x MSAA)'
          : quality === 'high'
            ? '✨ Graphics: High 4K (HD • 2K Shadows • 4x MSAA)'
            : '✨ Graphics: Balanced (Smooth Performance)';
      this.ui.showToast(desc);
    }
  }

  private cycleGraphicsQuality(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    const cur = this.scene3d.getGraphicsQuality();
    const next: GraphicsQuality =
      cur === 'ultra' ? 'high' : cur === 'high' ? 'balanced' : 'ultra';
    this.setGraphicsQuality(next, true);
  }

  public setCameraMode(mode: CameraMode, showToast = false): void {
    this.scene3d.setCameraMode(mode);
    this.ui.setCameraMode(mode);
    this.save.cameraMode = mode;
    persistSave(this.save);
    this.syncSnapshot();
    if (showToast) {
      this.ui.showToast(
        mode === 'cinematic'
          ? '🎥 Camera: Cinematic 3D Follow'
          : '🎥 Camera: Classic Top-Down'
      );
    }
  }

  private toggleCameraMode(): void {
    this.audio.unlockAndStartBgm();
    this.audio.playClick();
    const next: CameraMode =
      this.scene3d.getCameraMode() === 'topdown' ? 'cinematic' : 'topdown';
    this.setCameraMode(next, true);
  }

  private syncSnapshot(): void {
    if (window.game) {
      window.game.state = this.getSnapshot();
    }
  }

  private registerWindowHandle(): void {
    const handle: GameHandle = {
      state: this.getSnapshot(),
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        const stepDt = 1 / 60;
        for (let i = 0; i < steps; i++) {
          this.stepSimulation(stepDt);
        }
        this.syncSnapshot();
      },
      startGame: () => this.startGame(),
      startFrozenCanyon: (index = 0) => this.startFrozenCanyon(index),
      startFrozenCanyonBoss: () => this.startFrozenCanyon(FROZEN_CANYON_LEVELS.length - 1),
      startTimeTrial: (levelIndex = 0) => this.startTimeTrial(levelIndex),
      startTimeAttack: () => this.startTimeAttack(),
      startEndlessBlizzard: () => this.startEndlessBlizzard(),
      startSecretCaveLevel: () => this.startSecretCaveLevel(),
      startDailyPuzzle: () => this.startDailyPuzzle(),
      startSnowboardBonus: (weather?: SnowboardWeather) => this.startSnowboardBonus(null, weather),
      openIceFishing: () => this.openIceFishing(),
      fishingAction: () => this.handleFishingAction(),
      togglePhotoMode: (force?: boolean) => this.togglePhotoMode(force),
      setPhotoFilter: (filter: PhotoFilterId) => this.setPhotoFilter(filter),
      capturePhoto: () => this.capturePhoto(),
      setSnowboardWeather: (weather: SnowboardWeather) => this.setSnowboardWeather(weather),
      setDayNightPhase: (phase: DayNightPhase) => this.setDayNightPhase(phase),
      toggleHusky: (forceMount?: boolean) => this.toggleHusky(forceMount),
      setGraphicsQuality: (quality: GraphicsQuality) => this.setGraphicsQuality(quality, false),
      setCameraMode: (mode: CameraMode) => this.setCameraMode(mode, false),
      loadLevel: (index: number) => this.loadLevel(index),
      restartLevel: () => this.restartLevel(),
      openEditor: () => this.openEditor(),
      testCustomLevel: () => this.testCustomLevel(),
      openWardrobe: () => this.openWardrobe(),
      triggerTrick: () => this.triggerMazeTrick(),
      triggerEmote: (kind: EmoteKind) => this.triggerEmote(kind),
      damageBoss: () => {
        const boss = this.compiled.boss;
        if (!boss || boss.defeated) return false;
        const nextNode = boss.nodes.find((n) => !n.activated);
        if (!nextNode) return false;
        this.hitStopTimer = 0;
        const cosA = Math.cos(this.mazeAngle);
        const sinA = Math.sin(this.mazeAngle);
        this.body.wx = nextNode.x * cosA - nextNode.y * sinA;
        this.body.wy = nextNode.x * sinA + nextNode.y * cosA;
        this.body.vx = 0;
        this.body.vy = 0;
        this.stepSimulation(1 / 60);
        this.syncSnapshot();
        return true;
      },
      warpToPortal: () => {
        this.body.wx = 0;
        this.body.wy = 0;
        this.body.vx = 0;
        this.body.vy = 0;
        this.stepSimulation(1 / 60);
        this.syncSnapshot();
      },
      openSecretCave: () => {
        const cave = this.compiled.secretCaves?.[0];
        if (!cave) return false;
        const cosA = Math.cos(this.mazeAngle);
        const sinA = Math.sin(this.mazeAngle);
        const innerR = cave.innerRadius - 24;
        const lx = Math.cos(cave.angleRad) * innerR;
        const ly = Math.sin(cave.angleRad) * innerR;
        this.body.wx = lx * cosA - ly * sinA;
        this.body.wy = lx * sinA + ly * cosA;
        const outVx = Math.cos(cave.angleRad) * 210;
        const outVy = Math.sin(cave.angleRad) * 210;
        this.body.vx = outVx * cosA - outVy * sinA;
        this.body.vy = outVx * sinA + outVy * cosA;
        this.stepSimulation(0.15);
        this.syncSnapshot();
        return cave.opened;
      },
      exportCustomLevelCode: () => encodeCustomMazeCode(this.customMaze),
      importCustomLevelCode: (code: string) => this.importCustomLevelCode(code),
      openLevelSelect: (tab?: LevelSelectTab) => this.openLevelSelect(tab),
      pause: () => {
        this.systemPaused = true;
        this.syncPauseState();
      },
      resume: () => {
        this.systemPaused = false;
        this.syncPauseState();
        this.timer.reset();
      },
    };
    window.game = handle;
  }

  public destroy(): void {
    this.unsubscribeAutoSave();
    this.unsubscribeYtAudio();
    this.unsubscribeYtLifecycle();
    this.audio.destroy();
    this.scene3d.destroy();
  }
}

async function boot(): Promise<void> {
  try {
    if (document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => setTimeout(resolve, 250)),
      ]);
    }
  } catch {
    // Ignore font readiness errors
  }
  const container = document.getElementById('game-container');
  const uiRoot = document.getElementById('ui-root');
  if (!container || !uiRoot) return;
  new FrostyLabyrinthGame(container, uiRoot);
}

boot();
