import { HatId, ScarfId, TrailId, WardrobeSave } from './wardrobe';

export type PowerUpType = 'shield' | 'speed' | 'husky';

export type DayNightPhase = 'dawn' | 'day' | 'twilight' | 'night';

export type TrickKind = 'spin360' | 'backflip' | 'frontflip' | 'barrel_roll';

export type EmoteKind = 'slide' | 'flip' | 'squawk';

export type VictoryAnimStyle = 'hop_spin' | 'wing_dance' | 'slide_twirl';

export interface BossCrystalNodeDef {
  id: string;
  radius: number;
  angleDeg: number;
  color: 'cyan' | 'gold' | 'emerald';
}

export interface BossEncounterDef {
  name: string;
  maxHp: number;
  boulderIntervalSec: number;
  boulderSpeed: number;
  nodes: BossCrystalNodeDef[];
}

export interface RingGap {
  /** Center angle of the opening in degrees (maze-local, 0 = right, 90 = down, -90 = up) */
  centerDeg: number;
  /** Total angular width of the opening in degrees */
  widthDeg: number;
}

export interface RingDef {
  /** Radius in canonical maze units (max 300) */
  radius: number;
  /** Openings cut out of this ring; empty means a solid 360-degree outer wall */
  gaps: RingGap[];
}

export interface RadialWallDef {
  /** Angle in degrees (maze-local) */
  angleDeg: number;
  /** Inner radius in canonical maze units */
  rInner: number;
  /** Outer radius in canonical maze units */
  rOuter: number;
}

export interface PolarPoint {
  radius: number;
  angleDeg: number;
}

export interface AbyssHoleDef {
  radius: number;
  angleDeg: number;
  /** Hole radius in canonical maze units (default 18) */
  holeRadius: number;
}

export interface IceRampDef {
  radius: number;
  angleDeg: number;
  /** Optional vertical launch power multiplier (default 1.0) */
  boostPower?: number;
}

export interface SpikeHazardDef {
  radius: number;
  angleDeg: number;
  /** Optional oscillation arc in degrees along the ring (default 14 deg) */
  moveArcDeg?: number;
  /** Optional oscillation angular speed in rad/s (default 1.8) */
  speed?: number;
}

export interface GemDef {
  radius: number;
  angleDeg: number;
}

export interface PowerUpDef {
  radius: number;
  angleDeg: number;
  type: PowerUpType;
}

export interface CaveOutfitReward {
  category: 'hat' | 'scarf' | 'trail';
  itemId: string;
  label: string;
}

export interface RareGemDef {
  /** Radial offset inside the secret cave (typically 332..354) */
  radius: number;
  /** Angular offset in degrees relative to the cave's center angleDeg */
  angleOffsetDeg: number;
  /** Bonus gem value (e.g. 5 or 10) */
  value: number;
}

export interface SecretCaveDef {
  /** Center angle of the cave alcove on the outer ring (degrees, maze-local) */
  angleDeg: number;
  /** Angular width of the cave opening and alcove (degrees, default 23) */
  widthDeg?: number;
  /** Outer back-wall radius of the cave pocket (default 372) */
  outerRadius?: number;
  /** Rare golden/prismatic gems hidden inside this cave */
  rareGems: RareGemDef[];
  /** Optional cave-exclusive penguin outfit relic unlocked upon collection */
  outfitReward?: CaveOutfitReward;
}

export interface CrystalSwitchDef {
  id: string;
  radius: number;
  angleDeg: number;
  color: 'emerald' | 'violet' | 'gold';
}

export interface SwitchGateDef {
  switchId: string;
  kind: 'arc' | 'radial';
  /** For arc gates */
  radius?: number;
  centerDeg?: number;
  widthDeg?: number;
  /** For radial gates */
  angleDeg?: number;
  rInner?: number;
  rOuter?: number;
  color: 'emerald' | 'violet' | 'gold';
}

export interface TimedBarrierDef {
  kind: 'arc' | 'radial';
  radius?: number;
  centerDeg?: number;
  widthDeg?: number;
  angleDeg?: number;
  rInner?: number;
  rOuter?: number;
  /** Full open+closed cycle duration in seconds */
  periodSec: number;
  /** Fraction of each cycle spent open (0..1) */
  openFraction: number;
  /** Optional phase offset in seconds */
  phaseOffsetSec?: number;
}

export interface TimeCrystalDef {
  radius: number;
  angleDeg: number;
  /** Bonus seconds added to the fading crystal timer */
  bonusSec: number;
}

export interface CanyonChasmDef {
  /** Inner radius of the deep chasm arc in canonical maze units */
  rInner: number;
  /** Outer radius of the deep chasm arc in canonical maze units */
  rOuter: number;
  /** Center angle of the chasm opening in degrees (maze-local) */
  centerDeg: number;
  /** Angular width of the chasm in degrees */
  widthDeg: number;
}

export interface RotatingPlatformDef {
  /** Radial center of the rotating ice bridge platform */
  radius: number;
  /** Half-width in canonical radial units (default 34) */
  radialHalfWidth?: number;
  /** Angular span of the platform bridge in degrees (default 34) */
  widthDeg?: number;
  /** Starting angle in degrees (maze-local) */
  initialAngleDeg: number;
  /** Continuous rotation speed in radians/sec (positive = CCW, negative = CW) */
  angularSpeedRad: number;
  /** Optional oscillation half-arc in degrees for sliding narrow bridges across chasms */
  oscillateArcDeg?: number;
  /** Optional oscillation frequency in rad/s (default 1.25) */
  oscillateSpeed?: number;
  /** Optional oscillation phase offset in radians */
  phaseOffsetRad?: number;
  /** True for sleek narrow moving bridge styling */
  isNarrow?: boolean;
}

export interface WindGustZoneDef {
  /** Inner radius of the wind gust zone in canonical maze units */
  rInner: number;
  /** Outer radius of the wind gust zone in canonical maze units */
  rOuter: number;
  /** Center angle of the wind gust zone in degrees (maze-local) */
  centerDeg: number;
  /** Angular width of the wind gust zone in degrees */
  widthDeg: number;
  /** Direction of the wind force in maze-local degrees */
  pushAngleDeg: number;
  /** Peak wind acceleration in canonical units / s^2 (e.g. 260..360) */
  force: number;
  /** Full gust + calm cycle period in seconds */
  periodSec: number;
  /** Fraction of each cycle spent actively gusting (0..1) */
  activeFraction: number;
  /** Optional phase offset in seconds */
  phaseOffsetSec?: number;
}

export interface MovableBarrierDef {
  /** Inner radius of the glacial barrier block */
  rInner: number;
  /** Outer radius of the glacial barrier block */
  rOuter: number;
  /** Starting angle in degrees (maze-local) */
  startAngleDeg: number;
  /** Minimum track angle in degrees */
  minAngleDeg: number;
  /** Maximum track angle in degrees */
  maxAngleDeg: number;
  /** Optional crystal switch id that slides this barrier open automatically */
  triggerSwitchId?: string;
}

export interface BreakableIceBlockDef {
  kind: 'radial';
  /** Angle in degrees (maze-local) */
  angleDeg: number;
  /** Inner radius in canonical maze units */
  rInner: number;
  /** Outer radius in canonical maze units */
  rOuter: number;
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  chapter?: string;
  /** Radii of concentric walls (from innermost to outermost = 300) */
  rings: RingDef[];
  /** Radial divider walls connecting consecutive rings */
  radials: RadialWallDef[];
  /** Starting polar position of the penguin */
  start: PolarPoint;
  /** Exit portal polar position (usually { radius: 0, angleDeg: 0 }) */
  portal: PolarPoint;
  /** Dangerous dark abyss holes */
  holes: AbyssHoleDef[];
  /** Optional crystalline ice launch ramps for aerial tricks */
  ramps?: IceRampDef[];
  /** Optional moving/pulsing crystal spike hazards */
  spikes?: SpikeHazardDef[];
  /** Optional bonus ice star gems */
  gems: GemDef[];
  /** Optional collectible power-ups (Ice Shield, Speed Boost, Husky Companion) */
  powerUps?: PowerUpDef[];
  /** Optional breakable glacial ice blocks smashable while riding the Husky companion */
  breakableBlocks?: BreakableIceBlockDef[];
  /** Optional secret bonus ice caves hidden behind movable glacial walls */
  secretCaves?: SecretCaveDef[];
  /** Optional pressure-plate crystal switches */
  crystalSwitches?: CrystalSwitchDef[];
  /** Optional crystal gates unlocked by switches */
  switchGates?: SwitchGateDef[];
  /** Optional rhythmic timed crystal barriers */
  timedBarriers?: TimedBarrierDef[];
  /** Optional time-crystal checkpoints (used in Ice Slide Time Attack) */
  timeCrystals?: TimeCrystalDef[];
  /** Optional Frozen Canyon deep chasms */
  chasms?: CanyonChasmDef[];
  /** Optional Frozen Canyon rotating or oscillating narrow ice bridge platforms */
  rotatingPlatforms?: RotatingPlatformDef[];
  /** Optional Frozen Canyon movable/pushable glacial barriers */
  movableBarriers?: MovableBarrierDef[];
  /** Optional Frozen Canyon periodic directional wind gust zones */
  windGusts?: WindGustZoneDef[];
  /** True for the dedicated Secret Bonus Ice Cave level with full aurora canopy */
  isSecretCaveLevel?: boolean;
  /** True for Frozen Canyon chapter levels */
  isFrozenCanyon?: boolean;
  /** Optional Frost Elemental Boss encounter at the central exit portal */
  boss?: BossEncounterDef;
  /** Initial rotation of the maze in degrees */
  initialAngleDeg: number;
}

export interface ArcSegment {
  radius: number;
  startRad: number;
  endRad: number;
}

export interface RadialSegment {
  angleRad: number;
  rInner: number;
  rOuter: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CompiledPowerUp {
  x: number;
  y: number;
  type: PowerUpType;
  collected: boolean;
}

export interface CompiledRamp {
  x: number;
  y: number;
  angleRad: number;
  boostPower: number;
  cooldown: number;
}

export interface CompiledSpike {
  baseRadius: number;
  baseAngleRad: number;
  moveArcRad: number;
  speed: number;
  phase: number;
  x: number;
  y: number;
  r: number;
}

export interface CompiledRareGem {
  x: number;
  y: number;
  value: number;
  collected: boolean;
}

export interface CompiledOutfitRelic {
  x: number;
  y: number;
  category: 'hat' | 'scarf' | 'trail';
  itemId: string;
  label: string;
  collected: boolean;
}

export interface CompiledSecretCave {
  angleRad: number;
  startRad: number;
  endRad: number;
  innerRadius: number;
  outerRadius: number;
  /** Gate center in local maze coordinates */
  gateX: number;
  gateY: number;
  /** Movable glacial wall arc segment (active while !opened) */
  gateArc: ArcSegment;
  /** Whether the movable glacial wall has been opened */
  opened: boolean;
  /** 0..1 animation progress for sliding/shattering open */
  openAnim: number;
  /** Accumulated proximity linger time near the glacial wall */
  lingerTimer: number;
  /** Rare high-value gems inside the cave */
  rareGems: CompiledRareGem[];
  /** Optional cave-exclusive outfit relic */
  outfitRelic: CompiledOutfitRelic | null;
}

export interface CompiledCrystalSwitch {
  id: string;
  x: number;
  y: number;
  color: 'emerald' | 'violet' | 'gold';
  activated: boolean;
}

export interface CompiledSwitchGate {
  switchId: string;
  kind: 'arc' | 'radial';
  arc?: ArcSegment;
  radial?: RadialSegment;
  color: 'emerald' | 'violet' | 'gold';
  opened: boolean;
  openAnim: number;
}

export interface CompiledTimedBarrier {
  kind: 'arc' | 'radial';
  arc?: ArcSegment;
  radial?: RadialSegment;
  periodSec: number;
  openFraction: number;
  phaseOffsetSec: number;
  /** True when currently phased open and passable */
  isOpen: boolean;
  /** 0 = fully closed/solid, 1 = fully open */
  openAmount: number;
  /** True shortly before closing to warn the player */
  warningClose: boolean;
}

export interface CompiledTimeCrystal {
  x: number;
  y: number;
  bonusSec: number;
  collected: boolean;
}

export interface CompiledChasm {
  rInner: number;
  rOuter: number;
  startRad: number;
  endRad: number;
  centerRad: number;
  spanRad: number;
}

export interface CompiledRotatingPlatform {
  radius: number;
  radialHalfWidth: number;
  widthRad: number;
  baseAngleRad: number;
  angleRad: number;
  angularSpeedRad: number;
  /** Non-zero for oscillating narrow moving bridges */
  oscillateArcRad: number;
  oscillateSpeed: number;
  phaseOffsetRad: number;
  /** Instantaneous angular velocity in rad/s for carrying the penguin smoothly */
  currentAngularVel: number;
  isNarrow: boolean;
}

export interface CompiledWindGustZone {
  rInner: number;
  rOuter: number;
  startRad: number;
  endRad: number;
  centerRad: number;
  spanRad: number;
  pushAngleRad: number;
  pushDirX: number;
  pushDirY: number;
  force: number;
  periodSec: number;
  activeFraction: number;
  phaseOffsetSec: number;
  /** Live 0..1 smooth gust strength updated every physics step */
  gustStrength: number;
  /** True briefly before the gust kicks in to telegraph wind direction */
  telegraphing: boolean;
}

export interface CompiledMovableBarrier {
  rInner: number;
  rOuter: number;
  minAngleRad: number;
  maxAngleRad: number;
  angleRad: number;
  angularVel: number;
  triggerSwitchId?: string;
  triggeredOpen: boolean;
  /** Live radial endpoints updated every physics step */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CompiledBossNode {
  id: string;
  x: number;
  y: number;
  color: 'cyan' | 'gold' | 'emerald';
  activated: boolean;
  /** Remaining duration of the frost-lightning beam shooting into the boss */
  beamTimer: number;
}

export interface CompiledIceBoulder {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  age: number;
  maxAge: number;
  spin: number;
}

export interface CompiledBossTelegraph {
  angleRad: number;
  timer: number;
  duration: number;
}

export interface CompiledBossState {
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  defeated: boolean;
  staggerTimer: number;
  throwAnimTimer: number;
  attackCooldown: number;
  facingRad: number;
  boulderIntervalSec: number;
  boulderSpeed: number;
  nodes: CompiledBossNode[];
  telegraphs: CompiledBossTelegraph[];
  boulders: CompiledIceBoulder[];
  nextBoulderId: number;
}

export interface CompiledBreakableBlock {
  angleRad: number;
  rInner: number;
  rOuter: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx: number;
  cy: number;
  broken: boolean;
}

export interface CompiledLevel {
  def: LevelDef;
  arcs: ArcSegment[];
  radials: RadialSegment[];
  holes: { x: number; y: number; r: number }[];
  ramps: CompiledRamp[];
  spikes: CompiledSpike[];
  gems: { x: number; y: number; collected: boolean }[];
  powerUps: CompiledPowerUp[];
  breakableBlocks: CompiledBreakableBlock[];
  secretCaves: CompiledSecretCave[];
  crystalSwitches: CompiledCrystalSwitch[];
  switchGates: CompiledSwitchGate[];
  timedBarriers: CompiledTimedBarrier[];
  timeCrystals: CompiledTimeCrystal[];
  chasms: CompiledChasm[];
  rotatingPlatforms: CompiledRotatingPlatform[];
  movableBarriers: CompiledMovableBarrier[];
  windGusts: CompiledWindGustZone[];
  boss: CompiledBossState | null;
  startLocal: { x: number; y: number };
  portalLocal: { x: number; y: number };
}

export type EditorTool = 'wall' | 'hole' | 'ramp' | 'spike' | 'gem' | 'shield' | 'speed' | 'start';

export interface CustomMazeGrid {
  /** 3 inner rings (radii 84, 156, 228) x 12 angular segments (30 deg each). true = solid wall */
  ringWalls: boolean[][];
  /** 3 lanes (inner, mid, outer) x 12 radial spokes (every 30 deg). true = radial wall */
  radialWalls: boolean[][];
  holes: { lane: number; sector: number }[];
  ramps: { lane: number; sector: number }[];
  spikes: { lane: number; sector: number }[];
  gems: { lane: number; sector: number }[];
  powerUps: { lane: number; sector: number; type: PowerUpType }[];
  start: { lane: number; sector: number };
}

export interface DailyPuzzleSave {
  lastCompletedDate: string | null;
  streak: number;
  bestStreak: number;
  completedDatesCount: number;
  bestTimesByDate: Record<string, number>;
}

export interface TimeAttackSave {
  bestScore: number;
  bestStages: number;
  bestTimeMs: number;
  stageBestMs: Record<string, number>;
}

export interface EndlessBlizzardSave {
  bestScore: number;
  bestRings: number;
  bestDistance: number;
}

export type TimeTrialMedal = 'gold' | 'silver' | 'bronze' | 'none';

export type GraphicsQuality = 'ultra' | 'high' | 'balanced';

export type CameraMode = 'topdown' | 'cinematic';

export type PhotoFilterId = 'normal' | 'aurora_glow' | 'crisp_frost' | 'vintage_polaroid' | 'twilight_noir';

export interface FishingSave {
  totalCaught: number;
  rareCaught: number;
  legendaryCaught: number;
  caughtSpecies: string[];
  biggestWeightKg: number;
}

export interface SaveData {
  schemaVersion: number;
  bestScore: number;
  highestLevelUnlocked: number;
  muted: boolean;
  graphicsQuality?: GraphicsQuality;
  cameraMode?: CameraMode;
  gemBalance: number;
  wardrobe: WardrobeSave;
  customMaze: CustomMazeGrid | null;
  daily: DailyPuzzleSave;
  /** Local best Time Trial completion times in milliseconds, keyed by level id ("1".."55") */
  timeTrialBestMs: Record<string, number>;
  /** Local speedrun bests for Ice Slide Time Attack mode */
  timeAttackBest?: TimeAttackSave;
  /** Local survival bests for Endless Blizzard mode */
  endlessBlizzardBest?: EndlessBlizzardSave;
  /** Cleared Frozen Canyon level IDs (57..61) */
  frozenCanyonCleared?: number[];
  /** Cozy Ice Fishing hub progress */
  fishing?: FishingSave;
}

export type ScreenState = 'title' | 'playing' | 'editor' | 'gameover';
export type GameMode =
  | 'campaign'
  | 'frozen_canyon'
  | 'time_trial'
  | 'time_attack'
  | 'endless_blizzard'
  | 'secret_cave'
  | 'daily'
  | 'custom'
  | 'snowboard'
  | 'fishing'
  | 'editor';

export type SnowboardWeather = 'alpine_day' | 'twilight_sunset' | 'blinding_blizzard';

export interface DayNightSnapshot {
  phase: DayNightPhase;
  label: string;
  icon: string;
  cyclePos: number;
  auroraStrength: number;
  starStrength: number;
}

export interface HuskySnapshot {
  riding: boolean;
  blocksSmashed: number;
  remainingBreakableBlocks: number;
}

export interface EndlessBlizzardSnapshot {
  active: boolean;
  sector: number;
  ringsCleared: number;
  distanceMeters: number;
  collapseRadius: number;
  collapseDanger: number;
  blizzardIntensity: number;
  bestScore: number;
  bestRings: number;
  bestDistance: number;
}

export interface SnowboardSnapshot {
  active: boolean;
  weather: SnowboardWeather;
  weatherLabel: string;
  distanceRemaining: number;
  totalDistance: number;
  speed: number;
  gemsCollected: number;
  hearts: number;
  maxHearts: number;
  airborne: boolean;
  boostRemaining: number;
  playerX: number;
  playerY: number;
  avalancheDistance: number;
  avalancheDanger: number;
  wipedOutByAvalanche: boolean;
  comboCount: number;
  comboMultiplier: number;
  comboTimer: number;
  comboMaxTimer: number;
  trickBonusScore: number;
  tricksLanded: number;
  maxCombo: number;
}

export interface MazeTrickSnapshot {
  airborne: boolean;
  height: number;
  canTrick: boolean;
  activeTrick: TrickKind | null;
  comboCount: number;
  comboMultiplier: number;
  comboTimer: number;
  comboMaxTimer: number;
  trickBonusScore: number;
  tricksLanded: number;
}

export interface DailySnapshot {
  dateKey: string;
  seedCode: string;
  elapsedSec: number;
  completedToday: boolean;
  bestTimeMs: number | null;
  streak: number;
  bestStreak: number;
}

export interface TimeTrialSnapshot {
  active: boolean;
  elapsedMs: number;
  bestTimeMs: number | null;
  goldMs: number;
  silverMs: number;
  bronzeMs: number;
  currentMedal: TimeTrialMedal;
  splitDeltaMs: number | null;
}

export interface TimeAttackSnapshot {
  active: boolean;
  stage: number;
  timeRemaining: number;
  maxTime: number;
  totalElapsedMs: number;
  stagesCleared: number;
  checkpointsHit: number;
  bestScore: number;
  bestStages: number;
  bestTimeMs: number;
  isLowTime: boolean;
}

export interface WardrobeSnapshot {
  gemBalance: number;
  equippedHat: HatId;
  equippedScarf: ScarfId;
  equippedTrail: TrailId;
  unlockedCount: number;
}

export interface BossSnapshot {
  active: boolean;
  name: string;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  defeated: boolean;
  portalLocked: boolean;
  activeBoulders: number;
  nodesRemaining: number;
}

export interface VictoryAnimSnapshot {
  active: boolean;
  style: VictoryAnimStyle | null;
  confettiActive: boolean;
}

export interface FishingSnapshot {
  active: boolean;
  phase: 'ready' | 'casting' | 'waiting' | 'reeling' | 'caught' | 'escaped';
  totalCaught: number;
  rareCaught: number;
  legendaryCaught: number;
  speciesCount: number;
  sessionCatches: number;
  sessionGems: number;
  activeFishName: string | null;
  activeFishRarity: string | null;
  hitsLanded: number;
  hitsRequired: number;
  markerPos: number;
  sweetSpotCenter: number;
  sweetSpotWidth: number;
}

export interface PhotoModeSnapshot {
  active: boolean;
  filter: PhotoFilterId;
  uiHidden: boolean;
  photosTaken: number;
}

export interface GameStateSnapshot {
  screen: ScreenState;
  mode: GameMode;
  score: number;
  lives: number;
  level: number;
  totalLevels: number;
  gemsCollected: number;
  totalGems: number;
  falls: number;
  mazeAngle: number;
  hasShield: boolean;
  speedBoostRemaining: number;
  abyssProximity: number;
  chasmProximity: number;
  musicIntensity: number;
  canyonAudioIntensity: number;
  auroraChimeLevel: number;
  switchesActivated: number;
  totalSwitches: number;
  secretCave: {
    hasCave: boolean;
    opened: boolean;
    inCave: boolean;
    rareGemsCollected: number;
    totalRareGems: number;
    outfitCollected: boolean;
    hasOutfit: boolean;
  };
  isCustomLevel: boolean;
  isDailyPuzzle: boolean;
  isTimeTrial: boolean;
  isTimeAttack: boolean;
  isEndlessBlizzard: boolean;
  isSecretCaveLevel: boolean;
  isFrozenCanyon: boolean;
  frozenCanyonIndex: number;
  windGustIntensity: number;
  dayNight: DayNightSnapshot;
  husky: HuskySnapshot;
  endlessBlizzard: EndlessBlizzardSnapshot;
  boss: BossSnapshot;
  victoryAnim: VictoryAnimSnapshot;
  activeEmote: EmoteKind | null;
  emoteCount: number;
  graphicsQuality: GraphicsQuality;
  cameraMode: CameraMode;
  editorTool: EditorTool;
  tricks: MazeTrickSnapshot;
  wardrobe: WardrobeSnapshot;
  daily: DailySnapshot;
  timeTrial: TimeTrialSnapshot;
  timeAttack: TimeAttackSnapshot;
  snowboard: SnowboardSnapshot;
  fishing: FishingSnapshot;
  photoMode: PhotoModeSnapshot;
  player: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
  };
}

export type LevelSelectTab = 'campaign' | 'frozen_canyon' | 'time_trial' | 'secret_cave';

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  startGame(): void;
  startFrozenCanyon(index?: number): void;
  startFrozenCanyonBoss?(): void;
  startTimeTrial(levelIndex?: number): void;
  startTimeAttack(): void;
  startEndlessBlizzard(): void;
  startSecretCaveLevel(): void;
  startDailyPuzzle(): void;
  startSnowboardBonus(weather?: SnowboardWeather): void;
  openIceFishing?(): void;
  fishingAction?(): void;
  togglePhotoMode?(force?: boolean): boolean;
  setPhotoFilter?(filter: PhotoFilterId): void;
  capturePhoto?(): boolean;
  setSnowboardWeather?(weather: SnowboardWeather): void;
  setDayNightPhase?(phase: DayNightPhase): void;
  toggleHusky?(forceMount?: boolean): boolean;
  setGraphicsQuality?(quality: GraphicsQuality): void;
  setCameraMode?(mode: CameraMode): void;
  loadLevel(index: number): void;
  restartLevel(): void;
  openEditor(): void;
  testCustomLevel(): void;
  openWardrobe?(): void;
  triggerTrick?(): void;
  triggerEmote?(kind: EmoteKind): void;
  openSecretCave?(): boolean;
  damageBoss?(): boolean;
  warpToPortal?(): void;
  exportCustomLevelCode?(): string;
  importCustomLevelCode?(code: string): boolean;
  openLevelSelect?(tab?: LevelSelectTab): void;
  pause(): void;
  resume(): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
