import { FrostFrameController } from './frostFrame';
import { formatTimeMs } from './dailyPuzzle';
import { FROZEN_CANYON_LEVELS, getLevelDifficultyInfo, LEVELS } from './levels';
import { isCoarsePointer } from './platform';
import { isInPlayablesEnv } from './ytPlayables';
import {
  evaluateTimeTrialMedal,
  formatCompactTimeMs,
  formatSplitDeltaMs,
  formatTimeTrialMs,
  getLevelMedalTargets,
  getMedalIcon,
  getMedalLabel,
  MedalTargets,
} from './timeTrial';
import { CameraMode, DayNightPhase, EditorTool, EmoteKind, GameStateSnapshot, GraphicsQuality, LevelSelectTab, PhotoFilterId, TimeTrialMedal } from './types';
import { FishingCatchResult, getRarityLabel } from './iceFishing';
import {
  HAT_CATALOG,
  SCARF_CATALOG,
  TRAIL_CATALOG,
  WardrobeCategory,
  WardrobeItem,
  WardrobeSave,
} from './wardrobe';

export interface TitleDailyInfo {
  dateKey: string;
  seedCode: string;
  completedToday: boolean;
  bestTimeMs: number | null;
  streak: number;
}

export interface WardrobeProgressInfo {
  timeAttackBestStages: number;
  timeTrialMedalCount: number;
  fishingTotalCaught: number;
  fishingRareCaught: number;
  fishingLegendaryCaught: number;
}

export interface UICallbacks {
  onStartGame: () => void;
  onStartTimeTrial: () => void;
  onStartTimeAttack: () => void;
  onStartEndlessBlizzard: () => void;
  onStartSecretCaveLevel: () => void;
  onStartDailyPuzzle: () => void;
  onStartSnowboardBonus: () => void;
  onOpenIceFishing: () => void;
  onFishingAction: () => void;
  onExitIceFishing: () => void;
  onTogglePhotoMode: () => void;
  onSelectPhotoFilter: (filter: PhotoFilterId) => void;
  onSelectPhotoSky: (phase: DayNightPhase) => void;
  onCapturePhoto: () => void;
  onResetPhotoCamera: () => void;
  onZoomPhotoCamera: (delta: number) => void;
  onToggleHusky: () => void;
  onOpenLevelSelect: () => void;
  onSelectLevel: (index: number, mode: 'campaign' | 'time_trial') => void;
  onSelectFrozenCanyon: (index: number) => void;
  onOpenWardrobe: () => void;
  onWardrobeAction: (category: WardrobeCategory, itemId: string) => void;
  onWatchWardrobeRewardAd: () => void;
  onWatchBonusRewardAd: () => void;
  onOpenEditor: () => void;
  onRestartLevel: () => void;
  onToggleMute: () => void;
  onCycleGraphicsQuality: () => void;
  onToggleCameraMode: () => void;
  onNextLevel: () => void;
  onBackToTitle: () => void;
  onEditorSelectTool: (tool: EditorTool) => void;
  onEditorTest: () => void;
  onEditorStarter: () => void;
  onEditorClear: () => void;
  onEditorShareCode: () => string;
  onEditorImportCode: (code: string) => boolean;
  onEditorBack: () => void;
  onTouchRotate: (dir: -1 | 0 | 1) => void;
  onTouchJump: () => void;
  onTriggerEmote: (kind: EmoteKind) => void;
}

export class UIController {
  private readonly root: HTMLElement;
  private readonly cb: UICallbacks;
  private readonly frostFrame: FrostFrameController;

  // Screens & Modals
  private readonly titleOverlay: HTMLElement;
  private readonly hudLayer: HTMLElement;
  private readonly fishingHud: HTMLElement;
  private readonly photoModeOverlay: HTMLElement;
  private readonly photoShutterFlash: HTMLElement;
  private readonly polaroidFramePreview: HTMLElement;
  private readonly photoUnhideBtn: HTMLButtonElement;
  private readonly levelSelectModal: HTMLElement;
  private readonly wardrobeModal: HTMLElement;
  private readonly shareModal: HTMLElement;
  private readonly editorHud: HTMLElement;
  private readonly endModal: HTMLElement;
  private readonly touchControls: HTMLElement;
  private readonly bonusIntroBanner: HTMLElement;
  private readonly bonusIntroKickerEl: HTMLElement;
  private readonly bonusIntroTitleEl: HTMLElement;
  private readonly bonusIntroSubEl: HTMLElement;
  private readonly avalancheVignetteEl: HTMLElement;
  private readonly impactVignetteEl: HTMLElement;
  private readonly abyssVignetteEl: HTMLElement;
  private readonly taLowVignetteEl: HTMLElement;
  private readonly trickPopupEl: HTMLElement;
  private readonly taBonusFloatEl: HTMLElement;

  // Cozy Ice Fishing HUD refs
  private readonly fishingStatsEl: HTMLElement;
  private readonly fishingSkyEl: HTMLElement;
  private readonly fishingExitBtn: HTMLButtonElement;
  private readonly fishingRhythmPanel: HTMLElement;
  private readonly fishingRhythmFishEl: HTMLElement;
  private readonly fishingRhythmHitsEl: HTMLElement;
  private readonly fishingSweetSpotEl: HTMLElement;
  private readonly fishingMarkerEl: HTMLElement;
  private readonly fishingCatchCard: HTMLElement;
  private readonly fishingActionBtn: HTMLButtonElement;
  private readonly fishingStatusEl: HTMLElement;

  // Photo Mode HUD refs
  private readonly photoFilterBtns = new Map<PhotoFilterId, HTMLButtonElement>();
  private readonly photoSkyBtns = new Map<DayNightPhase, HTMLButtonElement>();
  private photoUiHidden = false;

  // HUD dynamic refs
  private readonly levelBadgeEl: HTMLElement;
  private readonly levelNameEl: HTMLElement;
  private readonly skyPillEl: HTMLElement;
  private readonly blizzardPillEl: HTMLElement;
  private readonly blizzardRingsEl: HTMLElement;
  private readonly blizzardDistEl: HTMLElement;
  private readonly blizzardBestEl: HTMLElement;
  private readonly huskyBtnHud: HTMLButtonElement;
  private readonly photoBtnHud: HTMLButtonElement;
  private readonly mazeStatsPillEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly gemsEl: HTMLElement;
  private readonly dailyTimerWrapEl: HTMLElement;
  private readonly dailyTimerEl: HTMLElement;
  private readonly mazeComboPillEl: HTMLElement;
  private readonly mazeComboMultEl: HTMLElement;
  private readonly mazeComboTimerWrapEl: HTMLElement;
  private readonly mazeComboTimerFillEl: HTMLElement;
  private readonly mazeTrickBonusEl: HTMLElement;
  private readonly ttPillEl: HTMLElement;
  private readonly ttClockEl: HTMLElement;
  private readonly ttDeltaEl: HTMLElement;
  private readonly ttTargetEl: HTMLElement;
  private readonly taPillEl: HTMLElement;
  private readonly taCrystalWrapEl: HTMLElement;
  private readonly taClockEl: HTMLElement;
  private readonly taBarFillEl: HTMLElement;
  private readonly taBestEl: HTMLElement;
  private readonly sbProgressPillEl: HTMLElement;
  private readonly sbProgressFillEl: HTMLElement;
  private readonly sbDistEl: HTMLElement;
  private readonly sbStatsPillEl: HTMLElement;
  private readonly sbHeartsEl: HTMLElement;
  private readonly sbGemsEl: HTMLElement;
  private readonly sbAvalanchePillEl: HTMLElement;
  private readonly sbAvalancheFillEl: HTMLElement;
  private readonly sbAvalancheDistEl: HTMLElement;
  private readonly sbComboPillEl: HTMLElement;
  private readonly sbComboMultEl: HTMLElement;
  private readonly sbComboTimerWrapEl: HTMLElement;
  private readonly sbComboTimerFillEl: HTMLElement;
  private readonly sbTrickBonusEl: HTMLElement;
  private readonly powerUpBarEl: HTMLElement;
  private readonly muteBtnHud: HTMLButtonElement;
  private readonly muteBtnTitle: HTMLButtonElement;
  private readonly qualityBtnHud: HTMLButtonElement;
  private readonly qualityBtnTitle: HTMLButtonElement;
  private readonly cameraBtnHud: HTMLButtonElement;
  private readonly backToEditorBtn: HTMLButtonElement;
  private readonly hudWardrobeBtn: HTMLButtonElement;
  private readonly hudLevelsBtn: HTMLButtonElement;
  private readonly hudRestartBtn: HTMLButtonElement;
  private readonly hudMenuBtn: HTMLButtonElement;
  private readonly touchLeftBtn: HTMLButtonElement;
  private readonly touchJumpBtn: HTMLButtonElement;
  private readonly touchRightBtn: HTMLButtonElement;
  private readonly hudEmoteBarEl: HTMLElement;
  private readonly hintBarEl: HTMLElement;
  private readonly bossBarEl: HTMLElement;
  private readonly bossNameEl: HTMLElement;
  private readonly bossPhaseEl: HTMLElement;
  private readonly bossHpTrackEl: HTMLElement;
  private readonly bossTipEl: HTMLElement;
  private readonly bestScoreTitleEl: HTMLElement;
  private readonly dailyMetaStripEl: HTMLElement;
  private readonly dailyBtnMetaEl: HTMLElement;
  private readonly levelGridEl: HTMLElement;
  private readonly levelProgressEl: HTMLElement;
  private readonly levelSelectTitleEl: HTMLElement;
  private readonly tabCampaignBtn: HTMLButtonElement;
  private readonly tabFrozenCanyonBtn: HTMLButtonElement;
  private readonly tabTimeTrialBtn: HTMLButtonElement;
  private readonly tabSecretCaveBtn: HTMLButtonElement;

  // Wardrobe refs
  private readonly wardrobeGemsEl: HTMLElement;
  private readonly wardrobeRewardAdBtn: HTMLButtonElement;
  private readonly wardrobeLoadoutEl: HTMLElement;
  private readonly wardrobeGridEl: HTMLElement;
  private readonly wardrobeTabHats: HTMLButtonElement;
  private readonly wardrobeTabScarves: HTMLButtonElement;
  private readonly wardrobeTabTrails: HTMLButtonElement;
  private wardrobeTab: WardrobeCategory = 'hat';
  private lastWardrobeGems = 0;
  private lastWardrobeSave: WardrobeSave | null = null;
  private lastWardrobeProgress: WardrobeProgressInfo = {
    timeAttackBestStages: 0,
    timeTrialMedalCount: 0,
    fishingTotalCaught: 0,
    fishingRareCaught: 0,
    fishingLegendaryCaught: 0,
  };

  // Share modal refs
  private readonly shareOutputEl: HTMLTextAreaElement;
  private readonly shareInputEl: HTMLTextAreaElement;

  // End modal refs
  private readonly endTitleEl: HTMLElement;
  private readonly endBadgeEl: HTMLElement;
  private readonly endSubEl: HTMLElement;
  private readonly endStatsEl: HTMLElement;
  private readonly endPrimaryBtn: HTMLButtonElement;
  private readonly endSecondaryBtn: HTMLButtonElement;
  private readonly endFishingBtn: HTMLButtonElement;
  private readonly endRewardAdBtn: HTMLButtonElement;
  private readonly editorToolBtns = new Map<EditorTool, HTMLButtonElement>();

  private toastEl: HTMLElement;
  private toastTimer: number | null = null;
  private trickPopupTimer: number | null = null;
  private taBonusTimer: number | null = null;
  private impactPulseTimer: number | null = null;
  private endSecondaryAction: 'restart' | 'menu' = 'restart';

  // Level selector tab state
  private levelSelectTab: LevelSelectTab = 'campaign';
  private lastHighestUnlocked = 1;
  private lastCurrentLevel = 1;
  private lastTimeTrialBestMs: Record<string, number> = {};
  private lastFrozenCanyonCleared: number[] = [];

  constructor(root: HTMLElement, callbacks: UICallbacks) {
    this.root = root;
    this.cb = callbacks;

    this.root.innerHTML = `
      <!-- SCREEN-EDGE FEEDBACK VIGNETTES -->
      <div class="impact-vignette" id="impact-vignette"></div>
      <div class="abyss-vignette hidden" id="abyss-vignette"></div>
      <div class="avalanche-vignette hidden" id="avalanche-vignette"></div>
      <div class="ta-low-vignette hidden" id="ta-low-vignette"></div>

      <!-- TITLE OVERLAY -->
      <div class="ui-screen ui-title" id="ui-title">
        <div class="title-top-bar">
          <button class="frost-mini-btn frost-quality-btn" id="btn-quality-title" data-quality="ultra" title="Graphics Quality (Ultra / High / Balanced)">✨ Ultra</button>
          <button class="frost-icon-btn" id="btn-mute-title" aria-label="Toggle Sound">🔊</button>
        </div>
        <div class="title-hero">
          <div class="title-eyebrow">3D ARCTIC LABYRINTH • ${LEVELS.length} LEVELS + SECRET CAVE</div>
          <h1 class="title-logo">Frosty Labyrinth<br><span>Slide</span></h1>
          <p class="title-tagline">Rotate crystalline ice rings, race the fading crystal timer in Time Attack, and explore aurora-lit secret ice caves.</p>
          <div class="title-best" id="title-best-score">Best Score: 0 • 💎 0 Gems</div>
          <div class="daily-meta-strip" id="title-daily-strip">Today's Labyrinth Ready</div>
          <div class="title-actions">
            <button class="frost-btn frost-btn-primary" id="btn-play">PLAY CAMPAIGN</button>
            <button class="frost-btn frost-btn-blizzard" id="btn-endless-blizzard">❄️ ENDLESS BLIZZARD <span class="btn-sub-meta" style="color:#032044;opacity:0.9;">SURVIVAL</span></button>
            <div class="title-mode-grid-4">
              <button class="frost-btn frost-btn-timeattack" id="btn-timeattack">
                <span>⚡ TIME ATTACK</span>
                <span class="btn-sub-meta">Crystal Timer</span>
              </button>
              <button class="frost-btn frost-btn-timetrial" id="btn-timetrial">
                <span>⏱ TIME TRIAL</span>
                <span class="btn-sub-meta">55 Levels</span>
              </button>
              <button class="frost-btn frost-btn-daily" id="btn-daily">
                <span>📅 DAILY</span>
                <span class="btn-sub-meta" id="btn-daily-meta">New Today</span>
              </button>
              <button class="frost-btn frost-btn-bonus" id="btn-bonus">
                <span>🏂 DESCENT</span>
                <span class="btn-sub-meta">Avalanche</span>
              </button>
            </div>
            <div class="title-sub-actions-4">
              <button class="frost-btn frost-btn-secondary" id="btn-levels">LEVELS (${LEVELS.length})</button>
              <button class="frost-btn frost-btn-fishing" id="btn-fishing">🎣 FISHING</button>
              <button class="frost-btn frost-btn-wardrobe" id="btn-wardrobe">🎩 WARDROBE</button>
              <button class="frost-btn frost-btn-secondary" id="btn-editor">EDITOR</button>
            </div>
          </div>
        </div>
      </div>

      <!-- GAMEPLAY HUD -->
      <div class="ui-hud hidden" id="ui-hud">
        <div class="hud-top">
          <div class="hud-left-cluster">
            <div class="frost-pill hud-level-pill">
              <span class="hud-level-badge" id="hud-level-badge">LVL 1</span>
              <span class="hud-level-name" id="hud-level-name">Frosty Awakening</span>
            </div>
            <div class="frost-pill hud-sky-pill" id="hud-sky-pill">🌌 Aurora Night</div>
            <div class="frost-pill hud-blizzard-pill hidden" id="hud-blizzard-pill">
              <span>🌀 <strong id="hud-blizzard-rings">0</strong> Rings</span>
              <span class="stat-sep">•</span>
              <span>❄️ <strong id="hud-blizzard-dist">0m</strong></span>
              <span class="stat-sep">•</span>
              <span id="hud-blizzard-best">BEST 0</span>
            </div>
            <div class="frost-pill hud-stats-pill" id="hud-maze-stats">
              <span class="stat-item">★ <strong id="hud-score">0</strong></span>
              <span class="stat-sep">•</span>
              <span class="stat-item">💎 <strong id="hud-gems">0/3</strong></span>
              <span class="hidden" id="hud-daily-timer-wrap"><span class="stat-sep">•</span> ⏱ <strong id="hud-daily-timer">0.0s</strong></span>
            </div>
            <div class="frost-pill sb-combo-pill hidden" id="hud-maze-combo">
              <span class="sb-combo-mult" id="hud-maze-combo-mult">1x</span>
              <div class="sb-combo-timer-track hidden" id="hud-maze-combo-timer-wrap"><div class="sb-combo-timer-fill" id="hud-maze-combo-timer-fill"></div></div>
              <span class="stat-item">✨ <strong id="hud-maze-trick-bonus">+0</strong></span>
            </div>
            <div class="frost-pill hud-tt-pill hidden" id="hud-tt-pill">
              <span class="tt-clock" id="hud-tt-clock">00:00.000</span>
              <span class="tt-delta" id="hud-tt-delta">🥇 PACE</span>
              <span class="tt-target" id="hud-tt-target">BEST --:--</span>
            </div>
            <div class="frost-pill hud-ta-pill hidden" id="hud-ta-pill">
              <span class="ta-crystal-wrap" id="hud-ta-crystal">
                <svg class="ta-crystal-svg" viewBox="0 0 24 28" fill="none" aria-hidden="true">
                  <polygon points="12,1 22,10 17,27 7,27 2,10" fill="url(#taCrystalGrad)" stroke="#d8ffff" stroke-width="1.4"/>
                  <polygon points="12,1 17,10 12,27 7,10" fill="rgba(255,255,255,0.28)"/>
                  <defs>
                    <linearGradient id="taCrystalGrad" x1="12" y1="1" x2="12" y2="27" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stop-color="#b8fff8"/>
                      <stop offset="50%" stop-color="#22e8d4"/>
                      <stop offset="100%" stop-color="#0b7cb8"/>
                    </linearGradient>
                  </defs>
                </svg>
              </span>
              <span class="ta-clock" id="hud-ta-clock">25.0s</span>
              <div class="ta-bar-track"><div class="ta-bar-fill" id="hud-ta-bar-fill"></div></div>
              <span class="ta-best" id="hud-ta-best">BEST 0 STG</span>
            </div>
            <div class="frost-pill sb-progress-wrap hidden" id="hud-sb-progress">
              <span>🏂</span>
              <div class="sb-progress-track"><div class="sb-progress-fill" id="hud-sb-fill"></div></div>
              <strong id="hud-sb-dist">1150m</strong>
            </div>
            <div class="frost-pill sb-avalanche-pill hidden" id="hud-sb-avalanche">
              <span>🏔️</span>
              <div class="sb-av-track"><div class="sb-av-fill" id="hud-sb-av-fill"></div></div>
              <strong id="hud-sb-av-dist">26m</strong>
            </div>
            <div class="frost-pill hud-stats-pill hidden" id="hud-sb-stats">
              <span class="sb-hearts" id="hud-sb-hearts">❤️❤️❤️</span>
              <span class="stat-sep">•</span>
              <span class="stat-item">💎 <strong id="hud-sb-gems">0</strong></span>
            </div>
            <div class="frost-pill sb-combo-pill hidden" id="hud-sb-combo">
              <span class="sb-combo-mult" id="hud-sb-combo-mult">1x</span>
              <div class="sb-combo-timer-track hidden" id="hud-sb-combo-timer-wrap"><div class="sb-combo-timer-fill" id="hud-sb-combo-timer-fill"></div></div>
              <span class="stat-item">✨ <strong id="hud-sb-trick-bonus">+0</strong></span>
            </div>
            <div class="hud-powerups" id="hud-powerups"></div>
          </div>
          <div class="hud-right-cluster">
            <button class="frost-mini-btn frost-husky-btn" id="btn-hud-husky" title="Summon or Dismount Husky Companion (H)">🐺 Husky</button>
            <button class="frost-mini-btn" id="btn-hud-photo" title="Photo Mode (P)">📷</button>
            <button class="frost-mini-btn hidden" id="btn-back-editor">Editor</button>
            <button class="frost-mini-btn" id="btn-hud-wardrobe" title="Penguin Wardrobe">🎩</button>
            <button class="frost-mini-btn" id="btn-hud-menu" title="Main Menu">Menu</button>
            <button class="frost-mini-btn" id="btn-hud-levels">Levels</button>
            <button class="frost-mini-btn" id="btn-hud-restart" title="Restart (R)">↻</button>
            <button class="frost-mini-btn frost-camera-btn" id="btn-hud-camera" data-camera="topdown" title="Camera Angle: Classic Top-Down / Cinematic Follow (C)">🎥 Classic</button>
            <button class="frost-mini-btn frost-quality-btn" id="btn-hud-quality" data-quality="ultra" title="Graphics Quality (Ultra / High / Balanced)">✨ Ultra</button>
            <button class="frost-mini-btn" id="btn-hud-mute" title="Toggle Sound">🔊</button>
          </div>
        </div>
        <div class="hud-boss-bar hidden" id="hud-boss-bar">
          <div class="boss-bar-head">
            <span class="boss-bar-name" id="hud-boss-name">❄️ FROST ELEMENTAL</span>
            <span class="boss-bar-phase" id="hud-boss-phase">PHASE 1</span>
          </div>
          <div class="boss-hp-track" id="hud-boss-hp-track">
            <div class="boss-hp-seg"></div>
            <div class="boss-hp-seg"></div>
            <div class="boss-hp-seg"></div>
          </div>
          <div class="boss-bar-tip" id="hud-boss-tip">Hit 3 Glowing Crystal Pillars to shatter the Frost Elemental!</div>
        </div>
        <div class="hud-bottom-stack">
          <div class="hud-emote-bar" id="hud-emote-bar" aria-label="Penguin Emotes">
            <button class="emote-btn" data-emote="slide" title="Belly Slide Dance (1)">🐧 Slide <span class="emote-key">1</span></button>
            <button class="emote-btn" data-emote="flip" title="Victory Flip Dance (2)">🤸 Flip <span class="emote-key">2</span></button>
            <button class="emote-btn" data-emote="squawk" title="Cheerful Squawk (3)">📣 Squawk <span class="emote-key">3</span></button>
          </div>
          <div class="hud-bottom-hint" id="hud-hint"></div>
        </div>
      </div>

      <!-- COZY ICE FISHING HUB OVERLAY -->
      <div class="ui-fishing hidden" id="ui-fishing">
        <div class="fishing-top">
          <div class="fishing-top-left">
            <div class="frost-pill">
              <span class="hud-level-badge hud-bonus-badge">🎣 ICE FISHING</span>
              <span class="hud-level-name">Cozy Aurora Pier</span>
            </div>
            <div class="frost-pill hud-stats-pill" id="fishing-stats-pill">🐟 0 Caught • 💎 0 Gems</div>
            <div class="frost-pill hud-sky-pill" id="fishing-sky-pill">🌌 Aurora Night</div>
          </div>
          <div class="fishing-top-right">
            <button class="frost-mini-btn" id="btn-fishing-photo" title="Photo Mode (P)">📷 Photo</button>
            <button class="frost-mini-btn" id="btn-fishing-wardrobe" title="Penguin Wardrobe">🎩 Wardrobe</button>
            <button class="frost-mini-btn" id="btn-fishing-exit">← Back</button>
          </div>
        </div>
        <div class="fishing-bottom">
          <div class="frost-panel fishing-catch-card hidden" id="fishing-catch-card"></div>
          <div class="frost-panel fishing-rhythm-panel hidden" id="fishing-rhythm-panel">
            <div class="fishing-rhythm-head">
              <span id="fishing-rhythm-fish">🐟 Fish on the line!</span>
              <span id="fishing-rhythm-hits">0 / 1</span>
            </div>
            <div class="fishing-bar-track">
              <div class="fishing-sweet-spot" id="fishing-sweet-spot"></div>
              <div class="fishing-marker" id="fishing-marker"></div>
            </div>
          </div>
          <div class="fishing-action-row">
            <button class="frost-btn frost-btn-primary fishing-main-btn" id="btn-fishing-action">🎣 CAST LINE</button>
          </div>
          <div class="hud-bottom-hint" id="fishing-status-hint">Press Space or Tap to cast your line under the Aurora Borealis • Rare & Legendary fish unlock Wardrobe hats & trails!</div>
        </div>
      </div>

      <!-- DEDICATED PHOTO MODE OVERLAY -->
      <div class="polaroid-frame-preview hidden" id="polaroid-frame-preview"></div>
      <div class="photo-shutter-flash" id="photo-shutter-flash"></div>
      <button class="frost-mini-btn photo-unhide-fab hidden" id="btn-photo-unhide">👁 Show Controls</button>
      <div class="ui-photo-mode hidden" id="ui-photo-mode">
        <div class="photo-top">
          <div class="frost-pill">
            <span class="hud-level-badge">📷 PHOTO MODE</span>
            <span class="hud-level-name">Drag to Orbit • Right-Drag to Pan • Scroll to Zoom</span>
          </div>
          <div class="photo-top-right">
            <button class="frost-mini-btn" id="btn-photo-hide-ui">👁 Hide UI</button>
            <button class="frost-mini-btn" id="btn-photo-reset">↺ Reset</button>
            <button class="frost-mini-btn" id="btn-photo-exit">✕ Exit (P)</button>
          </div>
        </div>
        <div class="frost-panel photo-controls-dock">
          <div class="photo-row">
            <div class="photo-chip-group">
              <span class="photo-chip-label">Filter</span>
              <button class="photo-chip-btn active" data-photo-filter="normal">Normal</button>
              <button class="photo-chip-btn" data-photo-filter="aurora_glow">🌌 Aurora Glow</button>
              <button class="photo-chip-btn" data-photo-filter="crisp_frost">❄️ Crisp Frost</button>
              <button class="photo-chip-btn" data-photo-filter="vintage_polaroid">🎞️ Vintage Polaroid</button>
              <button class="photo-chip-btn" data-photo-filter="twilight_noir">🌙 Twilight Noir</button>
            </div>
          </div>
          <div class="photo-row">
            <div class="photo-chip-group">
              <span class="photo-chip-label">Sky</span>
              <button class="photo-chip-btn" data-photo-sky="dawn">🌅 Dawn</button>
              <button class="photo-chip-btn" data-photo-sky="day">☀️ Day</button>
              <button class="photo-chip-btn" data-photo-sky="twilight">🌇 Twilight</button>
              <button class="photo-chip-btn active" data-photo-sky="night">🌌 Aurora Night</button>
            </div>
            <div class="photo-chip-group">
              <button class="frost-mini-btn" id="btn-photo-zoom-in" title="Zoom In">➕</button>
              <button class="frost-mini-btn" id="btn-photo-zoom-out" title="Zoom Out">➖</button>
              <button class="frost-btn frost-btn-primary frost-btn-sm" id="btn-photo-capture">📸 CAPTURE PNG</button>
            </div>
          </div>
        </div>
      </div>

      <!-- FLOATING TRICK & COMBO POP-UP -->
      <div class="sb-trick-popup hidden" id="sb-trick-popup"></div>

      <!-- FLOATING TIME ATTACK +Xs BONUS INDICATOR -->
      <div class="ta-bonus-float hidden" id="ta-bonus-float">+5s</div>

      <!-- BONUS STAGE INTRO BANNER -->
      <div class="bonus-intro-banner hidden" id="bonus-intro-banner">
        <div class="bonus-intro-kicker" id="bonus-intro-kicker">AVALANCHE CHASE • ALPINE DAY</div>
        <div class="bonus-intro-title" id="bonus-intro-title">SNOWBOARD DESCENT!</div>
        <div class="bonus-intro-sub" id="bonus-intro-sub">Outrun the rolling snow wall • Jump obstacles for combo multipliers!</div>
      </div>

      <!-- TOUCH CONTROLS (visible on touch devices during play) -->
      <div class="touch-controls hidden" id="touch-controls">
        <button class="touch-rot-btn" id="btn-touch-left" aria-label="Left">⟲</button>
        <button class="touch-jump-btn" id="btn-touch-jump" aria-label="Trick">✨ TRICK</button>
        <button class="touch-rot-btn" id="btn-touch-right" aria-label="Right">⟳</button>
      </div>

      <!-- 55-LEVEL + SECRET CAVE SELECTOR MODAL -->
      <div class="ui-modal hidden" id="ui-level-select">
        <div class="frost-panel level-panel">
          <div class="panel-header">
            <div>
              <h2 id="level-select-title">Arctic Campaign</h2>
              <p class="panel-sub" id="level-progress-text">Unlocked 1 / ${LEVELS.length} Levels • Bonus Descent every 5 levels</p>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <button class="frost-mini-btn" id="btn-levels-fishing" title="Visit Cozy Ice Fishing Hub">🎣 Ice Fishing</button>
              <button class="frost-mini-btn" id="btn-close-levels">✕</button>
            </div>
          </div>
          <div class="level-mode-tabs">
            <button class="mode-tab-btn active" id="tab-campaign">🏔️ Campaign</button>
            <button class="mode-tab-btn tab-canyon" id="tab-frozencanyon">⛰️ Frozen Canyon</button>
            <button class="mode-tab-btn tab-tt" id="tab-timetrial">⏱ Time Trial</button>
            <button class="mode-tab-btn tab-cave" id="tab-secretcave">🔮 Secret Cave</button>
          </div>
          <div class="level-grid" id="level-grid"></div>
        </div>
      </div>

      <!-- PENGUIN WARDROBE MODAL -->
      <div class="ui-modal hidden" id="ui-wardrobe-modal">
        <div class="frost-panel wardrobe-panel">
          <div class="panel-header">
            <div>
              <h2>🎩 Penguin Wardrobe</h2>
              <p class="panel-sub">Equip hats, scarves & trails earned from Ice Fishing, Secret Caves, Time Attack & Gems</p>
            </div>
            <div class="wardrobe-header-right">
              <button class="frost-mini-btn wardrobe-ad-btn hidden" id="btn-wardrobe-reward-ad">🎬 +50 💎</button>
              <div class="gem-wallet-pill">💎 <span id="wardrobe-gems">0</span></div>
              <button class="frost-mini-btn" id="btn-close-wardrobe">✕</button>
            </div>
          </div>
          <div class="wardrobe-loadout-strip" id="wardrobe-loadout-strip"></div>
          <div class="level-mode-tabs">
            <button class="mode-tab-btn active" id="tab-wardrobe-hat">🎩 Hats</button>
            <button class="mode-tab-btn" id="tab-wardrobe-scarf">🧣 Scarves</button>
            <button class="mode-tab-btn" id="tab-wardrobe-trail">✨ Trails</button>
          </div>
          <div class="wardrobe-grid" id="wardrobe-grid"></div>
        </div>
      </div>

      <!-- 3D CUSTOM LEVEL EDITOR HUD -->
      <div class="ui-editor hidden" id="ui-editor">
        <div class="editor-top">
          <div class="frost-pill">
            <span class="hud-level-badge">3D EDITOR</span>
            <span class="hud-level-name">Tap rings or cells to place walls, traps, ramps & gems</span>
          </div>
          <div class="editor-actions">
            <button class="frost-btn frost-btn-primary frost-btn-sm" id="btn-ed-test">▶ TEST</button>
            <button class="frost-mini-btn" id="btn-ed-share">🔗 Share</button>
            <button class="frost-mini-btn" id="btn-ed-starter">Starter</button>
            <button class="frost-mini-btn" id="btn-ed-clear">Clear</button>
            <button class="frost-mini-btn" id="btn-ed-back">Back</button>
          </div>
        </div>
        <div class="editor-toolbar">
          <button class="tool-btn active" data-tool="wall">🧱 Wall</button>
          <button class="tool-btn" data-tool="hole">🕳️ Abyss</button>
          <button class="tool-btn" data-tool="ramp">⛷️ Ramp</button>
          <button class="tool-btn" data-tool="spike">❄️ Spikes</button>
          <button class="tool-btn" data-tool="gem">💎 Gem</button>
          <button class="tool-btn" data-tool="shield">🛡️ Shield</button>
          <button class="tool-btn" data-tool="speed">⚡ Boost</button>
          <button class="tool-btn" data-tool="start">🐧 Start</button>
        </div>
      </div>

      <!-- SHARE / IMPORT LEVEL CODE MODAL -->
      <div class="ui-modal hidden" id="ui-share-modal">
        <div class="frost-panel share-panel">
          <div class="panel-header" style="margin-bottom:4px;">
            <div>
              <h2>🔗 Share & Import</h2>
              <p class="panel-sub">Copy your labyrinth code to share, or paste a friend's code to play</p>
            </div>
            <button class="frost-mini-btn" id="btn-close-share">✕</button>
          </div>
          <div class="share-section">
            <div class="share-label">Your Custom Labyrinth Code</div>
            <textarea class="share-textarea" id="share-code-output" readonly></textarea>
            <div class="share-row">
              <button class="frost-btn frost-btn-primary frost-btn-sm" id="btn-copy-code">📋 COPY CODE</button>
            </div>
          </div>
          <div class="share-section">
            <div class="share-label">Import Level Code</div>
            <textarea class="share-textarea" id="share-code-input" placeholder="Paste an FLS1-... labyrinth code here"></textarea>
            <div class="share-row">
              <button class="frost-btn frost-btn-secondary frost-btn-sm" id="btn-load-code">📥 LOAD CODE</button>
            </div>
          </div>
        </div>
      </div>

      <!-- LEVEL COMPLETE / TIME ATTACK / TIME TRIAL / DAILY / BONUS END MODAL -->
      <div class="ui-modal hidden" id="ui-end-modal">
        <div class="frost-panel end-panel">
          <h2 id="end-title">Level Clear!</h2>
          <div class="new-best-banner hidden" id="end-badge">🏆 NEW BEST TIME!</div>
          <p class="panel-sub" id="end-sub">Smooth arctic gliding!</p>
          <div class="end-stats" id="end-stats"></div>
          <div class="end-emote-strip" id="end-emote-strip">
            <span class="end-emote-label">🎉 Celebrate with Penguin Emotes (1 / 2 / 3)</span>
            <div class="end-emote-btns">
              <button class="emote-btn" data-emote="slide">🐧 Slide</button>
              <button class="emote-btn" data-emote="flip">🤸 Flip</button>
              <button class="emote-btn" data-emote="squawk">📣 Squawk</button>
            </div>
          </div>
          <div class="end-actions">
            <button class="frost-btn frost-btn-primary" id="btn-end-primary">NEXT LEVEL</button>
            <button class="frost-btn frost-btn-reward hidden" id="btn-end-reward-ad">🎬 +30 💎 BONUS</button>
            <button class="frost-btn frost-btn-fishing" id="btn-end-fishing">🎣 COZY ICE FISHING</button>
            <button class="frost-btn frost-btn-secondary" id="btn-end-secondary">REPLAY</button>
          </div>
        </div>
      </div>

      <!-- FLOATING TOAST -->
      <div class="frost-toast hidden" id="frost-toast"></div>
    `;

    this.frostFrame = new FrostFrameController(this.root);

    this.titleOverlay = root.querySelector('#ui-title')!;
    this.hudLayer = root.querySelector('#ui-hud')!;
    this.fishingHud = root.querySelector('#ui-fishing')!;
    this.photoModeOverlay = root.querySelector('#ui-photo-mode')!;
    this.photoShutterFlash = root.querySelector('#photo-shutter-flash')!;
    this.polaroidFramePreview = root.querySelector('#polaroid-frame-preview')!;
    this.photoUnhideBtn = root.querySelector('#btn-photo-unhide')!;
    this.levelSelectModal = root.querySelector('#ui-level-select')!;
    this.wardrobeModal = root.querySelector('#ui-wardrobe-modal')!;
    this.shareModal = root.querySelector('#ui-share-modal')!;
    this.editorHud = root.querySelector('#ui-editor')!;
    this.endModal = root.querySelector('#ui-end-modal')!;
    this.touchControls = root.querySelector('#touch-controls')!;
    this.bonusIntroBanner = root.querySelector('#bonus-intro-banner')!;
    this.bonusIntroKickerEl = root.querySelector('#bonus-intro-kicker')!;
    this.bonusIntroTitleEl = root.querySelector('#bonus-intro-title')!;
    this.bonusIntroSubEl = root.querySelector('#bonus-intro-sub')!;
    this.avalancheVignetteEl = root.querySelector('#avalanche-vignette')!;
    this.impactVignetteEl = root.querySelector('#impact-vignette')!;
    this.abyssVignetteEl = root.querySelector('#abyss-vignette')!;
    this.taLowVignetteEl = root.querySelector('#ta-low-vignette')!;
    this.trickPopupEl = root.querySelector('#sb-trick-popup')!;
    this.taBonusFloatEl = root.querySelector('#ta-bonus-float')!;

    this.fishingStatsEl = root.querySelector('#fishing-stats-pill')!;
    this.fishingSkyEl = root.querySelector('#fishing-sky-pill')!;
    this.fishingExitBtn = root.querySelector('#btn-fishing-exit')!;
    this.fishingRhythmPanel = root.querySelector('#fishing-rhythm-panel')!;
    this.fishingRhythmFishEl = root.querySelector('#fishing-rhythm-fish')!;
    this.fishingRhythmHitsEl = root.querySelector('#fishing-rhythm-hits')!;
    this.fishingSweetSpotEl = root.querySelector('#fishing-sweet-spot')!;
    this.fishingMarkerEl = root.querySelector('#fishing-marker')!;
    this.fishingCatchCard = root.querySelector('#fishing-catch-card')!;
    this.fishingActionBtn = root.querySelector('#btn-fishing-action')!;
    this.fishingStatusEl = root.querySelector('#fishing-status-hint')!;

    this.levelBadgeEl = root.querySelector('#hud-level-badge')!;
    this.levelNameEl = root.querySelector('#hud-level-name')!;
    this.skyPillEl = root.querySelector('#hud-sky-pill')!;
    this.blizzardPillEl = root.querySelector('#hud-blizzard-pill')!;
    this.blizzardRingsEl = root.querySelector('#hud-blizzard-rings')!;
    this.blizzardDistEl = root.querySelector('#hud-blizzard-dist')!;
    this.blizzardBestEl = root.querySelector('#hud-blizzard-best')!;
    this.huskyBtnHud = root.querySelector('#btn-hud-husky')!;
    this.photoBtnHud = root.querySelector('#btn-hud-photo')!;
    this.mazeStatsPillEl = root.querySelector('#hud-maze-stats')!;
    this.scoreEl = root.querySelector('#hud-score')!;
    this.gemsEl = root.querySelector('#hud-gems')!;
    this.dailyTimerWrapEl = root.querySelector('#hud-daily-timer-wrap')!;
    this.dailyTimerEl = root.querySelector('#hud-daily-timer')!;
    this.mazeComboPillEl = root.querySelector('#hud-maze-combo')!;
    this.mazeComboMultEl = root.querySelector('#hud-maze-combo-mult')!;
    this.mazeComboTimerWrapEl = root.querySelector('#hud-maze-combo-timer-wrap')!;
    this.mazeComboTimerFillEl = root.querySelector('#hud-maze-combo-timer-fill')!;
    this.mazeTrickBonusEl = root.querySelector('#hud-maze-trick-bonus')!;
    this.ttPillEl = root.querySelector('#hud-tt-pill')!;
    this.ttClockEl = root.querySelector('#hud-tt-clock')!;
    this.ttDeltaEl = root.querySelector('#hud-tt-delta')!;
    this.ttTargetEl = root.querySelector('#hud-tt-target')!;
    this.taPillEl = root.querySelector('#hud-ta-pill')!;
    this.taCrystalWrapEl = root.querySelector('#hud-ta-crystal')!;
    this.taClockEl = root.querySelector('#hud-ta-clock')!;
    this.taBarFillEl = root.querySelector('#hud-ta-bar-fill')!;
    this.taBestEl = root.querySelector('#hud-ta-best')!;
    this.sbProgressPillEl = root.querySelector('#hud-sb-progress')!;
    this.sbProgressFillEl = root.querySelector('#hud-sb-fill')!;
    this.sbDistEl = root.querySelector('#hud-sb-dist')!;
    this.sbStatsPillEl = root.querySelector('#hud-sb-stats')!;
    this.sbHeartsEl = root.querySelector('#hud-sb-hearts')!;
    this.sbGemsEl = root.querySelector('#hud-sb-gems')!;
    this.sbAvalanchePillEl = root.querySelector('#hud-sb-avalanche')!;
    this.sbAvalancheFillEl = root.querySelector('#hud-sb-av-fill')!;
    this.sbAvalancheDistEl = root.querySelector('#hud-sb-av-dist')!;
    this.sbComboPillEl = root.querySelector('#hud-sb-combo')!;
    this.sbComboMultEl = root.querySelector('#hud-sb-combo-mult')!;
    this.sbComboTimerWrapEl = root.querySelector('#hud-sb-combo-timer-wrap')!;
    this.sbComboTimerFillEl = root.querySelector('#hud-sb-combo-timer-fill')!;
    this.sbTrickBonusEl = root.querySelector('#hud-sb-trick-bonus')!;
    this.powerUpBarEl = root.querySelector('#hud-powerups')!;
    this.muteBtnHud = root.querySelector('#btn-hud-mute')!;
    this.muteBtnTitle = root.querySelector('#btn-mute-title')!;
    this.qualityBtnHud = root.querySelector('#btn-hud-quality')!;
    this.qualityBtnTitle = root.querySelector('#btn-quality-title')!;
    this.cameraBtnHud = root.querySelector('#btn-hud-camera')!;
    this.backToEditorBtn = root.querySelector('#btn-back-editor')!;
    this.hudWardrobeBtn = root.querySelector('#btn-hud-wardrobe')!;
    this.hudLevelsBtn = root.querySelector('#btn-hud-levels')!;
    this.hudRestartBtn = root.querySelector('#btn-hud-restart')!;
    this.hudMenuBtn = root.querySelector('#btn-hud-menu')!;
    this.touchLeftBtn = root.querySelector('#btn-touch-left')!;
    this.touchJumpBtn = root.querySelector('#btn-touch-jump')!;
    this.touchRightBtn = root.querySelector('#btn-touch-right')!;
    this.hudEmoteBarEl = root.querySelector('#hud-emote-bar')!;
    this.hintBarEl = root.querySelector('#hud-hint')!;
    this.bossBarEl = root.querySelector('#hud-boss-bar')!;
    this.bossNameEl = root.querySelector('#hud-boss-name')!;
    this.bossPhaseEl = root.querySelector('#hud-boss-phase')!;
    this.bossHpTrackEl = root.querySelector('#hud-boss-hp-track')!;
    this.bossTipEl = root.querySelector('#hud-boss-tip')!;
    this.bestScoreTitleEl = root.querySelector('#title-best-score')!;
    this.dailyMetaStripEl = root.querySelector('#title-daily-strip')!;
    this.dailyBtnMetaEl = root.querySelector('#btn-daily-meta')!;
    this.levelGridEl = root.querySelector('#level-grid')!;
    this.levelProgressEl = root.querySelector('#level-progress-text')!;
    this.levelSelectTitleEl = root.querySelector('#level-select-title')!;
    this.tabCampaignBtn = root.querySelector('#tab-campaign')!;
    this.tabFrozenCanyonBtn = root.querySelector('#tab-frozencanyon')!;
    this.tabTimeTrialBtn = root.querySelector('#tab-timetrial')!;
    this.tabSecretCaveBtn = root.querySelector('#tab-secretcave')!;

    this.wardrobeGemsEl = root.querySelector('#wardrobe-gems')!;
    this.wardrobeRewardAdBtn = root.querySelector('#btn-wardrobe-reward-ad')!;
    this.wardrobeLoadoutEl = root.querySelector('#wardrobe-loadout-strip')!;
    this.wardrobeGridEl = root.querySelector('#wardrobe-grid')!;
    this.wardrobeTabHats = root.querySelector('#tab-wardrobe-hat')!;
    this.wardrobeTabScarves = root.querySelector('#tab-wardrobe-scarf')!;
    this.wardrobeTabTrails = root.querySelector('#tab-wardrobe-trail')!;

    this.shareOutputEl = root.querySelector('#share-code-output')!;
    this.shareInputEl = root.querySelector('#share-code-input')!;

    this.endTitleEl = root.querySelector('#end-title')!;
    this.endBadgeEl = root.querySelector('#end-badge')!;
    this.endSubEl = root.querySelector('#end-sub')!;
    this.endStatsEl = root.querySelector('#end-stats')!;
    this.endPrimaryBtn = root.querySelector('#btn-end-primary')!;
    this.endSecondaryBtn = root.querySelector('#btn-end-secondary')!;
    this.endFishingBtn = root.querySelector('#btn-end-fishing')!;
    this.endRewardAdBtn = root.querySelector('#btn-end-reward-ad')!;
    this.toastEl = root.querySelector('#frost-toast')!;

    this.refreshPlayablesAdButtons();

    this.bindEvents();
    this.updateHintCopy('campaign');
  }

  private bindEvents(): void {
    this.root.querySelector('#btn-play')!.addEventListener('click', () => this.cb.onStartGame());
    this.root.querySelector('#btn-endless-blizzard')!.addEventListener('click', () => this.cb.onStartEndlessBlizzard());
    this.root.querySelector('#btn-timeattack')!.addEventListener('click', () => this.cb.onStartTimeAttack());
    this.root.querySelector('#btn-timetrial')!.addEventListener('click', () => this.cb.onStartTimeTrial());
    this.root.querySelector('#btn-daily')!.addEventListener('click', () => this.cb.onStartDailyPuzzle());
    this.root.querySelector('#btn-bonus')!.addEventListener('click', () => this.cb.onStartSnowboardBonus());
    this.root.querySelector('#btn-levels')!.addEventListener('click', () => this.cb.onOpenLevelSelect());
    this.root.querySelector('#btn-fishing')!.addEventListener('click', () => this.cb.onOpenIceFishing());
    this.root.querySelector('#btn-wardrobe')!.addEventListener('click', () => this.cb.onOpenWardrobe());
    this.root.querySelector('#btn-editor')!.addEventListener('click', () => this.cb.onOpenEditor());
    this.muteBtnTitle.addEventListener('click', () => this.cb.onToggleMute());
    this.qualityBtnTitle.addEventListener('click', () => this.cb.onCycleGraphicsQuality());

    this.huskyBtnHud.addEventListener('click', () => this.cb.onToggleHusky());
    this.photoBtnHud.addEventListener('click', () => this.cb.onTogglePhotoMode());
    this.hudWardrobeBtn.addEventListener('click', () => this.cb.onOpenWardrobe());
    this.hudMenuBtn.addEventListener('click', () => this.cb.onBackToTitle());
    this.hudLevelsBtn.addEventListener('click', () => this.cb.onOpenLevelSelect());
    this.hudRestartBtn.addEventListener('click', () => this.cb.onRestartLevel());
    this.muteBtnHud.addEventListener('click', () => this.cb.onToggleMute());
    this.qualityBtnHud.addEventListener('click', () => this.cb.onCycleGraphicsQuality());
    this.cameraBtnHud.addEventListener('click', () => this.cb.onToggleCameraMode());
    this.backToEditorBtn.addEventListener('click', () => this.cb.onOpenEditor());

    // Cozy Ice Fishing Hub events
    this.fishingActionBtn.addEventListener('click', () => this.cb.onFishingAction());
    this.fishingExitBtn.addEventListener('click', () => this.cb.onExitIceFishing());
    this.root.querySelector('#btn-fishing-wardrobe')!.addEventListener('click', () => this.cb.onOpenWardrobe());
    this.root.querySelector('#btn-fishing-photo')!.addEventListener('click', () => this.cb.onTogglePhotoMode());
    this.root.querySelector('#btn-levels-fishing')!.addEventListener('click', () => {
      this.hideLevelSelect();
      this.cb.onOpenIceFishing();
    });
    this.endFishingBtn.addEventListener('click', () => this.cb.onOpenIceFishing());
    this.wardrobeRewardAdBtn.addEventListener('click', () => this.cb.onWatchWardrobeRewardAd());
    this.endRewardAdBtn.addEventListener('click', () => this.cb.onWatchBonusRewardAd());

    // Dedicated Photo Mode events
    this.root.querySelector('#btn-photo-exit')!.addEventListener('click', () => this.cb.onTogglePhotoMode());
    this.root.querySelector('#btn-photo-reset')!.addEventListener('click', () => this.cb.onResetPhotoCamera());
    this.root.querySelector('#btn-photo-capture')!.addEventListener('click', () => this.cb.onCapturePhoto());
    this.root.querySelector('#btn-photo-zoom-in')!.addEventListener('click', () => this.cb.onZoomPhotoCamera(-2.0));
    this.root.querySelector('#btn-photo-zoom-out')!.addEventListener('click', () => this.cb.onZoomPhotoCamera(2.0));
    this.root.querySelector('#btn-photo-hide-ui')!.addEventListener('click', () => this.setPhotoUiHidden(true));
    this.photoUnhideBtn.addEventListener('click', () => this.setPhotoUiHidden(false));

    this.root.querySelectorAll<HTMLButtonElement>('[data-photo-filter]').forEach((btn) => {
      const f = btn.dataset.photoFilter as PhotoFilterId;
      this.photoFilterBtns.set(f, btn);
      btn.addEventListener('click', () => this.cb.onSelectPhotoFilter(f));
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-photo-sky]').forEach((btn) => {
      const phase = btn.dataset.photoSky as DayNightPhase;
      this.photoSkyBtns.set(phase, btn);
      btn.addEventListener('click', () => this.cb.onSelectPhotoSky(phase));
    });

    this.tabCampaignBtn.addEventListener('click', () => {
      this.levelSelectTab = 'campaign';
      this.renderLevelSelectGrid();
    });
    this.tabFrozenCanyonBtn.addEventListener('click', () => {
      this.levelSelectTab = 'frozen_canyon';
      this.renderLevelSelectGrid();
    });
    this.tabTimeTrialBtn.addEventListener('click', () => {
      this.levelSelectTab = 'time_trial';
      this.renderLevelSelectGrid();
    });
    this.tabSecretCaveBtn.addEventListener('click', () => {
      this.levelSelectTab = 'secret_cave';
      this.renderLevelSelectGrid();
    });

    this.root.querySelector('#btn-close-levels')!.addEventListener('click', () => {
      this.hideLevelSelect();
    });
    this.levelSelectModal.addEventListener('click', (e) => {
      if (e.target === this.levelSelectModal) this.hideLevelSelect();
    });

    // Wardrobe modal events
    this.wardrobeTabHats.addEventListener('click', () => {
      this.wardrobeTab = 'hat';
      this.renderWardrobeGrid();
    });
    this.wardrobeTabScarves.addEventListener('click', () => {
      this.wardrobeTab = 'scarf';
      this.renderWardrobeGrid();
    });
    this.wardrobeTabTrails.addEventListener('click', () => {
      this.wardrobeTab = 'trail';
      this.renderWardrobeGrid();
    });
    this.root.querySelector('#btn-close-wardrobe')!.addEventListener('click', () => {
      this.hideWardrobe();
    });
    this.wardrobeModal.addEventListener('click', (e) => {
      if (e.target === this.wardrobeModal) this.hideWardrobe();
    });

    // Editor controls
    this.root.querySelector('#btn-ed-test')!.addEventListener('click', () => this.cb.onEditorTest());
    this.root.querySelector('#btn-ed-share')!.addEventListener('click', () => {
      const code = this.cb.onEditorShareCode();
      this.showShareModal(code);
    });
    this.root.querySelector('#btn-ed-starter')!.addEventListener('click', () => this.cb.onEditorStarter());
    this.root.querySelector('#btn-ed-clear')!.addEventListener('click', () => this.cb.onEditorClear());
    this.root.querySelector('#btn-ed-back')!.addEventListener('click', () => this.cb.onEditorBack());

    // Share / Import modal events
    this.root.querySelector('#btn-close-share')!.addEventListener('click', () => this.hideShareModal());
    this.shareModal.addEventListener('click', (e) => {
      if (e.target === this.shareModal) this.hideShareModal();
    });
    this.root.querySelector('#btn-copy-code')!.addEventListener('click', () => {
      const code = this.shareOutputEl.value;
      if (navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(code).then(
          () => this.showToast('📋 Level code copied to clipboard!'),
          () => this.fallbackCopyCode()
        );
      } else {
        this.fallbackCopyCode();
      }
    });
    this.root.querySelector('#btn-load-code')!.addEventListener('click', () => {
      const ok = this.cb.onEditorImportCode(this.shareInputEl.value);
      if (ok) {
        this.shareInputEl.value = '';
        this.hideShareModal();
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
      const tool = btn.dataset.tool as EditorTool;
      this.editorToolBtns.set(tool, btn);
      btn.addEventListener('click', () => {
        this.setActiveEditorTool(tool);
        this.cb.onEditorSelectTool(tool);
      });
    });

    // End modal buttons
    this.endPrimaryBtn.addEventListener('click', () => this.cb.onNextLevel());
    this.endSecondaryBtn.addEventListener('click', () => {
      if (this.endSecondaryAction === 'menu') {
        this.cb.onBackToTitle();
      } else {
        this.cb.onRestartLevel();
      }
    });

    // Mobile touch hold buttons
    const bindHold = (btn: HTMLElement, dir: -1 | 1) => {
      const start = (e: Event) => {
        e.preventDefault();
        this.cb.onTouchRotate(dir);
      };
      const end = (e: Event) => {
        e.preventDefault();
        this.cb.onTouchRotate(0);
      };
      btn.addEventListener('pointerdown', start);
      btn.addEventListener('pointerup', end);
      btn.addEventListener('pointercancel', end);
      btn.addEventListener('pointerleave', end);
    };
    bindHold(this.touchLeftBtn, -1);
    bindHold(this.touchRightBtn, 1);

    this.touchJumpBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.cb.onTouchJump();
    });

    // Penguin emote & dance buttons (both HUD quick-bar and End Modal celebration strip)
    this.root.querySelectorAll<HTMLButtonElement>('[data-emote]').forEach((btn) => {
      const kind = btn.dataset.emote as EmoteKind;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.cb.onTriggerEmote(kind);
      });
    });
  }

  public setWindGustFrost(intensity01: number): void {
    this.frostFrame.setWindBoost(intensity01);
  }

  private syncFrostFrameMode(): void {
    const onMenu =
      !this.titleOverlay.classList.contains('hidden') ||
      !this.levelSelectModal.classList.contains('hidden') ||
      !this.wardrobeModal.classList.contains('hidden') ||
      !this.shareModal.classList.contains('hidden') ||
      !this.endModal.classList.contains('hidden');
    this.frostFrame.setMode(onMenu ? 'menu' : 'hud');
  }

  private fallbackCopyCode(): void {
    try {
      this.shareOutputEl.select();
      document.execCommand('copy');
      this.showToast('📋 Level code copied!');
    } catch {
      this.showToast('Select and copy the code above');
    }
  }

  private updateHintCopy(
    mode:
      | 'campaign'
      | 'frozen_canyon'
      | 'time_trial'
      | 'time_attack'
      | 'endless_blizzard'
      | 'secret_cave'
      | 'daily'
      | 'custom'
      | 'snowboard'
  ): void {
    const touch = isCoarsePointer();
    if (mode === 'snowboard') {
      this.hintBarEl.textContent = touch
        ? 'Drag or tap ◀ / ▶ to carve • Tap JUMP over obstacles for combos • Outrun the avalanche!'
        : 'A / D or ← / → to carve • Space / ↑ / W to jump obstacles for combos • Outrun the avalanche!';
    } else if (mode === 'endless_blizzard') {
      this.hintBarEl.textContent = touch
        ? '❄️ Endless Blizzard: Escape collapsing rings! Tap 🐺 Husky to ride faster & smash ice blocks!'
        : '❄️ Endless Blizzard: Outrun the collapsing ice rings • Press H for Husky (faster + smashes ice blocks!) • Space for Tricks';
    } else if (mode === 'frozen_canyon') {
      this.hintBarEl.textContent = touch
        ? '⛰️ Frozen Canyon: Time moving ice bridges over chasms & brace against howling wind gusts!'
        : '⛰️ Frozen Canyon: Time narrow moving bridges over chasms • Ride or fight Wind Gusts • H Husky • 1/2/3 Emotes';
    } else if (mode === 'time_attack') {
      this.hintBarEl.textContent = touch
        ? '⚡ Time Attack: Hit glowing Time Crystals (+5s) & clear shifting corridors before the crystal fades!'
        : '⚡ Ice Slide Time Attack: A/D or ←/→ to rotate • Hit Time Crystals (+5s) • Clear stages (+8s) • R to Restart';
    } else if (mode === 'secret_cave') {
      this.hintBarEl.textContent = touch
        ? '🔮 Secret Cave: Slide over Crystal Pressure Plates to open gates & time the shifting barriers!'
        : '🔮 Aurora Prism Cavern: Activate Crystal Switches, time the pulsing barriers & smash the glowing cave vault!';
    } else if (mode === 'time_trial') {
      this.hintBarEl.textContent = touch
        ? '⏱ Drag rings or tap ⟲ / ⟳ • Tap TRICK off ramps or fast slides • ↻ R for instant retry'
        : '⏱ Time Trial: A / D or ← / → to rotate • Space / ↑ / W for Spins & Flips • R to retry';
    } else {
      this.hintBarEl.textContent = touch
        ? 'Drag rings or tap ⟲ / ⟳ • Tap 🐺 Husky to smash ice blocks • Tap TRICK for combos!'
        : 'A / D or ← / → to rotate • H to summon/ride Husky (smashes ice blocks!) • Space for Tricks • R to Restart';
    }
  }

  public triggerImpactPulse(kind: 'gem' | 'shield' | 'speed'): void {
    this.impactVignetteEl.className = `impact-vignette ${kind} active`;
    if (this.impactPulseTimer !== null) {
      window.clearTimeout(this.impactPulseTimer);
    }
    this.impactPulseTimer = window.setTimeout(() => {
      this.impactVignetteEl.classList.remove('active');
      this.impactPulseTimer = null;
    }, 110);
  }

  public updateAbyssVignette(proximity01: number): void {
    const clamped = Math.max(0, Math.min(1, proximity01));
    if (clamped <= 0.03) {
      this.abyssVignetteEl.style.opacity = '0';
      return;
    }
    this.abyssVignetteEl.classList.remove('hidden');
    this.abyssVignetteEl.style.opacity = (clamped * 0.65).toFixed(2);
  }

  public showTimeBonusFloat(label: string): void {
    this.taBonusFloatEl.textContent = label;
    this.taBonusFloatEl.classList.remove('hidden');
    this.taBonusFloatEl.style.animation = 'none';
    void this.taBonusFloatEl.offsetWidth;
    this.taBonusFloatEl.style.animation = '';
    if (this.taBonusTimer !== null) {
      window.clearTimeout(this.taBonusTimer);
    }
    this.taBonusTimer = window.setTimeout(() => {
      this.taBonusFloatEl.classList.add('hidden');
      this.taBonusTimer = null;
    }, 980);
  }

  public setMuted(muted: boolean): void {
    const icon = muted ? '🔇' : '🔊';
    this.muteBtnHud.textContent = icon;
    this.muteBtnTitle.textContent = icon;
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    const label =
      quality === 'ultra' ? '✨ Ultra 8K' : quality === 'high' ? '✨ High 4K' : '⚡ Balanced';
    this.qualityBtnHud.textContent = label;
    this.qualityBtnTitle.textContent = label;
    this.qualityBtnHud.dataset.quality = quality;
    this.qualityBtnTitle.dataset.quality = quality;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraBtnHud.textContent = mode === 'cinematic' ? '🎥 Cinematic' : '🎥 Classic';
    this.cameraBtnHud.dataset.camera = mode;
  }

  public showTitle(bestScore: number, dailyInfo?: TitleDailyInfo, gemBalance = 0): void {
    const scorePart = bestScore > 0 ? `Best Score: ${bestScore}` : '55 Progressive Arctic Levels';
    this.bestScoreTitleEl.textContent = `${scorePart} • 💎 ${gemBalance} Gems`;

    if (dailyInfo) {
      const statusText = dailyInfo.completedToday
        ? `✓ Best ${dailyInfo.bestTimeMs ? formatTimeMs(dailyInfo.bestTimeMs) : 'Cleared'}`
        : 'Unsolved Today';
      const streakHtml =
        dailyInfo.streak > 0
          ? `<span class="daily-streak-chip">🔥 ${dailyInfo.streak}d Streak</span>`
          : '';
      this.dailyMetaStripEl.innerHTML = `<span>Daily ${dailyInfo.dateKey} (${dailyInfo.seedCode})</span><span>•</span><span>${statusText}</span>${streakHtml ? `<span>•</span>${streakHtml}` : ''}`;
      this.dailyBtnMetaEl.textContent = dailyInfo.completedToday
        ? `✓ ${dailyInfo.bestTimeMs ? formatTimeMs(dailyInfo.bestTimeMs) : 'Cleared'}`
        : `${dailyInfo.dateKey}`;
    }

    this.titleOverlay.classList.remove('hidden');
    this.hudLayer.classList.add('hidden');
    this.fishingHud.classList.add('hidden');
    this.photoModeOverlay.classList.add('hidden');
    this.polaroidFramePreview.classList.add('hidden');
    this.photoUnhideBtn.classList.add('hidden');
    this.editorHud.classList.add('hidden');
    this.endModal.classList.add('hidden');
    this.levelSelectModal.classList.add('hidden');
    this.wardrobeModal.classList.add('hidden');
    this.shareModal.classList.add('hidden');
    this.touchControls.classList.add('hidden');
    this.bonusIntroBanner.classList.add('hidden');
    this.avalancheVignetteEl.classList.add('hidden');
    this.abyssVignetteEl.classList.add('hidden');
    this.taLowVignetteEl.classList.add('hidden');
    this.trickPopupEl.classList.add('hidden');
    this.taBonusFloatEl.classList.add('hidden');
    this.frostFrame.setWindBoost(0);
    this.syncFrostFrameMode();
  }

  public showPlaying(
    mode:
      | 'campaign'
      | 'frozen_canyon'
      | 'time_trial'
      | 'time_attack'
      | 'endless_blizzard'
      | 'secret_cave'
      | 'daily'
      | 'custom'
      | 'snowboard'
  ): void {
    this.titleOverlay.classList.add('hidden');
    this.hudLayer.classList.remove('hidden');
    this.fishingHud.classList.add('hidden');
    this.photoModeOverlay.classList.add('hidden');
    this.polaroidFramePreview.classList.add('hidden');
    this.photoUnhideBtn.classList.add('hidden');
    this.editorHud.classList.add('hidden');
    this.endModal.classList.add('hidden');
    this.levelSelectModal.classList.add('hidden');
    this.wardrobeModal.classList.add('hidden');
    this.shareModal.classList.add('hidden');
    this.bonusIntroBanner.classList.add('hidden');
    this.trickPopupEl.classList.add('hidden');
    this.taBonusFloatEl.classList.add('hidden');

    const isSnowboard = mode === 'snowboard';
    const isCustom = mode === 'custom';
    const isDaily = mode === 'daily';
    const isTimeTrial = mode === 'time_trial';
    const isTimeAttack = mode === 'time_attack';
    const isEndlessBlizzard = mode === 'endless_blizzard';
    const isSecretCave = mode === 'secret_cave';
    const isFrozenCanyon = mode === 'frozen_canyon';

    this.backToEditorBtn.classList.toggle('hidden', !isCustom);
    this.huskyBtnHud.classList.toggle('hidden', isSnowboard);
    this.skyPillEl.classList.toggle('hidden', isSnowboard);
    this.blizzardPillEl.classList.toggle('hidden', !isEndlessBlizzard);
    this.blizzardPillEl.classList.remove('danger');
    this.hudWardrobeBtn.classList.toggle('hidden', isSnowboard);
    this.hudLevelsBtn.classList.toggle('hidden', isSnowboard || isDaily || isEndlessBlizzard);
    this.cameraBtnHud.classList.toggle('hidden', isSnowboard);
    this.hudEmoteBarEl.classList.toggle('hidden', isSnowboard);
    this.mazeStatsPillEl.classList.toggle('hidden', isSnowboard || isTimeTrial);
    this.mazeComboPillEl.classList.add('hidden');
    this.ttPillEl.classList.toggle('hidden', !isTimeTrial);
    this.taPillEl.classList.toggle('hidden', !isTimeAttack);
    this.taPillEl.classList.remove('warn', 'low');
    this.dailyTimerWrapEl.classList.toggle('hidden', !isDaily);
    this.sbProgressPillEl.classList.toggle('hidden', !isSnowboard);
    this.sbAvalanchePillEl.classList.toggle('hidden', !isSnowboard);
    this.sbStatsPillEl.classList.toggle('hidden', !isSnowboard);
    this.sbComboPillEl.classList.toggle('hidden', !isSnowboard);
    this.avalancheVignetteEl.classList.toggle('hidden', !isSnowboard);
    this.abyssVignetteEl.classList.toggle('hidden', isSnowboard);
    this.taLowVignetteEl.classList.toggle('hidden', !isTimeAttack);
    this.taLowVignetteEl.style.opacity = '0';
    this.taLowVignetteEl.classList.remove('active');
    this.abyssVignetteEl.style.opacity = '0';
    if (!isSnowboard) {
      this.avalancheVignetteEl.style.opacity = '0';
      this.avalancheVignetteEl.classList.remove('critical');
    }

    this.levelBadgeEl.classList.toggle('hud-daily-badge', isDaily);
    this.levelBadgeEl.classList.toggle('hud-bonus-badge', isSnowboard);
    this.levelBadgeEl.classList.toggle('hud-tt-badge', isTimeTrial);
    this.levelBadgeEl.classList.toggle('hud-ta-badge', isTimeAttack);
    this.levelBadgeEl.classList.toggle('hud-blizzard-badge', isEndlessBlizzard);
    this.levelBadgeEl.classList.toggle('hud-cave-badge', isSecretCave);
    this.levelBadgeEl.classList.toggle('hud-canyon-badge', isFrozenCanyon);

    this.hudRestartBtn.classList.toggle('tt-retry-btn', isTimeTrial || isTimeAttack || isEndlessBlizzard);
    this.hudRestartBtn.textContent = isTimeTrial || isTimeAttack || isEndlessBlizzard ? '↻ R' : '↻';
    this.hudRestartBtn.title = isTimeTrial || isTimeAttack || isEndlessBlizzard ? 'Quick Restart (R)' : 'Restart (R)';

    this.touchLeftBtn.textContent = isSnowboard ? '◀' : '⟲';
    this.touchRightBtn.textContent = isSnowboard ? '▶' : '⟳';
    this.touchJumpBtn.textContent = isSnowboard ? '⬆ JUMP' : '✨ TRICK';
    this.touchJumpBtn.classList.remove('hidden', 'trick-ready');
    this.touchControls.classList.toggle('hidden', !isCoarsePointer());
    this.toastEl.classList.add('hidden');
    this.updateHintCopy(mode);
    this.frostFrame.setWindBoost(0);
    this.syncFrostFrameMode();
  }

  public showIceFishing(exitLabel: string): void {
    this.titleOverlay.classList.add('hidden');
    this.hudLayer.classList.add('hidden');
    this.editorHud.classList.add('hidden');
    this.endModal.classList.add('hidden');
    this.levelSelectModal.classList.add('hidden');
    this.wardrobeModal.classList.add('hidden');
    this.shareModal.classList.add('hidden');
    this.touchControls.classList.add('hidden');
    this.bonusIntroBanner.classList.add('hidden');
    this.avalancheVignetteEl.classList.add('hidden');
    this.abyssVignetteEl.classList.add('hidden');
    this.taLowVignetteEl.classList.add('hidden');
    this.trickPopupEl.classList.add('hidden');
    this.taBonusFloatEl.classList.add('hidden');
    this.fishingCatchCard.classList.add('hidden');
    this.fishingRhythmPanel.classList.add('hidden');
    this.fishingExitBtn.textContent = exitLabel;
    this.fishingHud.classList.remove('hidden');
    this.frostFrame.setWindBoost(0);
    this.syncFrostFrameMode();
  }

  public updateFishingHud(state: GameStateSnapshot): void {
    const fi = state.fishing;
    this.fishingStatsEl.textContent = `🐟 ${fi.totalCaught} Caught • 💎 ${state.wardrobe.gemBalance} Gems`;
    this.fishingSkyEl.textContent = `${state.dayNight.icon} ${state.dayNight.label}`;

    const isReeling = fi.phase === 'reeling';
    this.fishingRhythmPanel.classList.toggle('hidden', !isReeling);
    if (isReeling) {
      const rarityTag = fi.activeFishRarity ? fi.activeFishRarity.toUpperCase() : 'BITE';
      this.fishingRhythmFishEl.textContent = `⚡ ${rarityTag} BITE! Hit the glowing zone!`;
      this.fishingRhythmHitsEl.textContent = `${fi.hitsLanded} / ${fi.hitsRequired}`;
      const leftPct = Math.max(0, (fi.sweetSpotCenter - fi.sweetSpotWidth * 0.5) * 100);
      const widthPct = Math.min(100 - leftPct, fi.sweetSpotWidth * 100);
      this.fishingSweetSpotEl.style.left = `${leftPct.toFixed(1)}%`;
      this.fishingSweetSpotEl.style.width = `${widthPct.toFixed(1)}%`;
      this.fishingMarkerEl.style.left = `${(fi.markerPos * 100).toFixed(1)}%`;
    }

    if (fi.phase === 'ready') {
      this.fishingActionBtn.textContent = '🎣 CAST LINE (Space)';
      this.fishingActionBtn.disabled = false;
      this.fishingStatusEl.textContent =
        'Cast into the glowing ice hole • Under Aurora Night skies, Rare & Legendary fish appear more often!';
    } else if (fi.phase === 'casting') {
      this.fishingActionBtn.textContent = '🌊 CASTING...';
      this.fishingActionBtn.disabled = true;
      this.fishingStatusEl.textContent = 'Line arcing smoothly into the glacier hole...';
    } else if (fi.phase === 'waiting') {
      this.fishingActionBtn.textContent = '⏳ WAITING FOR A BITE...';
      this.fishingActionBtn.disabled = false;
      this.fishingStatusEl.textContent = 'Watch the bobber closely — get ready to hit Space or Tap on a big splash!';
    } else if (fi.phase === 'reeling') {
      this.fishingActionBtn.textContent = '⚡ REEL IN! (Space)';
      this.fishingActionBtn.disabled = false;
      this.fishingStatusEl.textContent = 'Tap or press Space when the white needle enters the glowing sweet spot!';
    } else if (fi.phase === 'caught') {
      this.fishingActionBtn.textContent = '🎣 CAST AGAIN (Space)';
      this.fishingActionBtn.disabled = false;
      this.fishingStatusEl.textContent = 'Nice catch! Check your Wardrobe for newly unlocked fishing hats & trails.';
    } else {
      this.fishingActionBtn.textContent = '🎣 TRY AGAIN (Space)';
      this.fishingActionBtn.disabled = false;
      this.fishingStatusEl.textContent = 'The fish slipped away — cast again and time the glowing sweet spot!';
    }
  }

  public showFishingCatch(result: FishingCatchResult, unlockedLabels: string[]): void {
    const f = result.fish;
    const unlockHtml =
      unlockedLabels.length > 0
        ? `<div class="new-best-banner" style="margin-top:8px;">🎁 UNLOCKED: ${unlockedLabels.join(' & ')}</div>`
        : '';
    this.fishingCatchCard.innerHTML = `
      <span class="fishing-rarity-chip ${f.rarity}">${getRarityLabel(f.rarity)}${result.isNewSpecies ? ' • NEW SPECIES!' : ''}</span>
      <div class="fishing-catch-title">${f.icon} ${f.name}</div>
      <div class="fishing-catch-meta">${result.weightKg.toFixed(1)} kg • 💎 +${result.gemsAwarded} Gems${result.perfectStreak ? ' • ✨ PERFECT!' : ''}</div>
      <p class="panel-sub">${f.description}</p>
      ${unlockHtml}
    `;
    this.fishingCatchCard.classList.remove('hidden');
  }

  public hideFishingCatch(): void {
    this.fishingCatchCard.classList.add('hidden');
  }

  public setPhotoModeVisible(
    visible: boolean,
    filter: PhotoFilterId,
    skyPhase: DayNightPhase,
    returnToFishing: boolean
  ): void {
    this.photoUiHidden = false;
    this.photoUnhideBtn.classList.add('hidden');
    if (visible) {
      this.hudLayer.classList.add('hidden');
      this.fishingHud.classList.add('hidden');
      this.touchControls.classList.add('hidden');
      this.photoModeOverlay.classList.remove('hidden');
      this.setPhotoFilterActive(filter);
      this.setPhotoSkyActive(skyPhase);
    } else {
      this.photoModeOverlay.classList.add('hidden');
      this.polaroidFramePreview.classList.add('hidden');
      if (returnToFishing) {
        this.fishingHud.classList.remove('hidden');
      } else {
        this.hudLayer.classList.remove('hidden');
        this.touchControls.classList.toggle('hidden', !isCoarsePointer());
      }
    }
    this.syncFrostFrameMode();
  }

  public setPhotoFilterActive(filter: PhotoFilterId): void {
    this.photoFilterBtns.forEach((btn, key) => {
      btn.classList.toggle('active', key === filter);
    });
    this.polaroidFramePreview.classList.toggle(
      'hidden',
      filter !== 'vintage_polaroid' || this.photoModeOverlay.classList.contains('hidden')
    );
  }

  public setPhotoSkyActive(phase: DayNightPhase): void {
    this.photoSkyBtns.forEach((btn, key) => {
      btn.classList.toggle('active', key === phase);
    });
  }

  public setPhotoUiHidden(hidden: boolean): void {
    this.photoUiHidden = hidden;
    this.photoModeOverlay.classList.toggle('hidden', hidden);
    this.photoUnhideBtn.classList.toggle('hidden', !hidden);
  }

  public isPhotoUiHidden(): boolean {
    return this.photoUiHidden;
  }

  public triggerShutterFlash(): void {
    this.photoShutterFlash.classList.add('flash');
    void this.photoShutterFlash.offsetWidth;
    window.setTimeout(() => {
      this.photoShutterFlash.classList.remove('flash');
    }, 55);
  }

  public showBonusIntroBanner(
    visible: boolean,
    weatherInfo?: { icon: string; label: string; subtitle: string }
  ): void {
    if (visible && weatherInfo) {
      this.bonusIntroKickerEl.textContent = `🏔️ AVALANCHE CHASE • ${weatherInfo.icon} ${weatherInfo.label.toUpperCase()}`;
      this.bonusIntroTitleEl.innerHTML = 'SNOWBOARD DESCENT!';
      this.bonusIntroSubEl.textContent = weatherInfo.subtitle;
    }
    this.bonusIntroBanner.classList.toggle('hidden', !visible);
  }

  public showTrickPopup(label: string, points: number, comboCount: number): void {
    const fire = comboCount >= 3 ? '🔥 ' : comboCount === 2 ? '⚡ ' : '✨ ';
    this.trickPopupEl.innerHTML = `<span class="sb-trick-label">${fire}${label}</span><span class="sb-trick-pts">+${points}</span>`;
    this.trickPopupEl.classList.remove('hidden');
    this.trickPopupEl.style.animation = 'none';
    void this.trickPopupEl.offsetWidth;
    this.trickPopupEl.style.animation = '';

    if (this.trickPopupTimer !== null) {
      window.clearTimeout(this.trickPopupTimer);
    }
    this.trickPopupTimer = window.setTimeout(() => {
      this.trickPopupEl.classList.add('hidden');
      this.trickPopupTimer = null;
    }, 1250);
  }

  public showEditor(activeTool: EditorTool): void {
    this.titleOverlay.classList.add('hidden');
    this.hudLayer.classList.add('hidden');
    this.fishingHud.classList.add('hidden');
    this.photoModeOverlay.classList.add('hidden');
    this.polaroidFramePreview.classList.add('hidden');
    this.photoUnhideBtn.classList.add('hidden');
    this.editorHud.classList.remove('hidden');
    this.endModal.classList.add('hidden');
    this.levelSelectModal.classList.add('hidden');
    this.wardrobeModal.classList.add('hidden');
    this.shareModal.classList.add('hidden');
    this.touchControls.classList.add('hidden');
    this.bonusIntroBanner.classList.add('hidden');
    this.avalancheVignetteEl.classList.add('hidden');
    this.abyssVignetteEl.classList.add('hidden');
    this.trickPopupEl.classList.add('hidden');
    this.setActiveEditorTool(activeTool);
  }

  public setActiveEditorTool(tool: EditorTool): void {
    this.editorToolBtns.forEach((btn, key) => {
      btn.classList.toggle('active', key === tool);
    });
  }

  public showShareModal(code: string): void {
    this.shareOutputEl.value = code;
    this.shareModal.classList.remove('hidden');
  }

  public hideShareModal(): void {
    this.shareModal.classList.add('hidden');
  }

  public isShareModalOpen(): boolean {
    return !this.shareModal.classList.contains('hidden');
  }

  public refreshPlayablesAdButtons(): void {
    const showAds = isInPlayablesEnv();
    this.wardrobeRewardAdBtn.classList.toggle('hidden', !showAds);
  }

  public setWardrobeRewardAdBusy(busy: boolean): void {
    this.wardrobeRewardAdBtn.disabled = busy;
    this.wardrobeRewardAdBtn.textContent = busy ? '⏳ Loading...' : '🎬 +50 💎';
  }

  public setEndRewardAdState(visible: boolean, claimed: boolean, busy = false): void {
    const shouldShow = visible && isInPlayablesEnv() && !claimed;
    this.endRewardAdBtn.classList.toggle('hidden', !shouldShow);
    this.endRewardAdBtn.disabled = busy || claimed;
    this.endRewardAdBtn.textContent = busy
      ? '⏳ Loading...'
      : claimed
        ? '✓ +30 💎 CLAIMED'
        : '🎬 +30 💎 BONUS';
  }

  public showWardrobe(
    gemBalance: number,
    wardrobe: WardrobeSave,
    progress?: WardrobeProgressInfo
  ): void {
    this.levelSelectModal.classList.add('hidden');
    this.refreshPlayablesAdButtons();
    this.lastWardrobeGems = gemBalance;
    this.lastWardrobeSave = wardrobe;
    if (progress) {
      this.lastWardrobeProgress = progress;
    }
    this.wardrobeGemsEl.textContent = String(gemBalance);
    this.renderWardrobeGrid();
    this.wardrobeModal.classList.remove('hidden');
    this.syncFrostFrameMode();
  }

  public updateWardrobeState(
    gemBalance: number,
    wardrobe: WardrobeSave,
    progress?: WardrobeProgressInfo
  ): void {
    this.lastWardrobeGems = gemBalance;
    this.lastWardrobeSave = wardrobe;
    if (progress) {
      this.lastWardrobeProgress = progress;
    }
    this.wardrobeGemsEl.textContent = String(gemBalance);
    if (this.isWardrobeOpen()) {
      this.renderWardrobeGrid();
    }
  }

  public hideWardrobe(): void {
    this.wardrobeModal.classList.add('hidden');
    this.syncFrostFrameMode();
  }

  public isWardrobeOpen(): boolean {
    return !this.wardrobeModal.classList.contains('hidden');
  }

  private renderWardrobeGrid(): void {
    if (!this.lastWardrobeSave) return;
    const w = this.lastWardrobeSave;
    const gems = this.lastWardrobeGems;
    const prog = this.lastWardrobeProgress;

    this.wardrobeTabHats.classList.toggle('active', this.wardrobeTab === 'hat');
    this.wardrobeTabScarves.classList.toggle('active', this.wardrobeTab === 'scarf');
    this.wardrobeTabTrails.classList.toggle('active', this.wardrobeTab === 'trail');

    this.wardrobeTabHats.textContent = `🎩 Hats (${w.unlockedHats.length}/${HAT_CATALOG.length})`;
    this.wardrobeTabScarves.textContent = `🧣 Scarves (${w.unlockedScarves.length}/${SCARF_CATALOG.length})`;
    this.wardrobeTabTrails.textContent = `✨ Trails (${w.unlockedTrails.length}/${TRAIL_CATALOG.length})`;

    // Live Equipped Loadout Preview Strip
    const eqHat = HAT_CATALOG.find((i) => i.id === w.equippedHat) ?? HAT_CATALOG[0];
    const eqScarf = SCARF_CATALOG.find((i) => i.id === w.equippedScarf) ?? SCARF_CATALOG[0];
    const eqTrail = TRAIL_CATALOG.find((i) => i.id === w.equippedTrail) ?? TRAIL_CATALOG[0];
    const renderSlot = (label: string, item: WardrobeItem) => `
      <div class="loadout-slot">
        <div class="loadout-swatch" style="background: linear-gradient(135deg, ${item.swatch}, ${item.accentSwatch});">${item.icon}</div>
        <div class="loadout-text">
          <span class="loadout-label">${label}</span>
          <span class="loadout-name">${item.name}</span>
        </div>
      </div>
    `;
    this.wardrobeLoadoutEl.innerHTML =
      renderSlot('Hat', eqHat) + renderSlot('Scarf', eqScarf) + renderSlot('Trail', eqTrail);

    let catalog: WardrobeItem[] = HAT_CATALOG;
    let unlockedList: string[] = w.unlockedHats;
    let equippedId: string = w.equippedHat;

    if (this.wardrobeTab === 'scarf') {
      catalog = SCARF_CATALOG;
      unlockedList = w.unlockedScarves;
      equippedId = w.equippedScarf;
    } else if (this.wardrobeTab === 'trail') {
      catalog = TRAIL_CATALOG;
      unlockedList = w.unlockedTrails;
      equippedId = w.equippedTrail;
    }

    const sourceBadgeInfo = (item: WardrobeItem): { cls: string; text: string } => {
      switch (item.unlockSource) {
        case 'ice_fishing':
          return { cls: 'src-fishing', text: '🎣 Ice Fishing' };
        case 'secret_cave':
          return { cls: 'src-cave', text: '🔮 Secret Cave' };
        case 'time_attack':
          return { cls: 'src-ta', text: '⚡ Time Attack' };
        case 'time_trial':
          return { cls: 'src-tt', text: '⏱ Time Trial' };
        case 'gems':
          return { cls: 'src-gems', text: `💎 ${item.cost} Gems` };
        default:
          return { cls: 'src-starter', text: '✓ Starter' };
      }
    };

    this.wardrobeGridEl.innerHTML = '';
    for (const item of catalog) {
      const isUnlocked = unlockedList.includes(item.id);
      const isEquipped = equippedId === item.id;
      const isMilestoneLocked =
        !isUnlocked &&
        (item.unlockSource === 'secret_cave' ||
          item.unlockSource === 'time_attack' ||
          item.unlockSource === 'time_trial' ||
          item.unlockSource === 'ice_fishing');
      const canAfford = !isMilestoneLocked && gems >= item.cost;
      const srcBadge = sourceBadgeInfo(item);

      const card = document.createElement('div');
      card.className = `wardrobe-card ${isEquipped ? 'equipped' : ''} ${isMilestoneLocked ? 'locked-milestone' : ''}`;

      const btnClass = isEquipped
        ? 'is-equipped'
        : isUnlocked
          ? 'can-equip'
          : canAfford
            ? 'can-buy'
            : 'locked';

      let reqProgressText = item.unlockRequirement;
      if (!isUnlocked && item.timeAttackStagesReq) {
        reqProgressText = `${item.unlockRequirement} (${Math.min(prog.timeAttackBestStages, item.timeAttackStagesReq)}/${item.timeAttackStagesReq})`;
      } else if (!isUnlocked && item.timeTrialMedalsReq) {
        reqProgressText = `${item.unlockRequirement} (${Math.min(prog.timeTrialMedalCount, item.timeTrialMedalsReq)}/${item.timeTrialMedalsReq})`;
      } else if (!isUnlocked && item.fishingReq) {
        if (item.fishingReq === 'catch_1') {
          reqProgressText = `${item.unlockRequirement} (${Math.min(prog.fishingTotalCaught, 1)}/1)`;
        } else if (item.fishingReq === 'catch_2') {
          reqProgressText = `${item.unlockRequirement} (${Math.min(prog.fishingTotalCaught, 2)}/2)`;
        } else if (item.fishingReq === 'catch_3') {
          reqProgressText = `${item.unlockRequirement} (${Math.min(prog.fishingTotalCaught, 3)}/3)`;
        }
      }

      const btnLabel = isEquipped
        ? '✓ EQUIPPED'
        : isUnlocked
          ? 'EQUIP'
          : item.unlockSource === 'ice_fishing'
            ? '🎣 ICE FISHING'
            : item.unlockSource === 'secret_cave'
              ? item.caveLevelId === 56
                ? '🔮 AURORA CAVERN'
                : `🔮 CAVE LVL ${item.caveLevelId ?? '?'}`
              : item.unlockSource === 'time_attack'
                ? `⚡ ${item.timeAttackStagesReq ?? 2} TA STAGES`
                : item.unlockSource === 'time_trial'
                  ? `⏱ ${item.timeTrialMedalsReq ?? 3} TT MEDALS`
                  : `💎 ${item.cost} UNLOCK`;

      card.innerHTML = `
        <div class="wardrobe-card-top">
          <div class="wardrobe-swatch" style="background: linear-gradient(135deg, ${item.swatch}, ${item.accentSwatch});">${item.icon}</div>
          <div>
            <div class="wardrobe-item-name">${item.name}</div>
            <div class="wardrobe-item-desc">${item.description}</div>
          </div>
        </div>
        <div class="wardrobe-source-row">
          <span class="wardrobe-source-badge ${srcBadge.cls}">${srcBadge.text}</span>
          ${isMilestoneLocked ? `<span class="wardrobe-req-text">${reqProgressText}</span>` : ''}
        </div>
        <button class="wardrobe-action-btn ${btnClass}">${btnLabel}</button>
      `;

      const actionBtn = card.querySelector<HTMLButtonElement>('.wardrobe-action-btn')!;
      actionBtn.addEventListener('click', () => {
        this.cb.onWardrobeAction(this.wardrobeTab, item.id);
      });

      this.wardrobeGridEl.appendChild(card);
    }
  }

  public showLevelSelect(
    highestUnlocked: number,
    currentLevel: number,
    timeTrialBestMs: Record<string, number>,
    initialTab: LevelSelectTab = 'campaign',
    frozenCanyonCleared: number[] = []
  ): void {
    this.wardrobeModal.classList.add('hidden');
    this.lastHighestUnlocked = highestUnlocked;
    this.lastCurrentLevel = currentLevel;
    this.lastTimeTrialBestMs = timeTrialBestMs;
    this.lastFrozenCanyonCleared = frozenCanyonCleared;
    this.levelSelectTab = initialTab;
    this.renderLevelSelectGrid();
    this.levelSelectModal.classList.remove('hidden');
    this.syncFrostFrameMode();
  }

  private renderLevelSelectGrid(): void {
    const isTT = this.levelSelectTab === 'time_trial';
    const isCave = this.levelSelectTab === 'secret_cave';
    const isCanyon = this.levelSelectTab === 'frozen_canyon';
    this.tabCampaignBtn.classList.toggle('active', !isTT && !isCave && !isCanyon);
    this.tabFrozenCanyonBtn.classList.toggle('active', isCanyon);
    this.tabTimeTrialBtn.classList.toggle('active', isTT);
    this.tabSecretCaveBtn.classList.toggle('active', isCave);

    this.levelGridEl.innerHTML = '';

    if (isCanyon) {
      const clearedSet = new Set(this.lastFrozenCanyonCleared);
      const clearedCount = FROZEN_CANYON_LEVELS.filter((l) => clearedSet.has(l.id)).length;
      this.levelSelectTitleEl.textContent = '⛰️ Frozen Canyon';
      this.levelProgressEl.textContent = `Cleared ${clearedCount} / ${FROZEN_CANYON_LEVELS.length} Canyon Stages • Chasms, Moving Bridges & Wind Gusts`;

      FROZEN_CANYON_LEVELS.forEach((lvl, idx) => {
        if (idx === 0) {
          const h1 = document.createElement('div');
          h1.className = 'chapter-heading';
          h1.textContent = 'Glacial Gorge • Stages 1–5 (Rotating Bridges & Sliding Barriers)';
          this.levelGridEl.appendChild(h1);
        } else if (idx === 5) {
          const h2 = document.createElement('div');
          h2.className = 'chapter-heading';
          h2.textContent = 'Windbound Chasms • Stages 6–10 (Narrow Bridges & Howling Wind Gusts)';
          this.levelGridEl.appendChild(h2);
        } else if (lvl.boss) {
          const h3 = document.createElement('div');
          h3.className = 'chapter-heading';
          h3.textContent = '👑 Grand Finale Boss Encounter • Stage 11';
          this.levelGridEl.appendChild(h3);
        }

        const isCleared = clearedSet.has(lvl.id);
        const isBoss = Boolean(lvl.boss);
        const chasmsCount = lvl.chasms?.length ?? 0;
        const bridgesCount = lvl.rotatingPlatforms?.length ?? 0;
        const isNarrowBatch = Boolean(lvl.rotatingPlatforms?.some((p) => p.isNarrow || (p.oscillateArcDeg ?? 0) > 0));
        const windCount = lvl.windGusts?.length ?? 0;
        const barriersCount = lvl.movableBarriers?.length ?? 0;
        const hasCave = Boolean(lvl.secretCaves && lvl.secretCaves.length > 0);

        const card = document.createElement('button');
        card.className = `canyon-level-card ${isCleared ? 'cleared' : ''} ${isBoss ? 'boss-card' : ''}`;
        card.innerHTML = `
          <div class="canyon-card-info">
            <div class="canyon-card-head">
              <span class="canyon-card-num">${isBoss ? '👑 BOSS' : `CANYON ${idx + 1}`}</span>
              <span class="canyon-card-title">${lvl.name}</span>
              ${isCleared ? '<span class="canyon-cleared-badge">✓ CLEARED</span>' : ''}
            </div>
            <div class="canyon-card-sub">${lvl.subtitle}</div>
            <div class="canyon-card-chips">
              ${isBoss ? '<span class="canyon-chip canyon-chip-boss">❄️ Frost Elemental Boss</span>' : ''}
              <span class="canyon-chip">🕳️ ${chasmsCount} Chasms</span>
              <span class="canyon-chip">${isNarrowBatch ? '🌉' : '🌀'} ${bridgesCount} ${isNarrowBatch ? 'Narrow Bridges' : 'Rotating Bridges'}</span>
              ${windCount > 0 ? `<span class="canyon-chip canyon-chip-wind">💨 ${windCount} Wind Gusts</span>` : ''}
              ${barriersCount > 0 ? `<span class="canyon-chip">🧊 ${barriersCount} Glacial Barriers</span>` : ''}
              ${hasCave ? '<span class="canyon-chip">🔮 Secret Cave</span>' : ''}
            </div>
          </div>
          <span class="canyon-play-pill">${isBoss ? '⚔️ FIGHT' : '▶ PLAY'}</span>
        `;
        card.addEventListener('click', () => {
          this.hideLevelSelect();
          this.cb.onSelectFrozenCanyon(idx);
        });
        this.levelGridEl.appendChild(card);
      });
      return;
    }

    if (isCave) {
      this.levelSelectTitleEl.textContent = '🔮 Secret Bonus Ice Cave';
      this.levelProgressEl.textContent =
        'Aurora Borealis Overhead Lighting • Crystal Switch Gates • Rare Gems & Exclusive Relic';
      const card = document.createElement('div');
      card.className = 'secret-cave-card';
      card.innerHTML = `
        <div class="secret-cave-card-head">
          <h3>🌌 Aurora Prism Cavern</h3>
          <span class="hud-level-badge hud-cave-badge">BONUS CAVE</span>
        </div>
        <p class="secret-cave-desc">
          Dive into a shimmering glacial sanctuary bathed in flowing emerald, cyan, and violet Aurora Borealis light ribbons!
          Activate color-matched <strong>Crystal Pressure Plates</strong> to retract locked gates, thread rhythmic
          <strong>Timed Crystal Barriers</strong>, and shatter the outer vault to claim <strong>+45 Rare Gems</strong>
          and the exclusive <strong>👑 Aurora Prism Crown</strong>!
        </p>
        <div class="secret-cave-pills">
          <span class="secret-cave-chip">💎 +45 Rare Gems</span>
          <span class="secret-cave-chip">👑 Aurora Prism Crown</span>
          <span class="secret-cave-chip">🔷 Crystal Switch Gates</span>
          <span class="secret-cave-chip">⏳ Timed Crystal Barriers</span>
        </div>
        <button class="frost-btn frost-btn-primary" id="btn-launch-secret-cave">🔮 ENTER AURORA CAVERN</button>
      `;
      card.querySelector('#btn-launch-secret-cave')!.addEventListener('click', () => {
        this.hideLevelSelect();
        this.cb.onStartSecretCaveLevel();
      });
      this.levelGridEl.appendChild(card);
      return;
    }

    if (isTT) {
      let goldCount = 0;
      let clearedCount = 0;
      for (const lvl of LEVELS) {
        const best = this.lastTimeTrialBestMs[String(lvl.id)];
        if (best !== undefined) {
          clearedCount++;
          if (evaluateTimeTrialMedal(best, getLevelMedalTargets(lvl)) === 'gold') {
            goldCount++;
          }
        }
      }
      this.levelSelectTitleEl.textContent = '⏱ Time Trial';
      this.levelProgressEl.textContent = `All ${LEVELS.length} Levels Open • ${clearedCount} Timed • 🥇 ${goldCount} Gold`;
    } else {
      this.levelSelectTitleEl.textContent = 'Arctic Campaign';
      this.levelProgressEl.textContent = `Unlocked ${Math.min(this.lastHighestUnlocked, LEVELS.length)} / ${LEVELS.length} Levels • 🔮 Secret Caves & 🏂 Bonus Descents`;
    }

    let lastChapter = '';
    LEVELS.forEach((lvl, idx) => {
      const chap = lvl.chapter ?? 'Arctic Campaign';
      if (chap !== lastChapter) {
        lastChapter = chap;
        const diff = getLevelDifficultyInfo(lvl.id);
        const stars = '★'.repeat(diff.stars) + '☆'.repeat(5 - diff.stars);
        const heading = document.createElement('div');
        heading.className = 'chapter-heading';
        heading.textContent = `${chap} • ${stars} (${diff.ringsCount} Rings)`;
        this.levelGridEl.appendChild(heading);
      }

      const unlocked = isTT ? true : lvl.id <= this.lastHighestUnlocked;
      const isMilestone = lvl.id % 5 === 0 && lvl.id < LEVELS.length;
      const hasSecretCave = Boolean(lvl.secretCaves && lvl.secretCaves.length > 0);
      const bestMs = this.lastTimeTrialBestMs[String(lvl.id)];
      const targets = getLevelMedalTargets(lvl);
      const medal = bestMs !== undefined ? evaluateTimeTrialMedal(bestMs, targets) : 'none';
      const hasMedal = bestMs !== undefined && medal !== 'none';

      const btn = document.createElement('button');
      btn.className = `level-cell ${unlocked ? 'unlocked' : 'locked'} ${lvl.id === this.lastCurrentLevel ? 'current' : ''} ${hasMedal ? 'has-medal' : ''}`;
      btn.disabled = !unlocked;

      if (isTT) {
        const subHtml =
          bestMs !== undefined
            ? `<span class="lvl-best">${getMedalIcon(medal)} ${formatCompactTimeMs(bestMs)}</span>`
            : `<span class="lvl-tag">🥇 ${Math.round(targets.goldMs / 1000)}s</span>`;
        btn.innerHTML = `<span class="lvl-num">${lvl.id}</span>${subHtml}`;
      } else {
        const tagHtml = !unlocked
          ? '<span class="lvl-tag">🔒</span>'
          : bestMs !== undefined
            ? `<span class="lvl-best">${getMedalIcon(medal)} ${formatCompactTimeMs(bestMs)}</span>`
            : `<span class="lvl-tag">${isMilestone ? '🏂' : hasSecretCave ? '🔮' : `${lvl.rings.length - 1}R`}</span>`;
        btn.innerHTML = `<span class="lvl-num">${lvl.id}</span>${tagHtml}`;
      }

      if (unlocked) {
        btn.addEventListener('click', () => {
          this.hideLevelSelect();
          this.cb.onSelectLevel(idx, isTT ? 'time_trial' : 'campaign');
        });
      }
      this.levelGridEl.appendChild(btn);
    });
  }

  public hideLevelSelect(): void {
    this.levelSelectModal.classList.add('hidden');
    this.syncFrostFrameMode();
  }

  public isLevelSelectOpen(): boolean {
    return !this.levelSelectModal.classList.contains('hidden');
  }

  public isAnyModalOpen(): boolean {
    return this.isLevelSelectOpen() || this.isWardrobeOpen() || this.isShareModalOpen();
  }

  public showLevelComplete(
    levelNum: number,
    levelName: string,
    score: number,
    gems: number,
    totalGems: number,
    isCustom: boolean,
    isFinalLevel: boolean,
    triggersBonusDescent = false,
    trickBonus = 0
  ): void {
    this.endSecondaryAction = 'restart';
    this.endBadgeEl.classList.add('hidden');
    this.endTitleEl.textContent = isCustom
      ? 'Custom Maze Cleared!'
      : isFinalLevel
        ? 'Arctic Champion!'
        : triggersBonusDescent
          ? `Level ${levelNum} Milestone!`
          : `Level ${levelNum} Clear!`;
    this.endSubEl.textContent = isFinalLevel
      ? 'You conquered all 55 crystalline labyrinths!'
      : triggersBonusDescent
        ? '🏂 Bonus Stage Unlocked: Snowboard Descent!'
        : levelName;
    const trickHtml =
      trickBonus > 0
        ? `<div class="end-stat"><span>Trick Bonus</span><strong>✨ +${trickBonus}</strong></div>`
        : '';
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Score</span><strong>${score}</strong></div>
      <div class="end-stat"><span>Gems</span><strong>💎 ${gems} / ${totalGems}</strong></div>
      ${trickHtml}
    `;
    this.endPrimaryBtn.textContent = isCustom
      ? 'BACK TO EDITOR'
      : isFinalLevel
        ? 'PLAY AGAIN'
        : triggersBonusDescent
          ? '🏂 START BONUS DESCENT'
          : 'NEXT LEVEL';
    this.endSecondaryBtn.textContent = 'REPLAY';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.syncFrostFrameMode();
  }

  public showTimeAttackComplete(opts: {
    stagesCleared: number;
    score: number;
    totalElapsedMs: number;
    checkpointsHit: number;
    bestScore: number;
    bestStages: number;
    bestTimeMs: number;
    isNewBest: boolean;
  }): void {
    this.endSecondaryAction = 'menu';
    this.endTitleEl.textContent = '⚡ Crystal Faded!';
    this.endBadgeEl.textContent = '🏆 NEW TIME ATTACK RECORD!';
    this.endBadgeEl.classList.toggle('hidden', !opts.isNewBest);
    this.endSubEl.textContent = `Ice Slide Time Attack • Local Best: ${opts.bestStages} Stages • ${opts.bestScore} pts`;
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Stages Cleared</span><strong>${opts.stagesCleared}</strong></div>
      <div class="end-stat"><span>Final Score</span><strong>${opts.score}</strong></div>
      <div class="end-stat"><span>Survival Time</span><strong>${formatTimeTrialMs(opts.totalElapsedMs)}</strong></div>
      <div class="end-stat"><span>Time Crystals</span><strong>💎 ${opts.checkpointsHit}</strong></div>
    `;
    this.endPrimaryBtn.textContent = '⚡ RACE AGAIN (R)';
    this.endSecondaryBtn.textContent = 'MAIN MENU';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.taLowVignetteEl.style.opacity = '0';
    this.taLowVignetteEl.classList.remove('active');
    this.abyssVignetteEl.style.opacity = '0';
  }

  public showSecretCaveComplete(opts: {
    score: number;
    gems: number;
    totalGems: number;
    rareGemsCollected: number;
    totalRareGems: number;
    outfitUnlocked: boolean;
  }): void {
    this.endSecondaryAction = 'menu';
    this.endTitleEl.textContent = '🌌 Aurora Cavern Cleared!';
    this.endBadgeEl.textContent = '👑 AURORA PRISM CROWN UNLOCKED!';
    this.endBadgeEl.classList.toggle('hidden', !opts.outfitUnlocked);
    this.endSubEl.textContent = 'You mastered the Crystal Switch Gates & Timed Barriers of Aurora Prism Cavern!';
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Score</span><strong>${opts.score}</strong></div>
      <div class="end-stat"><span>Rare Gems</span><strong>🌟 ${opts.rareGemsCollected} / ${opts.totalRareGems}</strong></div>
      <div class="end-stat"><span>Ice Gems</span><strong>💎 ${opts.gems} / ${opts.totalGems}</strong></div>
      <div class="end-stat"><span>Relic</span><strong>${opts.outfitUnlocked ? '👑 Claimed' : '🔮 Hidden'}</strong></div>
    `;
    this.endPrimaryBtn.textContent = 'REPLAY CAVERN';
    this.endSecondaryBtn.textContent = 'MAIN MENU';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.abyssVignetteEl.style.opacity = '0';
  }

  public showFrozenCanyonComplete(opts: {
    canyonNum: number;
    totalCanyonLevels: number;
    levelName: string;
    score: number;
    gems: number;
    totalGems: number;
    trickBonus: number;
    isFinalCanyon: boolean;
    bossDefeated?: boolean;
  }): void {
    this.endSecondaryAction = 'restart';
    this.endTitleEl.textContent = opts.bossDefeated
      ? '👑 Frost Elemental Shattered!'
      : opts.isFinalCanyon
        ? '⛰️ Frozen Canyon Master!'
        : `⛰️ Canyon ${opts.canyonNum} Clear!`;
    this.endBadgeEl.textContent = opts.bossDefeated
      ? '❄️ FROZEN CANYON CHAMPION!'
      : '🏔️ FROZEN CANYON CONQUERED!';
    this.endBadgeEl.classList.toggle('hidden', !opts.isFinalCanyon && !opts.bossDefeated);
    this.endSubEl.textContent = opts.bossDefeated
      ? 'You shattered the giant Frost Elemental and conquered the Frozen Canyon!'
      : opts.isFinalCanyon
        ? 'You mastered every deep chasm, rotating bridge & glacial barrier!'
        : opts.levelName;
    const trickHtml =
      opts.trickBonus > 0
        ? `<div class="end-stat"><span>Trick Bonus</span><strong>✨ +${opts.trickBonus}</strong></div>`
        : '';
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Score</span><strong>${opts.score}</strong></div>
      <div class="end-stat"><span>Gems</span><strong>💎 ${opts.gems} / ${opts.totalGems}</strong></div>
      <div class="end-stat"><span>Canyon</span><strong>${opts.canyonNum} / ${opts.totalCanyonLevels}</strong></div>
      ${trickHtml}
    `;
    this.endPrimaryBtn.textContent = opts.isFinalCanyon ? 'REPLAY CANYON 1' : 'NEXT CANYON LEVEL';
    this.endSecondaryBtn.textContent = 'REPLAY';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.abyssVignetteEl.style.opacity = '0';
  }

  public showTimeTrialComplete(opts: {
    levelNum: number;
    levelName: string;
    elapsedMs: number;
    prevBestMs: number | null;
    bestTimeMs: number;
    isNewBest: boolean;
    medal: TimeTrialMedal;
    targets: MedalTargets;
    gems: number;
    totalGems: number;
    isFinalLevel: boolean;
  }): void {
    this.endSecondaryAction = 'restart';
    this.endTitleEl.textContent = `⏱ Level ${opts.levelNum} Timed!`;
    this.endBadgeEl.textContent = '🏆 NEW BEST TIME!';
    this.endBadgeEl.classList.toggle('hidden', !opts.isNewBest);
    this.endSubEl.textContent = `${opts.levelName} • Gold ${formatCompactTimeMs(opts.targets.goldMs)} / Silver ${formatCompactTimeMs(opts.targets.silverMs)}`;

    const splitStr =
      opts.prevBestMs !== null
        ? formatSplitDeltaMs(opts.elapsedMs - opts.prevBestMs)
        : 'First Record!';

    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Run Time</span><strong>${formatTimeTrialMs(opts.elapsedMs)}</strong></div>
      <div class="end-stat"><span>Medal</span><strong>${getMedalIcon(opts.medal)} ${getMedalLabel(opts.medal)}</strong></div>
      <div class="end-stat"><span>Local Best</span><strong>${formatTimeTrialMs(opts.bestTimeMs)}</strong></div>
      <div class="end-stat"><span>Split vs Best</span><strong>${splitStr}</strong></div>
    `;
    this.endPrimaryBtn.textContent = opts.isFinalLevel ? 'RACE LEVEL 1' : 'NEXT LEVEL';
    this.endSecondaryBtn.textContent = 'RETRY (R)';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.abyssVignetteEl.style.opacity = '0';
  }

  public showDailyComplete(opts: {
    dateKey: string;
    seedCode: string;
    levelName: string;
    elapsedMs: number;
    bestTimeMs: number;
    isNewBest: boolean;
    streak: number;
    gems: number;
    totalGems: number;
    score: number;
  }): void {
    this.endSecondaryAction = 'menu';
    this.endTitleEl.textContent = 'Daily Puzzle Clear!';
    this.endBadgeEl.textContent = '🏆 NEW BEST TIME!';
    this.endBadgeEl.classList.toggle('hidden', !opts.isNewBest);
    this.endSubEl.textContent = `${opts.levelName} • ${opts.dateKey} (${opts.seedCode})`;
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Time</span><strong>${formatTimeMs(opts.elapsedMs)}</strong></div>
      <div class="end-stat"><span>Daily Streak</span><strong>🔥 ${opts.streak} ${opts.streak === 1 ? 'Day' : 'Days'}</strong></div>
      <div class="end-stat"><span>Best Today</span><strong>${formatTimeMs(opts.bestTimeMs)}</strong></div>
      <div class="end-stat"><span>Gems</span><strong>💎 ${opts.gems} / ${opts.totalGems}</strong></div>
    `;
    this.endPrimaryBtn.textContent = 'PLAY AGAIN';
    this.endSecondaryBtn.textContent = 'MAIN MENU';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
  }

  public showSnowboardComplete(opts: {
    finished: boolean;
    wipedOutByAvalanche: boolean;
    weatherLabel: string;
    gemsCollected: number;
    trickBonusScore: number;
    maxCombo: number;
    scoreEarned: number;
    totalScore: number;
    distanceTraveled: number;
    totalDistance: number;
    hasNextCampaignLevel: boolean;
    nextLevelNum: number;
  }): void {
    this.endSecondaryAction = opts.hasNextCampaignLevel ? 'restart' : 'menu';
    this.endBadgeEl.classList.add('hidden');
    this.endTitleEl.textContent = opts.finished
      ? 'Avalanche Outrun!'
      : opts.wipedOutByAvalanche
        ? 'Buried by Avalanche!'
        : 'Wipeout — Gems Banked!';
    this.endSubEl.textContent = opts.finished
      ? `Conquered ${opts.weatherLabel} with blazing style!`
      : opts.wipedOutByAvalanche
        ? `The snow wall caught up in ${opts.weatherLabel} — try carving cleaner & hitting boosts!`
        : `You kept every gem & trick bonus from ${opts.weatherLabel}!`;
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Bonus Gems</span><strong>💎 ${opts.gemsCollected}</strong></div>
      <div class="end-stat"><span>Trick Bonus</span><strong>✨ +${opts.trickBonusScore}${opts.maxCombo >= 2 ? ` (${opts.maxCombo}x)` : ''}</strong></div>
      <div class="end-stat"><span>Distance</span><strong>${Math.round(opts.distanceTraveled)}m / ${opts.totalDistance}m</strong></div>
      <div class="end-stat"><span>Run Score</span><strong>+${opts.scoreEarned}</strong></div>
    `;
    this.endPrimaryBtn.textContent = opts.hasNextCampaignLevel
      ? `CONTINUE TO LEVEL ${opts.nextLevelNum}`
      : 'RIDE NEXT WEATHER';
    this.endSecondaryBtn.textContent = opts.hasNextCampaignLevel ? 'REPLAY DESCENT' : 'MAIN MENU';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.bonusIntroBanner.classList.add('hidden');
    this.avalancheVignetteEl.classList.add('hidden');
    this.trickPopupEl.classList.add('hidden');
  }

  public showEndlessBlizzardComplete(opts: {
    sector: number;
    ringsCleared: number;
    distanceMeters: number;
    blocksSmashed: number;
    score: number;
    bestScore: number;
    bestRings: number;
    bestDistance: number;
    isNewBest: boolean;
    reason: string;
  }): void {
    this.endSecondaryAction = 'menu';
    this.endTitleEl.textContent = '❄️ Swallowed by the Blizzard!';
    this.endBadgeEl.textContent = '🏆 NEW BLIZZARD SURVIVAL RECORD!';
    this.endBadgeEl.classList.toggle('hidden', !opts.isNewBest);
    this.endSubEl.textContent = `${opts.reason} • Local Best: ${opts.bestRings} Rings • ${opts.bestDistance}m • ${opts.bestScore} pts`;
    this.endStatsEl.innerHTML = `
      <div class="end-stat"><span>Rings Cleared</span><strong>🌀 ${opts.ringsCleared}</strong></div>
      <div class="end-stat"><span>Distance</span><strong>❄️ ${opts.distanceMeters}m</strong></div>
      <div class="end-stat"><span>Final Score</span><strong>★ ${opts.score}</strong></div>
      <div class="end-stat"><span>Ice Smashed</span><strong>🐺 ${opts.blocksSmashed}</strong></div>
    `;
    this.endPrimaryBtn.textContent = '❄️ SURVIVE AGAIN (R)';
    this.endSecondaryBtn.textContent = 'MAIN MENU';
    this.setEndRewardAdState(true, false, false);
    this.endModal.classList.remove('hidden');
    this.touchControls.classList.add('hidden');
    this.abyssVignetteEl.style.opacity = '0';
    this.syncFrostFrameMode();
  }

  public updateHud(state: GameStateSnapshot, levelName: string): void {
    if (state.mode === 'snowboard') {
      this.bossBarEl.classList.add('hidden');
      const sb = state.snowboard;
      const weatherIcon =
        sb.weather === 'twilight_sunset'
          ? '🌅'
          : sb.weather === 'blinding_blizzard'
            ? '🌨️'
            : '☀️';
      this.levelBadgeEl.textContent = `${weatherIcon} ${sb.weatherLabel}`;
      this.levelNameEl.textContent = 'Avalanche Chase';
      const pct = Math.min(
        100,
        Math.max(0, ((sb.totalDistance - sb.distanceRemaining) / Math.max(1, sb.totalDistance)) * 100)
      );
      this.sbProgressFillEl.style.width = `${pct.toFixed(1)}%`;
      this.sbDistEl.textContent = `${Math.ceil(sb.distanceRemaining)}m`;

      const avPct = Math.min(100, Math.max(0, (sb.avalancheDistance / 46) * 100));
      this.sbAvalancheFillEl.style.width = `${avPct.toFixed(1)}%`;
      this.sbAvalancheDistEl.textContent = `${Math.ceil(sb.avalancheDistance)}m`;
      const isDanger = sb.avalancheDistance < 12;
      const isWarn = !isDanger && sb.avalancheDistance < 20;
      this.sbAvalanchePillEl.classList.toggle('danger', isDanger);
      this.sbAvalanchePillEl.classList.toggle('warn', isWarn);

      this.avalancheVignetteEl.style.opacity = (sb.avalancheDanger * 0.92).toFixed(2);
      this.avalancheVignetteEl.classList.toggle('critical', isDanger);

      const full = '❤️'.repeat(Math.max(0, sb.hearts));
      const empty = '🖤'.repeat(Math.max(0, sb.maxHearts - sb.hearts));
      this.sbHeartsEl.textContent = full + empty;
      this.sbGemsEl.textContent = String(sb.gemsCollected);

      const hasCombo = sb.comboCount > 0 && sb.comboTimer > 0;
      this.sbComboPillEl.classList.toggle('active', hasCombo);
      this.sbComboMultEl.textContent = hasCombo ? `🔥 ${sb.comboMultiplier}x` : '1x';
      this.sbComboTimerWrapEl.classList.toggle('hidden', !hasCombo);
      if (hasCombo) {
        const timerPct = Math.min(100, Math.max(0, (sb.comboTimer / Math.max(0.1, sb.comboMaxTimer)) * 100));
        this.sbComboTimerFillEl.style.width = `${timerPct.toFixed(1)}%`;
      }
      this.sbTrickBonusEl.textContent = `+${sb.trickBonusScore}`;

      const badges: string[] = [];
      if (isDanger) {
        badges.push('<span class="pu-badge" style="background:rgba(218,36,64,0.94);border:1.5px solid #ff9aa8;color:#fff;">⚠️ AVALANCHE CLOSING!</span>');
      }
      if (sb.boostRemaining > 0.05) {
        badges.push(`<span class="pu-badge pu-speed">⚡ Ramp Boost ${sb.boostRemaining.toFixed(1)}s</span>`);
      }
      if (sb.airborne) {
        badges.push('<span class="pu-badge pu-shield">❄️ Airborne!</span>');
      }
      this.powerUpBarEl.innerHTML = badges.join('');
      return;
    }

    // Update Dynamic Day-Night Sky Phase pill & Husky Companion button state
    this.skyPillEl.textContent = `${state.dayNight.icon} ${state.dayNight.label}`;
    this.huskyBtnHud.classList.toggle('riding', state.husky.riding);
    this.huskyBtnHud.textContent = state.husky.riding ? '🐺 Riding!' : '🐺 Husky';

    if (state.isEndlessBlizzard) {
      const eb = state.endlessBlizzard;
      this.levelBadgeEl.textContent = `❄️ SECTOR ${eb.sector}`;
      this.levelNameEl.textContent = 'Endless Blizzard';
      this.blizzardRingsEl.textContent = String(eb.ringsCleared);
      this.blizzardDistEl.textContent = `${eb.distanceMeters}m`;
      this.blizzardBestEl.textContent =
        eb.bestRings > 0 ? `BEST ${eb.bestRings}R • ${eb.bestScore}` : 'BEST --';
      this.blizzardPillEl.classList.toggle('danger', eb.collapseDanger > 0.58);
    } else if (state.isTimeAttack) {
      const ta = state.timeAttack;
      this.levelBadgeEl.textContent = `⚡ STAGE ${ta.stage}`;
      this.levelNameEl.textContent = 'Crystal Rush';
      const pct = Math.min(100, Math.max(0, (ta.timeRemaining / Math.max(1, ta.maxTime)) * 100));
      this.taClockEl.textContent = `${ta.timeRemaining.toFixed(1)}s`;
      this.taBarFillEl.style.width = `${pct.toFixed(1)}%`;
      const isLow = ta.timeRemaining <= 6.0;
      const isWarn = !isLow && ta.timeRemaining <= 12.0;
      this.taPillEl.classList.toggle('low', isLow);
      this.taPillEl.classList.toggle('warn', isWarn);

      // Dim & shrink the crystal icon as time fades
      const crystalAlpha = Math.max(0.32, Math.min(1, 0.35 + (pct / 100) * 0.65));
      const crystalScale = 0.8 + (pct / 100) * 0.25;
      this.taCrystalWrapEl.style.opacity = crystalAlpha.toFixed(2);
      this.taCrystalWrapEl.style.transform = `scale(${crystalScale.toFixed(2)})`;

      this.taBestEl.textContent =
        ta.bestScore > 0 ? `BEST ${ta.bestStages}S • ${ta.bestScore}` : 'BEST --';

      if (isLow && ta.timeRemaining > 0) {
        const urgency = Math.min(1, (6.0 - ta.timeRemaining) / 5.5);
        this.taLowVignetteEl.style.opacity = (0.28 + urgency * 0.65).toFixed(2);
        this.taLowVignetteEl.classList.add('active');
      } else {
        this.taLowVignetteEl.style.opacity = '0';
        this.taLowVignetteEl.classList.remove('active');
      }
    } else if (state.isFrozenCanyon) {
      this.levelBadgeEl.textContent = `⛰️ CANYON ${state.frozenCanyonIndex + 1}/${FROZEN_CANYON_LEVELS.length}`;
      this.levelNameEl.textContent = levelName;
    } else if (state.isSecretCaveLevel) {
      this.levelBadgeEl.textContent = '🔮 SECRET CAVE';
      this.levelNameEl.textContent = levelName;
    } else if (state.isTimeTrial) {
      const tt = state.timeTrial;
      this.levelBadgeEl.textContent = `⏱ TT ${state.level}/${state.totalLevels}`;
      this.levelNameEl.textContent = levelName;
      this.ttClockEl.textContent = formatTimeTrialMs(tt.elapsedMs);

      const deltaMs = tt.splitDeltaMs;
      if (deltaMs !== null) {
        const ahead = deltaMs <= 0;
        this.ttDeltaEl.textContent = `${getMedalIcon(tt.currentMedal)} ${formatSplitDeltaMs(deltaMs)}`;
        this.ttDeltaEl.classList.toggle('ahead', ahead);
        this.ttDeltaEl.classList.toggle('behind', !ahead);
      } else {
        this.ttDeltaEl.textContent = `${getMedalIcon(tt.currentMedal)} ${getMedalLabel(tt.currentMedal)}`;
        this.ttDeltaEl.classList.remove('ahead', 'behind');
      }

      if (tt.bestTimeMs !== null) {
        this.ttTargetEl.textContent = `BEST ${formatTimeTrialMs(tt.bestTimeMs)}`;
      } else {
        this.ttTargetEl.textContent = `🥇 ${formatCompactTimeMs(tt.goldMs)}`;
      }
    } else if (state.isDailyPuzzle) {
      this.levelBadgeEl.textContent = `DAILY ${state.daily.seedCode}`;
      this.levelNameEl.textContent = `${levelName} • ${state.daily.dateKey}`;
      this.dailyTimerEl.textContent = `${state.daily.elapsedSec.toFixed(1)}s`;
    } else {
      this.levelBadgeEl.textContent = state.isCustomLevel ? 'CUSTOM' : `LVL ${state.level}/${state.totalLevels}`;
      this.levelNameEl.textContent = levelName;
    }

    this.scoreEl.textContent = String(state.score);
    this.gemsEl.textContent = `${state.gemsCollected}/${state.totalGems}`;

    // Maze trick combo pill
    const tr = state.tricks;
    const showMazeCombo = tr.comboCount > 0 || tr.trickBonusScore > 0;
    this.mazeComboPillEl.classList.toggle('hidden', !showMazeCombo);
    if (showMazeCombo) {
      const hasActive = tr.comboCount > 0 && tr.comboTimer > 0;
      this.mazeComboPillEl.classList.toggle('active', hasActive);
      this.mazeComboMultEl.textContent = hasActive ? `🔥 ${tr.comboMultiplier}x` : '1x';
      this.mazeComboTimerWrapEl.classList.toggle('hidden', !hasActive);
      if (hasActive) {
        const timerPct = Math.min(100, Math.max(0, (tr.comboTimer / Math.max(0.1, tr.comboMaxTimer)) * 100));
        this.mazeComboTimerFillEl.style.width = `${timerPct.toFixed(1)}%`;
      }
      this.mazeTrickBonusEl.textContent = `+${tr.trickBonusScore}`;
    }

    this.touchJumpBtn.classList.toggle('trick-ready', tr.canTrick);

    const badges: string[] = [];
    if (state.husky.riding) {
      badges.push('<span class="pu-badge pu-husky">🐺 Husky Ride • Ice Smash!</span>');
    }
    if (state.isEndlessBlizzard && state.endlessBlizzard.collapseDanger > 0.55) {
      badges.push('<span class="pu-badge" style="background:rgba(218,36,64,0.94);border:1.5px solid #ff9aa8;color:#fff;">⚠️ RING COLLAPSING!</span>');
    }
    if (state.totalSwitches > 0) {
      badges.push(
        `<span class="pu-badge pu-shield">🔷 Switches ${state.switchesActivated}/${state.totalSwitches}</span>`
      );
    }
    if (state.isDailyPuzzle && state.daily.streak > 0) {
      badges.push(`<span class="pu-badge pu-speed">🔥 ${state.daily.streak}d Streak</span>`);
    }
    if (tr.airborne) {
      badges.push('<span class="pu-badge pu-shield">✨ AIRBORNE — PRESS SPACE!</span>');
    }
    if (state.hasShield) {
      badges.push('<span class="pu-badge pu-shield">🛡️ Ice Shield</span>');
    }
    if (state.speedBoostRemaining > 0.05) {
      badges.push(`<span class="pu-badge pu-speed">⚡ Boost ${state.speedBoostRemaining.toFixed(1)}s</span>`);
    }
    this.powerUpBarEl.innerHTML = badges.join('');

    // Frozen Canyon Frost Elemental Boss HP & Phase HUD Bar
    const boss = state.boss;
    const showBossBar = boss.active && !state.victoryAnim.active;
    this.bossBarEl.classList.toggle('hidden', !showBossBar);
    this.toastEl.classList.toggle('below-boss', showBossBar);
    if (showBossBar) {
      this.bossBarEl.classList.toggle('enraged', !boss.defeated && boss.phase === 3);
      this.bossBarEl.classList.toggle('defeated', boss.defeated);
      this.bossNameEl.textContent = boss.defeated ? '✨ PORTAL UNLOCKED!' : `❄️ ${boss.name}`;
      this.bossPhaseEl.textContent = boss.defeated
        ? 'DEFEATED'
        : boss.phase === 3
          ? 'PHASE 3 • ENRAGED'
          : `PHASE ${boss.phase}`;
      const segs = this.bossHpTrackEl.querySelectorAll<HTMLElement>('.boss-hp-seg');
      segs.forEach((seg, i) => {
        seg.classList.toggle('broken', i >= boss.hp);
      });
      this.bossTipEl.textContent = boss.defeated
        ? 'Slide into the central Exit Portal to celebrate!'
        : `Hit ${boss.nodesRemaining} Glowing Crystal Pillar${boss.nodesRemaining === 1 ? '' : 's'} • Dodge Ice Boulders!`;
    }
  }

  public showToast(msg: string): void {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove('hidden');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add('hidden');
      this.toastTimer = null;
    }, 1800);
  }
}
