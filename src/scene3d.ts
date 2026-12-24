import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  EDITOR_LANE_RADII,
  EDITOR_OUTER_RADIUS,
  EDITOR_RING_RADII,
  EDITOR_SECTORS,
  EDITOR_SECTOR_DEG,
  EditorCellTarget,
  EditorWallTarget,
  cellCenterXY,
} from './customLevel';
import { MAZE_UNIT_RADIUS, PENGUIN_RADIUS, PORTAL_RADIUS, WALL_HALF_THICK } from './levels';
import { FrostTrailSystem } from './frostTrail';
import {
  SNOWBOARD_TRACK_HALF_WIDTH,
  SnowboardObstacle,
  SnowboardObstacleKind,
  SnowboardRun,
} from './snowboard';
import { CameraMode, CompiledLevel, CustomMazeGrid, EditorTool, EmoteKind, GraphicsQuality, PhotoFilterId, SnowboardWeather, TrickKind, VictoryAnimStyle } from './types';
import { IceFishingSession } from './iceFishing';
import { HatId, ScarfId, TrailId } from './wardrobe';
import { createHDProceduralTextures, HDProceduralTextures } from './hdTextures';
import { isCoarsePointer } from './platform';
import { BlendedDayNightState, createBlendedDayNightState, evaluateDayNightCycle } from './dayNight';

export const WORLD_SCALE = 0.04; // 300 canonical units => 12.0 world units
const WALL_HEIGHT = 1.02;
const WALL_THICK_W = WALL_HALF_THICK * 2 * WORLD_SCALE;

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface ConfettiParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  swayPhase: number;
  life: number;
  maxLife: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface AvalancheBillow {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  spinSpeed: number;
}

export class Scene3D {
  public readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly composerTarget: THREE.WebGLRenderTarget;
  private readonly bloomPass: UnrealBloomPass;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly hdTextures: HDProceduralTextures;
  private readonly managedTextures: THREE.Texture[] = [];
  private graphicsQuality: GraphicsQuality = 'ultra';
  private baseBloomStrength = 0.36;
  private resizeObserver: ResizeObserver | null = null;

  // Lighting refs (kept constant in count; animated via color/intensity/position to avoid shader recompiles)
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly accentRimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;

  // Groups
  private readonly mazeGroup = new THREE.Group();
  private readonly wallsGroup = new THREE.Group();
  private readonly holesGroup = new THREE.Group();
  private readonly rampsGroup = new THREE.Group();
  private readonly spikesGroup = new THREE.Group();
  private readonly portalGroup = new THREE.Group();
  private readonly gemsGroup = new THREE.Group();
  private readonly powerUpsGroup = new THREE.Group();
  private readonly breakableBlocksGroup = new THREE.Group();
  private readonly blizzardCollapseGroup = new THREE.Group();
  private readonly secretCavesGroup = new THREE.Group();
  private readonly puzzleGroup = new THREE.Group();
  private readonly canyonGroup = new THREE.Group();
  private readonly cavernAuroraGroup = new THREE.Group();
  private readonly editorOverlayGroup = new THREE.Group();
  private readonly editorHoverGroup = new THREE.Group();
  private readonly envGroup = new THREE.Group();
  private readonly mazeEnvExtras = new THREE.Group();
  private breakableBlockMeshes: THREE.Object3D[] = [];

  // Dynamic Day-Night Cycle & Starfield state
  private readonly dayNightState: BlendedDayNightState = createBlendedDayNightState();
  private starfieldPoints: THREE.Points | null = null;
  private starfieldMat: THREE.ShaderMaterial | null = null;

  // Endless Blizzard collapsing outer abyss ring visuals
  private blizzardCollapseActive = false;
  private blizzardCollapseRadius = 320;
  private blizzardStormIntensity = 0;
  private blizzardCollapseMat: THREE.ShaderMaterial | null = null;
  private blizzardCollapseChunks: { mesh: THREE.Mesh; angle: number; phase: number; speed: number }[] = [];

  // Rideable 3D Husky Companion rig
  private huskyTemplate: THREE.Object3D | null = null;
  private huskyMountRig: THREE.Group = new THREE.Group();
  private huskyLegs: THREE.Object3D[] = [];
  private huskyTail: THREE.Object3D | null = null;
  private penguinBaseY = 0;
  private ridingHusky = false;
  private secretCaveVisuals: {
    gateGroup: THREE.Group;
    rareGemMeshes: THREE.Object3D[];
    outfitRelicMesh: THREE.Object3D | null;
    runeMat: THREE.MeshStandardMaterial;
    auroraMats: THREE.ShaderMaterial[];
    reflectionMats: THREE.ShaderMaterial[];
    centerWorldLocal: THREE.Vector3;
  }[] = [];
  private cavernAuroraMats: THREE.ShaderMaterial[] = [];
  private switchVisuals: {
    group: THREE.Group;
    padMesh: THREE.Mesh;
    padMat: THREE.MeshPhysicalMaterial;
    ringMesh: THREE.Mesh;
  }[] = [];
  private switchGateVisuals: {
    group: THREE.Group;
    mat: THREE.MeshPhysicalMaterial;
  }[] = [];
  private timedBarrierVisuals: {
    group: THREE.Group;
    mesh: THREE.Mesh;
    mat: THREE.MeshPhysicalMaterial;
    baseY: number;
  }[] = [];
  private timeCrystalMeshes: THREE.Object3D[] = [];
  private rotatingPlatformPivots: THREE.Group[] = [];
  private movableBarrierPivots: { pivot: THREE.Group; runeMat: THREE.MeshStandardMaterial }[] = [];
  private chasmMistMeshes: THREE.Mesh[] = [];
  private windGustVisuals: {
    floorMat: THREE.MeshBasicMaterial;
    chevronMats: THREE.MeshBasicMaterial[];
    streakPoints: THREE.Points;
    streakMat: THREE.PointsMaterial;
    streakMeta: {
      baseR: number;
      baseTheta: number;
      height: number;
      progress: number;
      speed: number;
    }[];
  }[] = [];
  private caveAuroraLight: THREE.PointLight | null = null;
  private maxBurstParticles = 200;

  // Snowboard Descent 3D world
  private readonly snowboardGroup = new THREE.Group();
  private readonly snowboardDynamicGroup = new THREE.Group();
  private readonly snowboardSceneryItems: THREE.Object3D[] = [];
  private snowboardSlopeMat: THREE.MeshPhysicalMaterial | null = null;
  private snowboardRailMat: THREE.MeshStandardMaterial | null = null;
  private snowboardBankMat: THREE.MeshStandardMaterial | null = null;
  private snowboardFinishArch: THREE.Group | null = null;
  private snowboardObstacleMeshes = new Map<number, THREE.Object3D>();
  private snowboardGemMeshes = new Map<number, THREE.Object3D>();
  private snowboardRampMeshes = new Map<number, THREE.Object3D>();
  private isSnowboardMode = false;
  private currentWeather: SnowboardWeather = 'alpine_day';

  // Cozy Ice Fishing 3D Hub
  private readonly fishingGroup = new THREE.Group();
  private isFishingMode = false;
  private fishingWaterMat: THREE.ShaderMaterial | null = null;
  private fishingRodPivot: THREE.Group | null = null;
  private fishingRodTip: THREE.Object3D | null = null;
  private fishingBobber: THREE.Group | null = null;
  private fishingLine: THREE.Line | null = null;
  private fishingLinePositions: Float32Array | null = null;
  private fishingFishGroup: THREE.Group | null = null;
  private fishingFishBodyMat: THREE.MeshPhysicalMaterial | null = null;
  private fishingFishAccentMat: THREE.MeshStandardMaterial | null = null;
  private fishingLanternFlame: THREE.Mesh | null = null;
  private fishingTipWorld = new THREE.Vector3();

  // Dedicated Photo Mode (Free-roaming OrbitControls + Filters)
  private photoModeActive = false;
  private photoFilter: PhotoFilterId = 'normal';
  private orbitControls: OrbitControls;
  private savedCameraPos = new THREE.Vector3();
  private savedCameraLook = new THREE.Vector3();
  private savedCameraFov = 38;

  // Massive rolling 3D Avalanche wall & churning snow particles
  private readonly avalancheGroup = new THREE.Group();
  private avalancheCoreCylinder: THREE.Mesh | null = null;
  private readonly avalancheBillows: AvalancheBillow[] = [];
  private avalancheSprayPoints: THREE.Points | null = null;
  private avalancheSprayVelocities: Float32Array | null = null;
  private weatherSnowPoints: THREE.Points | null = null;
  private weatherSnowMat: THREE.PointsMaterial | null = null;

  // Penguin rig, wardrobe cosmetics & expressive animation state
  private readonly penguinRoot = new THREE.Group();
  private readonly penguinTilt = new THREE.Group();
  private readonly hatAnchor = new THREE.Group();
  private penguinShadow: THREE.Mesh;
  private penguinModel: THREE.Object3D | null = null;
  private snowboardDeck: THREE.Group | null = null;
  private flipperL: THREE.Object3D | null = null;
  private flipperR: THREE.Object3D | null = null;
  private scarfTail: THREE.Object3D | null = null;
  private scarfMesh: THREE.Mesh | null = null;
  private scarfStripeMesh: THREE.Mesh | null = null;
  private scarfTailMesh: THREE.Mesh | null = null;
  private equippedHat: HatId = 'none';
  private equippedScarf: ScarfId = 'classic_red';
  private equippedTrail: TrailId = 'frost_sparkles';
  private shieldAura: THREE.Group;
  private speedAura: THREE.Group;
  private penguinLight: THREE.PointLight;
  private penguinScalePulse = 0;
  private penguinSquash = 0;
  private penguinSquashVel = 0;
  private penguinCelebrateTimer = 0;
  private activeEmote: EmoteKind | null = null;
  private emoteTimer = 0;
  private emoteDuration = 1.05;
  private smoothBank = 0;

  // Portal animated pieces
  private portalRingOuter: THREE.Mesh | null = null;
  private portalRingInner: THREE.Mesh | null = null;
  private portalCore: THREE.Mesh | null = null;
  private portalVortexMat: THREE.ShaderMaterial | null = null;
  private portalBeamMat: THREE.ShaderMaterial | null = null;
  private portalShards: { mesh: THREE.Object3D; angle: number; baseY: number; phase: number }[] = [];
  private portalEnergyRings: { mesh: THREE.Mesh; phase: number }[] = [];
  private portalMotes: THREE.Points | null = null;
  private portalLight: THREE.PointLight;

  // Dynamic collectible & hazard references
  private gemMeshes: THREE.Object3D[] = [];
  private powerUpMeshes: THREE.Object3D[] = [];
  private holeSwirls: THREE.Mesh[] = [];
  private rampMeshes: THREE.Object3D[] = [];
  private spikeMeshes: THREE.Object3D[] = [];

  // Loaded GLB prototypes
  private gemTemplate: THREE.Object3D | null = null;
  private shieldTemplate: THREE.Object3D | null = null;
  private speedTemplate: THREE.Object3D | null = null;
  private bossTemplate: THREE.Object3D | null = null;
  private currentCompiled: CompiledLevel | null = null;

  // Frozen Canyon Frost Elemental 3D Boss visuals
  private readonly bossGroup = new THREE.Group();
  private readonly bossTelegraphGroup = new THREE.Group();
  private readonly bossBoulderGroup = new THREE.Group();
  private bossModelRoot: THREE.Group | null = null;
  private bossArmL: THREE.Object3D | null = null;
  private bossArmR: THREE.Object3D | null = null;
  private bossBarrierDome: THREE.Mesh | null = null;
  private bossBarrierMat: THREE.MeshPhysicalMaterial | null = null;
  private bossShieldRing: THREE.Group | null = null;
  private bossNodeVisuals: {
    group: THREE.Group;
    crystalMesh: THREE.Mesh;
    ringMesh: THREE.Mesh;
    beamMesh: THREE.Mesh;
    beamMat: THREE.MeshBasicMaterial;
    colorHex: number;
  }[] = [];
  private bossBoulderMeshes = new Map<number, THREE.Group>();
  private bossDefeatAnim = 0;

  // Celebratory 3D Penguin Victory Animation & 3D Confetti Sparkles
  private victoryAnimStyle: VictoryAnimStyle = 'hop_spin';
  private victoryShowerTimer = 0;
  private readonly confettiParticles: ConfettiParticle[] = [];
  private readonly confettiGeo = new THREE.PlaneGeometry(0.24, 0.14);
  private readonly confettiGroup = new THREE.Group();

  // Shared materials, glacial ice uniforms & layered 3D atmosphere
  private readonly iceTimeUniform = { value: 0 };
  private iceFloorMat: THREE.MeshPhysicalMaterial;
  private iceWallMat: THREE.MeshPhysicalMaterial;
  private auroraMat: THREE.ShaderMaterial | null = null;
  private oceanMat: THREE.ShaderMaterial | null = null;
  private auroraRibbonMats: THREE.ShaderMaterial[] = [];
  private snowNearPoints: THREE.Points | null = null;
  private snowMidPoints: THREE.Points | null = null;
  private snowFarPoints: THREE.Points | null = null;
  private icebergs: { mesh: THREE.Object3D; baseY: number; phase: number; speed: number; tiltAmp: number }[] = [];
  private floatingCrystals: {
    mesh: THREE.Object3D;
    baseY: number;
    orbitAngle: number;
    orbitRadius: number;
    orbitSpeed: number;
    bobPhase: number;
    spinSpeed: number;
  }[] = [];

  // Particles, Shockwave Rings & Sparkling Frost Trail
  private readonly particles: Particle[] = [];
  private readonly particleGeo = new THREE.OctahedronGeometry(0.11, 0);
  private readonly particleGroup = new THREE.Group();
  private readonly shockwaves: ShockwaveRing[] = [];
  private readonly shockwaveGeo = new THREE.RingGeometry(0.76, 1.0, 32);
  private readonly shockwaveGroup = new THREE.Group();
  private readonly frostTrail = new FrostTrailSystem();
  private trailCooldown = 0;

  // Camera state
  private cameraMode: CameraMode = 'topdown';
  private cameraTargetPos = new THREE.Vector3(0, 24, 15);
  private cameraTargetLook = new THREE.Vector3(0, 0, 0.4);
  private currentLook = new THREE.Vector3(0, 0, 0.4);
  private isEditorCamera = false;
  private shakeTime = 0;
  private shakeMaxDuration = 0.22;
  private shakeIntensity = 0;
  private abyssDanger = 0;
  private abyssSparkleCooldown = 0;
  private elapsed = 0;
  private contextLost = false;

  // Raycasting for editor & canvas drag
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly rayHit = new THREE.Vector3();

  private readonly onResizeBound: () => void;

  constructor(container: HTMLElement) {
    this.container = container;
    this.canvas = document.createElement('canvas');
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.canvas.style.display = 'block';
    this.canvas.style.touchAction = 'none';
    container.appendChild(this.canvas);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.graphicsQuality = isCoarsePointer() ? 'high' : 'ultra';
    this.renderer.setPixelRatio(this.computePixelRatio(this.graphicsQuality));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x041022);
    this.fog = new THREE.FogExp2(0x05152c, 0.0082);
    this.scene.fog = this.fog;

    // Procedural Arctic Aurora PMREM environment map for crisp crystalline PBR reflections
    this.buildArcticEnvironmentMap();

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.5, 180);
    this.camera.position.set(0, 26, 17);
    this.camera.lookAt(0, 0, 0.4);

    // Multisampled HDR Post-processing composer (4x MSAA RenderTarget -> RenderPass -> UnrealBloomPass -> OutputPass)
    const maxSamples = Math.min(4, this.renderer.capabilities.maxSamples || 0);
    this.composerTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: maxSamples,
    });
    this.composer = new EffectComposer(this.renderer, this.composerTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.40, 0.48, 0.82);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // High-definition procedural PBR detail textures (snow, crystal spikes, skate-carved ice)
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    this.hdTextures = createHDProceduralTextures(maxAniso);
    this.managedTextures.push(
      this.hdTextures.snowAlbedo,
      this.hdTextures.snowNormal,
      this.hdTextures.snowRoughness,
      this.hdTextures.crystalNormal,
      this.hdTextures.crystalRoughness,
      this.hdTextures.iceSparkleRoughness
    );

    // Enhanced PBR Glacial Ice Materials with deep sapphire-turquoise subsurface depth, caustics & aurora rim
    const texLoader = new THREE.TextureLoader();
    const loadTex = (path: string, srgb: boolean, repeat: number) => {
      const t = texLoader.load(path);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeat, repeat);
      t.anisotropy = maxAniso;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      this.managedTextures.push(t);
      return t;
    };

    const floorAlbedo = loadTex('assets/textures/ice_floor.png', true, 3.2);
    const floorNormal = loadTex('assets/textures/ice_floor_normal.png', false, 3.2);
    const floorRough = loadTex('assets/textures/ice_floor_roughness.png', false, 3.2);

    this.iceFloorMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x4ba8dc),
      map: floorAlbedo,
      normalMap: floorNormal,
      normalScale: new THREE.Vector2(1.22, 1.22),
      roughnessMap: floorRough,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.045,
      clearcoatNormalMap: this.hdTextures.iceSparkleRoughness,
      clearcoatNormalScale: new THREE.Vector2(0.28, 0.28),
      reflectivity: 0.98,
      iridescence: 0.42,
      iridescenceIOR: 1.31,
      envMapIntensity: 1.18,
    });
    this.iceFloorMat.customProgramCacheKey = () => 'glacial-ice-floor-v4';
    this.iceFloorMat.onBeforeCompile = (shader) => {
      shader.uniforms.uIceTime = this.iceTimeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vIceLocalPos;
          varying vec3 vIceWorldPos;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vIceLocalPos = position;
          vIceWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uIceTime;
          varying vec3 vIceLocalPos;
          varying vec3 vIceWorldPos;`
        )
        .replace(
          '#include <dithering_fragment>',
          `
          // Subsurface glacial depth, animated under-ice caustics & grazing Fresnel aurora reflection
          float rNorm = clamp(length(vIceLocalPos.xz) / 12.2, 0.0, 1.0);
          vec2 cp = vIceLocalPos.xz * 0.44;
          float c1 = sin(cp.x * 2.1 + uIceTime * 0.48 + cos(cp.y * 1.9 - uIceTime * 0.36));
          float c2 = cos(cp.y * 2.4 - uIceTime * 0.40 + sin(cp.x * 1.7 + uIceTime * 0.30));
          float caustic = pow(clamp((c1 * 0.5 + c2 * 0.5) * 0.5 + 0.5, 0.0, 1.0), 2.8);

          // Deep glacial sapphire strata toward outer rim, luminous turquoise-cyan heart near center portal
          vec3 deepGlacier = vec3(0.025, 0.13, 0.29);
          vec3 portalSubsurface = vec3(0.12, 0.80, 0.96);
          float centerGlow = exp(-rNorm * rNorm * 5.8);
          float outerDepth = smoothstep(0.28, 1.0, rNorm);

          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.72 + deepGlacier * 0.34, outerDepth * 0.52);
          gl_FragColor.rgb += portalSubsurface * centerGlow * 0.28;
          gl_FragColor.rgb += vec3(0.16, 0.80, 1.0) * caustic * (0.11 + centerGlow * 0.10);

          // Grazing-angle Fresnel aurora reflection across the polished glacial mirror
          vec3 floorViewDir = normalize(cameraPosition - vIceWorldPos);
          float floorFresnel = pow(clamp(1.0 - max(floorViewDir.y, 0.0), 0.0, 1.0), 2.8);
          float auroraWave = sin(vIceWorldPos.x * 0.22 + vIceWorldPos.z * 0.15 + uIceTime * 0.55) * 0.5 + 0.5;
          vec3 auroraTint = mix(vec3(0.08, 0.95, 0.76), vec3(0.38, 0.52, 1.0), auroraWave);
          gl_FragColor.rgb += auroraTint * (pow(auroraWave, 2.2) * (0.05 + outerDepth * 0.045) + floorFresnel * 0.14);

          #include <dithering_fragment>`
        );
    };

    const wallAlbedo = loadTex('assets/textures/glacial_ice_wall.png', true, 0.24);
    const wallNormal = loadTex('assets/textures/glacial_ice_wall_normal.png', false, 0.24);
    const wallRough = loadTex('assets/textures/glacial_ice_wall_roughness.png', false, 0.24);

    this.iceWallMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x56c8f8),
      map: wallAlbedo,
      normalMap: wallNormal,
      normalScale: new THREE.Vector2(1.32, 1.32),
      roughnessMap: wallRough,
      roughness: 0.10,
      metalness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.035,
      clearcoatNormalMap: this.hdTextures.crystalNormal,
      clearcoatNormalScale: new THREE.Vector2(0.36, 0.36),
      reflectivity: 1.0,
      iridescence: 0.56,
      iridescenceIOR: 1.31,
      envMapIntensity: 1.45,
      emissive: new THREE.Color(0x0a4475),
      emissiveIntensity: 0.34,
    });
    this.iceWallMat.customProgramCacheKey = () => 'glacial-ice-wall-v4';
    this.iceWallMat.onBeforeCompile = (shader) => {
      shader.uniforms.uIceTime = this.iceTimeUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWallWorldPos;
          varying vec3 vWallWorldNormal;
          varying float vWallH;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vWallH = clamp(position.y / 1.05, 0.0, 1.0);
          vec4 wallWp = modelMatrix * vec4(transformed, 1.0);
          vWallWorldPos = wallWp.xyz;
          vWallWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uIceTime;
          varying vec3 vWallWorldPos;
          varying vec3 vWallWorldNormal;
          varying float vWallH;`
        )
        .replace(
          '#include <dithering_fragment>',
          `
          // Translucent glacial height gradient: deep sapphire base -> luminous frosted turquoise crest
          vec3 baseDepth = vec3(0.03, 0.16, 0.38);
          vec3 crestFrost = vec3(0.52, 0.96, 1.0);
          float crestBand = smoothstep(0.16, 0.96, vWallH);
          float crispEdge = smoothstep(0.84, 0.99, vWallH);
          gl_FragColor.rgb = mix(gl_FragColor.rgb * 0.78 + baseDepth * 0.28, gl_FragColor.rgb + crestFrost * 0.22, crestBand);

          // View-dependent Subsurface Scattering (SSS) internal turquoise-emerald glacial transmission
          vec3 viewDirW = normalize(cameraPosition - vWallWorldPos);
          vec3 normW = normalize(vWallWorldNormal);
          vec3 backLightDir = normalize(vec3(-0.55, 0.45, -0.70));
          float sssBack = pow(clamp(dot(viewDirW, -backLightDir), 0.0, 1.0), 2.8);
          float sssThickness = (0.35 + 0.65 * vWallH);
          vec3 sssColor = mix(vec3(0.06, 0.78, 0.96), vec3(0.16, 1.0, 0.80), vWallH);
          gl_FragColor.rgb += sssColor * (0.10 + sssBack * 0.28) * sssThickness;

          // Dynamic Aurora Fresnel Rim Lighting along beveled crystalline ice edges (catches bloom cleanly)
          float fresnel = pow(clamp(1.0 - max(dot(normW, viewDirW), 0.0), 0.0, 1.0), 2.25);
          float auroraShift = sin(vWallWorldPos.x * 0.35 - vWallWorldPos.z * 0.28 + uIceTime * 0.82) * 0.5 + 0.5;
          vec3 auroraRim = mix(vec3(0.18, 1.0, 0.84), vec3(0.46, 0.76, 1.0), auroraShift);
          gl_FragColor.rgb += auroraRim * fresnel * (0.46 + 0.38 * vWallH);
          gl_FragColor.rgb += vec3(0.55, 0.97, 1.0) * crispEdge * 0.18;

          #include <dithering_fragment>`
        );
    };

    // Studio-grade Arctic 3-Point + Dual Aurora Rim Lighting
    this.hemiLight = new THREE.HemisphereLight(0xb0e8ff, 0x091e3c, 1.12);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xeefaff, 2.25);
    this.keyLight.position.set(13, 26, 11);
    this.keyLight.castShadow = true;
    const initShadowSize = this.computeShadowMapSize(this.graphicsQuality);
    this.keyLight.shadow.mapSize.set(initShadowSize, initShadowSize);
    this.keyLight.shadow.camera.near = 6;
    this.keyLight.shadow.camera.far = 65;
    this.keyLight.shadow.camera.left = -15.5;
    this.keyLight.shadow.camera.right = 15.5;
    this.keyLight.shadow.camera.top = 15.5;
    this.keyLight.shadow.camera.bottom = -15.5;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.022;
    this.keyLight.shadow.radius = 1.6;
    this.scene.add(this.keyLight);

    // Primary emerald-aurora rim light (dynamically animated in update())
    this.rimLight = new THREE.DirectionalLight(0x3cfcd4, 1.25);
    this.rimLight.position.set(-16, 13, -16);
    this.scene.add(this.rimLight);

    // Secondary crisp glacial-cyan/violet counter-rim light for razor-sharp 3D silhouette separation
    this.accentRimLight = new THREE.DirectionalLight(0x7ad4ff, 0.78);
    this.accentRimLight.position.set(16, 10, -17);
    this.scene.add(this.accentRimLight);

    this.portalLight = new THREE.PointLight(0x44f4ff, 7.2, 16, 1.4);
    this.portalLight.position.set(0, 1.6, 0);
    this.mazeGroup.add(this.portalLight);

    // Pre-allocated pooled Secret Cave Aurora overhead PointLight (desktop only so mobile stays <= 2 PointLights)
    if (!isCoarsePointer()) {
      this.caveAuroraLight = new THREE.PointLight(0x36ffc8, 0, 22, 1.35);
      this.caveAuroraLight.position.set(0, 4.2, 0);
      this.mazeGroup.add(this.caveAuroraLight);
    }

    // Assemble scene hierarchy
    this.scene.add(this.envGroup);
    this.envGroup.add(this.mazeEnvExtras);
    this.scene.add(this.mazeGroup);
    this.mazeGroup.add(this.wallsGroup);
    this.mazeGroup.add(this.holesGroup);
    this.mazeGroup.add(this.rampsGroup);
    this.mazeGroup.add(this.spikesGroup);
    this.mazeGroup.add(this.portalGroup);
    this.mazeGroup.add(this.gemsGroup);
    this.mazeGroup.add(this.powerUpsGroup);
    this.mazeGroup.add(this.breakableBlocksGroup);
    this.mazeGroup.add(this.blizzardCollapseGroup);
    this.mazeGroup.add(this.secretCavesGroup);
    this.mazeGroup.add(this.puzzleGroup);
    this.mazeGroup.add(this.canyonGroup);
    this.mazeGroup.add(this.bossGroup);
    this.mazeGroup.add(this.cavernAuroraGroup);
    this.mazeGroup.add(this.editorOverlayGroup);
    this.mazeGroup.add(this.editorHoverGroup);

    this.snowboardGroup.visible = false;
    this.snowboardGroup.add(this.snowboardDynamicGroup);
    this.scene.add(this.snowboardGroup);

    this.fishingGroup.visible = false;
    this.scene.add(this.fishingGroup);

    this.orbitControls = new OrbitControls(this.camera, this.canvas);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.enablePan = true;
    this.orbitControls.screenSpacePanning = true;
    this.orbitControls.minDistance = 2.2;
    this.orbitControls.maxDistance = 42;
    this.orbitControls.minPolarAngle = 0.08;
    this.orbitControls.maxPolarAngle = Math.PI * 0.49;
    this.orbitControls.enabled = false;

    this.scene.add(this.particleGroup);
    this.scene.add(this.confettiGroup);
    this.scene.add(this.shockwaveGroup);
    this.scene.add(this.frostTrail.points);

    // Smooth radial-gradient grounded contact shadow beneath the penguin
    const shadowGeo = new THREE.PlaneGeometry(1.42, 1.42);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      uniforms: { uOpacity: { value: 0.48 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float alpha = (1.0 - smoothstep(0.18, 1.0, d)) * uOpacity;
          gl_FragColor = vec4(0.02, 0.06, 0.14, alpha);
        }
      `,
    });
    this.penguinShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.penguinShadow.position.set(0, 0.03, 0);
    this.scene.add(this.penguinShadow);

    // Penguin rig + hat anchor + husky mount rig + snowboard deck + power-up auras
    this.penguinRoot.add(this.penguinTilt);
    this.hatAnchor.position.set(0, 1.38, 0.02);
    this.penguinTilt.add(this.hatAnchor);

    this.huskyMountRig.visible = false;
    this.penguinTilt.add(this.huskyMountRig);

    this.snowboardDeck = this.createSnowboardDeck();
    this.snowboardDeck.visible = false;
    this.penguinTilt.add(this.snowboardDeck);

    this.shieldAura = this.createShieldAura();
    this.shieldAura.visible = false;
    this.penguinRoot.add(this.shieldAura);

    this.speedAura = this.createSpeedAura();
    this.speedAura.visible = false;
    this.penguinRoot.add(this.speedAura);

    this.penguinLight = new THREE.PointLight(0x66e8ff, 0, 7, 1.8);
    this.penguinLight.position.set(0, 1.2, 0);
    this.penguinRoot.add(this.penguinLight);
    this.scene.add(this.penguinRoot);

    this.buildArcticEnvironment();
    this.buildBasePlatform();
    this.buildBlizzardCollapseOverlay();
    this.buildSnowboardEnvironment();
    this.buildFishingHubEnvironment();
    this.buildFallbackPenguin();
    this.loadGlbModels();

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });

    this.onResizeBound = () => this.resize();
    window.addEventListener('resize', this.onResizeBound);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }
    this.applyGraphicsQuality(this.graphicsQuality);
  }

  private createShieldAura(): THREE.Group {
    const g = new THREE.Group();
    const bubbleGeo = new THREE.IcosahedronGeometry(0.95, 2);
    const bubbleMat = new THREE.MeshPhysicalMaterial({
      color: 0x6ce8ff,
      emissive: 0x22a8ff,
      emissiveIntensity: 0.55,
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bubble = new THREE.Mesh(bubbleGeo, bubbleMat);
    bubble.position.y = 0.72;
    g.add(bubble);

    const ringGeo = new THREE.TorusGeometry(0.96, 0.045, 10, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x9cf8ff,
      transparent: true,
      opacity: 0.85,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.65;
    ring.name = 'auraRing';
    g.add(ring);
    return g;
  }

  private createSpeedAura(): THREE.Group {
    const g = new THREE.Group();
    const ringGeo = new THREE.TorusGeometry(0.82, 0.055, 10, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd24d,
      transparent: true,
      opacity: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.16;
    ring.name = 'speedRing';
    g.add(ring);

    const outerGeo = new THREE.TorusGeometry(1.08, 0.03, 8, 32);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x5cf2ff,
      transparent: true,
      opacity: 0.65,
    });
    const outer = new THREE.Mesh(outerGeo, outerMat);
    outer.rotation.x = Math.PI / 2;
    outer.position.y = 0.34;
    outer.name = 'speedOuter';
    g.add(outer);
    return g;
  }

  private buildArcticEnvironmentMap(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();

    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x041226);

    // Deep arctic twilight zenith (avoids washing out the ice floor while preserving rich crystalline contrast)
    const zenith = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: 0x1e527e, side: THREE.DoubleSide })
    );
    zenith.position.set(0, 12, 0);
    zenith.rotation.x = Math.PI / 2;
    envScene.add(zenith);

    // Vivid emerald-cyan-violet aurora reflection panels framing the horizon for glacial clearcoat reflections
    const auroraPanels: { pos: [number, number, number]; rotY: number; color: number; size: [number, number] }[] = [
      { pos: [0, 5.5, -14], rotY: 0, color: 0x38ffd6, size: [26, 6.2] },
      { pos: [-14, 6.5, 0], rotY: Math.PI / 2, color: 0x3ad6ff, size: [22, 6.0] },
      { pos: [14, 6, 2], rotY: -Math.PI / 2, color: 0x7ae8ff, size: [20, 5.2] },
      { pos: [6, 8.5, 12], rotY: Math.PI, color: 0x7b7eff, size: [18, 5.2] },
    ];
    for (const p of auroraPanels) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(p.size[0], p.size[1]),
        new THREE.MeshBasicMaterial({ color: p.color, side: THREE.DoubleSide })
      );
      m.position.set(p.pos[0], p.pos[1], p.pos[2]);
      m.rotation.y = p.rotY;
      envScene.add(m);
    }

    // Crisp glacial specular key strips overhead for jewel-like clearcoat glints on beveled ice edges
    const specStrip1 = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 1.5),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    specStrip1.position.set(6.5, 11.4, 5.2);
    specStrip1.rotation.set(Math.PI / 2, 0, 0.55);
    envScene.add(specStrip1);

    const specStrip2 = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 1.2),
      new THREE.MeshBasicMaterial({ color: 0xbef9ff, side: THREE.DoubleSide })
    );
    specStrip2.position.set(-7.5, 11.2, -4.5);
    specStrip2.rotation.set(Math.PI / 2, 0, -0.75);
    envScene.add(specStrip2);

    this.envRT = pmrem.fromScene(envScene, 0.028);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();
  }

  private buildArcticEnvironment(): void {
    // 1. Dynamic sky dome supporting Arctic Aurora, Alpine Day, Twilight Sunset & Blinding Blizzard
    const skyGeo = new THREE.SphereGeometry(95, 32, 24);
    this.auroraMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uZenithColor: { value: new THREE.Color(0x051226) },
        uMidColor: { value: new THREE.Color(0x0a2548) },
        uHorizonColor: { value: new THREE.Color(0x103c5e) },
        uAuroraStrength: { value: 0.65 },
        uSunDir: { value: new THREE.Vector3(0.0, 0.28, -1.0).normalize() },
        uSunColor: { value: new THREE.Color(0xffb466) },
        uSunStrength: { value: 0.0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uZenithColor;
        uniform vec3 uMidColor;
        uniform vec3 uHorizonColor;
        uniform float uAuroraStrength;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunStrength;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y, -0.1, 1.0);
          vec3 lower = mix(uHorizonColor, uMidColor, smoothstep(0.0, 0.32, h));
          vec3 col = mix(lower, uZenithColor, smoothstep(0.24, 0.82, h));

          // Shimmering emerald-cyan-violet aurora curtains (Maze night sky)
          if (uAuroraStrength > 0.01) {
            float wave1 = sin(dir.x * 5.2 + dir.z * 3.1 + uTime * 0.42) * 0.5 + 0.5;
            float wave2 = sin(dir.x * 9.5 - dir.z * 4.8 - uTime * 0.26) * 0.5 + 0.5;
            float band = smoothstep(0.04, 0.42, h) * (1.0 - smoothstep(0.52, 0.9, h));
            float curtain = pow(wave1 * 0.65 + wave2 * 0.35, 2.0) * band;
            vec3 auroraCol = mix(vec3(0.10, 0.94, 0.76), vec3(0.42, 0.48, 1.0), wave2);
            col += auroraCol * curtain * uAuroraStrength;
          }

          // Optional crisp alpine sun or glowing twilight sunset disc + halo
          if (uSunStrength > 0.01) {
            float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
            float halo = pow(sunDot, 7.0) * 0.52;
            float core = smoothstep(0.992, 0.9985, sunDot) * 1.15;
            col += uSunColor * (halo + core) * uSunStrength;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, this.auroraMat);
    this.envGroup.add(skyMesh);

    // 2. Luminous Glacial Ocean reflecting shimmering Northern Lights below the labyrinth
    const seaGeo = new THREE.CircleGeometry(92, 64);
    this.oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vWorldPos;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        void main() {
          vec2 p = vWorldPos.xz;
          float dist = length(p);

          // Deep arctic midnight-indigo water gradient for dramatic contrast against the glowing ice maze
          vec3 deepCol = vec3(0.010, 0.036, 0.088);
          vec3 midCol = vec3(0.018, 0.072, 0.155);
          vec3 col = mix(midCol, deepCol, smoothstep(10.0, 46.0, dist));

          // Animated glacial water ripples
          float r1 = sin(p.x * 0.42 + uTime * 0.55 + sin(p.y * 0.28 - uTime * 0.35));
          float r2 = cos(p.y * 0.36 - uTime * 0.42 + cos(p.x * 0.24 + uTime * 0.3));
          float ripple = (r1 * 0.5 + r2 * 0.5) * 0.5 + 0.5;

          // Sweeping Northern Lights / Aurora Borealis reflections across the arctic water
          float ribbonA = sin(p.x * 0.13 + p.y * 0.08 + uTime * 0.32 + sin(p.y * 0.11 - uTime * 0.22) * 1.4);
          float ribbonB = sin(p.x * 0.09 - p.y * 0.14 - uTime * 0.26 + cos(p.x * 0.1 + uTime * 0.18) * 1.3);
          float auroraMaskA = smoothstep(0.42, 0.98, ribbonA * 0.5 + 0.5);
          float auroraMaskB = smoothstep(0.48, 0.98, ribbonB * 0.5 + 0.5);
          float outerFade = smoothstep(11.0, 21.0, dist) * (1.0 - smoothstep(42.0, 82.0, dist));

          vec3 emeraldAurora = vec3(0.04, 0.86, 0.64);
          vec3 cyanAurora = vec3(0.08, 0.64, 0.98);
          vec3 violetAurora = vec3(0.44, 0.28, 0.95);

          col += emeraldAurora * auroraMaskA * outerFade * (0.19 + 0.13 * ripple);
          col += mix(cyanAurora, violetAurora, ribbonB * 0.5 + 0.5) * auroraMaskB * outerFade * (0.16 + 0.12 * ripple);

          // Soft luminous ice-halo right underneath the floating labyrinth
          float underGlow = exp(-max(0.0, dist - 11.8) * 0.28) * 0.34;
          col += vec3(0.12, 0.68, 0.98) * underGlow;

          // Subtle twinkling starlight glints on dark water
          vec2 cell = floor(p * 0.85);
          float rnd = hash21(cell);
          if (rnd > 0.975) {
            float twinkle = 0.5 + 0.5 * sin(uTime * 3.2 + rnd * 62.0);
            float star = smoothstep(0.35, 0.02, length(fract(p * 0.85) - 0.5));
            col += vec3(0.75, 0.95, 1.0) * star * twinkle * outerFade * 0.55;
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sea = new THREE.Mesh(seaGeo, this.oceanMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -4.2;
    this.mazeEnvExtras.add(sea);

    // 3. 3D Translucent Floating Aurora Borealis Sky Curtains framing the upper horizon & arching overhead
    this.auroraRibbonMats = [];
    const ribbonConfigs = [
      { radius: 33, height: 12, y: 2.2, arcStart: -Math.PI * 0.98, arcLen: Math.PI * 0.96, colA: 0x1bf5c0, colB: 0x2ec8ff, speed: 0.45, tiltX: 0 },
      { radius: 39, height: 14, y: 3.4, arcStart: -Math.PI * 0.82, arcLen: Math.PI * 0.78, colA: 0x3ae2ff, colB: 0x8b5cff, speed: -0.34, tiltX: 0 },
      { radius: 26, height: 9.5, y: 11.5, arcStart: -Math.PI * 1.15, arcLen: Math.PI * 1.35, colA: 0x20ffbc, colB: 0x3de8ff, speed: 0.56, tiltX: 0.24 },
      { radius: 21, height: 8.5, y: 14.2, arcStart: -Math.PI * 0.65, arcLen: Math.PI * 1.25, colA: 0x62f8ff, colB: 0xb66eff, speed: -0.48, tiltX: -0.22 },
    ];
    for (const cfg of ribbonConfigs) {
      const geo = new THREE.CylinderGeometry(cfg.radius, cfg.radius * 1.05, cfg.height, 48, 1, true, cfg.arcStart, cfg.arcLen);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uSpeed: { value: cfg.speed },
          uOpacity: { value: 0.34 },
          uColorA: { value: new THREE.Color(cfg.colA) },
          uColorB: { value: new THREE.Color(cfg.colB) },
        },
        vertexShader: `
          uniform float uTime;
          uniform float uSpeed;
          varying vec2 vUv;
          void main() {
            vUv = uv;
            vec3 pos = position;
            float sway = sin(uv.x * 12.0 + uTime * uSpeed) * 1.45 + cos(uv.x * 6.0 - uTime * uSpeed * 0.7) * 0.95;
            pos.x += sway;
            pos.z += sway * 0.65;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uSpeed;
          uniform float uOpacity;
          uniform vec3 uColorA;
          uniform vec3 uColorB;
          varying vec2 vUv;
          void main() {
            float edgeX = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
            float edgeY = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
            float streaks = 0.55 + 0.45 * sin(vUv.x * 38.0 + uTime * uSpeed * 2.2) * sin(vUv.x * 17.0 - uTime * 0.8);
            vec3 col = mix(uColorA, uColorB, vUv.y * 0.7 + 0.3 * sin(vUv.x * 8.0 + uTime * 0.5));
            float alpha = edgeX * edgeY * streaks * uOpacity;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const ribbon = new THREE.Mesh(geo, mat);
      ribbon.position.y = cfg.y;
      ribbon.rotation.x = cfg.tiltX;
      this.mazeEnvExtras.add(ribbon);
      this.auroraRibbonMats.push(mat);
    }

    // 3b. Twinkling 3D Starfield Dome (smoothly fades in during Golden Twilight & Deep Starry Night!)
    {
      const starCount = 340;
      const starPos = new Float32Array(starCount * 3);
      const starPhase = new Float32Array(starCount);
      const starSize = new Float32Array(starCount);
      for (let i = 0; i < starCount; i++) {
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        // Distribute across upper sky hemisphere (and slightly below horizon for deep space feel)
        const phi = Math.acos(0.04 + v * 0.96);
        const r = 74 + Math.random() * 14;
        starPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
        starPos[i * 3 + 1] = Math.cos(phi) * r;
        starPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
        starPhase[i] = Math.random() * Math.PI * 2;
        starSize[i] = 1.6 + Math.random() * 2.8;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
      starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
      this.starfieldMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 1.0 },
        },
        vertexShader: `
          attribute float aPhase;
          attribute float aSize;
          uniform float uTime;
          varying float vTwinkle;
          void main() {
            vTwinkle = 0.48 + 0.52 * sin(uTime * 2.4 + aPhase * 6.2831);
            vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * (1.0 + vTwinkle * 0.45);
            gl_Position = projectionMatrix * mvPosition;
          }
        `,
        fragmentShader: `
          uniform float uOpacity;
          varying float vTwinkle;
          void main() {
            float d = length(gl_PointCoord - 0.5) * 2.0;
            float core = 1.0 - smoothstep(0.0, 1.0, d);
            float alpha = core * core * vTwinkle * uOpacity;
            vec3 col = mix(vec3(0.74, 0.90, 1.0), vec3(1.0, 0.98, 0.90), vTwinkle);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      this.starfieldPoints = new THREE.Points(starGeo, this.starfieldMat);
      this.envGroup.add(this.starfieldPoints);
    }

    // 4. Distant floating multi-faceted crystalline iceberg clusters framing the arena
    const bergMat = new THREE.MeshPhysicalMaterial({
      color: 0x6cd8ff,
      emissive: 0x0b3860,
      emissiveIntensity: 0.36,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.hdTextures.crystalRoughness,
      roughness: 0.12,
      metalness: 0.1,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      iridescence: 0.46,
      iridescenceIOR: 1.31,
      envMapIntensity: 1.55,
      flatShading: true,
    });
    const softGlowTex = this.createSoftCircleTexture();
    const bergGlowMat = new THREE.MeshBasicMaterial({
      color: 0x3ce8ff,
      map: softGlowTex,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bergCount = 14;
    for (let i = 0; i < bergCount; i++) {
      const ang = (i / bergCount) * Math.PI * 2 + (i % 2) * 0.14;
      const dist = 20.8 + (i % 3) * 5.2;
      const r = 1.45 + (i % 4) * 0.55;
      const h = 2.6 + (i % 3) * 1.5;

      const cluster = new THREE.Group();
      const mainPeak = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), bergMat);
      mainPeak.position.y = h * 0.32;
      cluster.add(mainPeak);

      const shard1 = new THREE.Mesh(new THREE.ConeGeometry(r * 0.58, h * 0.68, 5), bergMat);
      shard1.position.set(r * 0.62, h * 0.16, r * 0.22);
      shard1.rotation.set(0.18, 0.4, -0.26);
      cluster.add(shard1);

      const shard2 = new THREE.Mesh(new THREE.ConeGeometry(r * 0.48, h * 0.52, 5), bergMat);
      shard2.position.set(-r * 0.55, h * 0.12, -r * 0.3);
      shard2.rotation.set(-0.2, -0.5, 0.32);
      cluster.add(shard2);

      // Soft feathered glacial glow under each floating iceberg
      const waterGlow = new THREE.Mesh(new THREE.PlaneGeometry(r * 3.2, r * 3.2), bergGlowMat);
      waterGlow.rotation.x = -Math.PI / 2;
      waterGlow.position.y = -0.32;
      cluster.add(waterGlow);

      const baseY = -3.7 + (i % 3) * 0.35;
      cluster.position.set(Math.cos(ang) * dist, baseY, Math.sin(ang) * dist);
      cluster.rotation.y = ang * 1.7;
      this.mazeEnvExtras.add(cluster);
      this.icebergs.push({
        mesh: cluster,
        baseY,
        phase: i * 0.9,
        speed: 0.55 + (i % 3) * 0.18,
        tiltAmp: 0.035 + (i % 3) * 0.015,
      });
    }

    // 4b. Floating luminous crystalline prism clusters gently orbiting around the labyrinth
    const floatingCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x86f7ff,
      emissive: 0x1692d4,
      emissiveIntensity: 0.78,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.08,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.55,
      iridescenceIOR: 1.33,
      envMapIntensity: 1.65,
      flatShading: true,
    });
    const floatingCoreMat = new THREE.MeshBasicMaterial({
      color: 0x7effec,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const crystalCount = 8;
    for (let i = 0; i < crystalCount; i++) {
      const orbitAngle = (i / crystalCount) * Math.PI * 2 + 0.28;
      const orbitRadius = 15.8 + (i % 3) * 2.1;
      const baseY = -0.6 + (i % 3) * 1.35;

      const cGroup = new THREE.Group();
      const s = 0.55 + (i % 3) * 0.22;
      const mainPrism = new THREE.Mesh(new THREE.OctahedronGeometry(s, 0), floatingCrystalMat);
      mainPrism.scale.set(0.72, 1.85, 0.72);
      cGroup.add(mainPrism);

      const mini1 = new THREE.Mesh(new THREE.OctahedronGeometry(s * 0.48, 0), floatingCrystalMat);
      mini1.scale.set(0.65, 1.6, 0.65);
      mini1.position.set(s * 0.72, -s * 0.22, s * 0.24);
      mini1.rotation.set(0.28, 0.5, -0.35);
      cGroup.add(mini1);

      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(s * 1.05, 0.032, 6, 20), floatingCoreMat);
      haloRing.rotation.x = Math.PI * 0.42;
      haloRing.rotation.y = 0.35;
      cGroup.add(haloRing);

      cGroup.position.set(Math.cos(orbitAngle) * orbitRadius, baseY, Math.sin(orbitAngle) * orbitRadius);
      this.mazeEnvExtras.add(cGroup);
      this.floatingCrystals.push({
        mesh: cGroup,
        baseY,
        orbitAngle,
        orbitRadius,
        orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.045 + (i % 3) * 0.015),
        bobPhase: i * 1.15,
        spinSpeed: (i % 2 === 0 ? 0.55 : -0.48) + (i % 3) * 0.12,
      });
    }

    // 5. Three depth-layered 3D snow & diamond-dust flurries (Near bokeh, Mid swirling, Far atmospheric)
    const createSnowLayer = (
      count: number,
      spreadXZ: number,
      yMin: number,
      yMax: number,
      size: number,
      opacity: number,
      colorHex: number
    ): THREE.Points => {
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        positions[i * 3] = (Math.random() - 0.5) * spreadXZ;
        positions[i * 3 + 1] = yMin + Math.random() * (yMax - yMin);
        positions[i * 3 + 2] = (Math.random() - 0.5) * spreadXZ;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: colorHex,
        map: softGlowTex,
        size,
        transparent: true,
        opacity,
        depthWrite: false,
        alphaTest: 0.02,
        blending: THREE.AdditiveBlending,
      });
      const pts = new THREE.Points(geo, mat);
      this.envGroup.add(pts);
      return pts;
    };

    // Near foreground soft bokeh flakes
    this.snowNearPoints = createSnowLayer(55, 34, 2, 22, 0.72, 0.62, 0xf2fdff);
    // Midground wind-curled snowflakes
    this.snowMidPoints = createSnowLayer(190, 46, -1.5, 22, 0.40, 0.78, 0xd8f8ff);
    // Far shimmering atmospheric diamond-dust frost
    this.snowFarPoints = createSnowLayer(210, 62, -3.0, 24, 0.22, 0.64, 0x9eeeff);
  }

  private buildBasePlatform(): void {
    const mazeR = MAZE_UNIT_RADIUS * WORLD_SCALE;

    // Main crystalline circular ice floor disc
    const discGeo = new THREE.CylinderGeometry(mazeR + 0.35, mazeR + 0.75, 0.9, 72);
    const disc = new THREE.Mesh(discGeo, this.iceFloorMat);
    disc.position.y = -0.45;
    disc.receiveShadow = true;
    this.mazeGroup.add(disc);

    // Lower glacier pedestal under the ice disc for rich 3D silhouette
    const underGeo = new THREE.CylinderGeometry(mazeR + 0.65, mazeR * 0.84, 1.8, 36);
    const underMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b335a,
      emissive: 0x041a34,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.14,
      clearcoat: 0.5,
      flatShading: true,
    });
    const under = new THREE.Mesh(underGeo, underMat);
    under.position.y = -1.78;
    this.mazeGroup.add(under);

    // Glowing outer glacial crystal bezel ring framing the labyrinth
    const bezelGeo = new THREE.TorusGeometry(mazeR + 0.48, 0.15, 14, 96);
    const bezelMat = new THREE.MeshPhysicalMaterial({
      color: 0x9cf6ff,
      emissive: 0x22c8ff,
      emissiveIntensity: 1.28,
      roughness: 0.12,
      metalness: 0.35,
      clearcoat: 1.0,
      iridescence: 0.52,
    });
    const bezel = new THREE.Mesh(bezelGeo, bezelMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.y = 0.04;
    this.mazeGroup.add(bezel);

    // Subtle secondary under-rim aurora trim ring
    const trimGeo = new THREE.TorusGeometry(mazeR + 0.68, 0.06, 8, 96);
    const trimMat = new THREE.MeshBasicMaterial({
      color: 0x4effdc,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = -0.58;
    this.mazeGroup.add(trim);

    this.buildPerimeterProps(mazeR);
  }

  /**
   * Builds the Endless Blizzard collapsing-ring abyss shader overlay and crumbling ice-chunk rim
   * that visibly fractures and swallows outer rings behind the penguin!
   */
  private buildBlizzardCollapseOverlay(): void {
    const mazeR = MAZE_UNIT_RADIUS * WORLD_SCALE + 0.5;
    const planeGeo = new THREE.CircleGeometry(mazeR, 72);
    planeGeo.rotateX(-Math.PI / 2);

    this.blizzardCollapseMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCollapseR: { value: mazeR + 1.0 },
      },
      vertexShader: `
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uCollapseR;
        varying vec3 vLocalPos;
        void main() {
          float r = length(vLocalPos.xz);
          float ang = atan(vLocalPos.z, vLocalPos.x);
          // Jagged cracking edge modulation
          float jag = sin(ang * 14.0 + uTime * 2.2) * 0.14 + cos(ang * 23.0 - uTime * 3.1) * 0.08;
          float edgeR = uCollapseR + jag;

          // Warning fracture zone just inside the collapsing rim
          float crackBand = smoothstep(edgeR - 1.35, edgeR - 0.05, r) * (1.0 - smoothstep(edgeR - 0.05, edgeR + 0.12, r));
          float fissure = pow(0.5 + 0.5 * sin(ang * 32.0 + r * 6.5 - uTime * 4.5), 3.0);

          // Swallowed dark blizzard abyss outside edgeR
          float abyssMask = smoothstep(edgeR - 0.08, edgeR + 0.25, r);
          float swirl = 0.5 + 0.5 * sin(ang * 6.0 + r * 1.4 - uTime * 2.6);
          vec3 abyssCol = mix(vec3(0.015, 0.035, 0.10), vec3(0.08, 0.18, 0.36), swirl * 0.45);
          vec3 crackCol = mix(vec3(0.28, 0.92, 1.0), vec3(1.0, 0.36, 0.54), 0.5 + 0.5 * sin(uTime * 8.0));

          vec3 col = abyssCol * abyssMask + crackCol * crackBand * (0.65 + fissure * 0.85);
          float alpha = clamp(abyssMask * 0.88 + crackBand * 0.82, 0.0, 0.94);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const overlayMesh = new THREE.Mesh(planeGeo, this.blizzardCollapseMat);
    overlayMesh.position.y = 0.055;
    this.blizzardCollapseGroup.add(overlayMesh);

    // 18 crumbling glacial debris chunks tumbling along the collapsing rim
    const chunkGeo = new THREE.DodecahedronGeometry(0.36, 0);
    const chunkMat = new THREE.MeshPhysicalMaterial({
      color: 0x7ef2ff,
      emissive: 0x2268a8,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.12,
      flatShading: true,
    });
    this.blizzardCollapseChunks = [];
    const count = 18;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(chunkGeo, chunkMat);
      m.scale.set(0.9 + (i % 3) * 0.3, 0.55 + (i % 2) * 0.25, 0.85 + ((i + 1) % 3) * 0.25);
      this.blizzardCollapseGroup.add(m);
      this.blizzardCollapseChunks.push({
        mesh: m,
        angle: (i / count) * Math.PI * 2,
        phase: i * 0.73,
        speed: 0.85 + (i % 4) * 0.22,
      });
    }
    this.blizzardCollapseGroup.visible = false;
  }

  /**
   * Smoothly applies the dynamic Day-Night Cycle & Shimmering Aurora Borealis atmosphere
   * across the sky dome, fog, directional/hemisphere/rim lights, starfield, aurora ribbons,
   * and crystalline maze ring tinting without toggling light counts or fog (zero shader recompiles).
   */
  public applyDayNightCycle(cyclePos: number): BlendedDayNightState {
    const st = evaluateDayNightCycle(cyclePos, this.dayNightState);
    if (this.isSnowboardMode) {
      return st;
    }

    if (this.auroraMat) {
      this.auroraMat.uniforms.uZenithColor.value.copy(st.zenith);
      this.auroraMat.uniforms.uMidColor.value.copy(st.mid);
      this.auroraMat.uniforms.uHorizonColor.value.copy(st.horizon);
      this.auroraMat.uniforms.uAuroraStrength.value = st.auroraStrength * 0.92;
      this.auroraMat.uniforms.uSunStrength.value = st.sunStrength;
      this.auroraMat.uniforms.uSunColor.value.copy(st.sunColor);
      this.auroraMat.uniforms.uSunDir.value.copy(st.sunDir);
    }

    for (let i = 0; i < this.auroraRibbonMats.length; i++) {
      const baseOp = i < 2 ? 0.34 : 0.28;
      this.auroraRibbonMats[i].uniforms.uOpacity.value = baseOp * st.auroraStrength;
    }
    if (this.starfieldMat) {
      this.starfieldMat.uniforms.uOpacity.value = st.starStrength * 0.95;
    }

    // Subtle blizzard fog thickening when Endless Blizzard storm escalates
    const stormFogBoost = this.blizzardCollapseActive ? this.blizzardStormIntensity * 0.0045 : 0;
    this.fog.color.copy(st.fog);
    if (this.blizzardCollapseActive && this.blizzardStormIntensity > 0.1) {
      this.fog.color.lerp(new THREE.Color(0x88bddc), this.blizzardStormIntensity * 0.25);
    }
    this.fog.density = st.fogDensity + stormFogBoost;

    this.hemiLight.color.copy(st.hemiSky);
    this.hemiLight.groundColor.copy(st.hemiGround);
    this.hemiLight.intensity = st.hemiIntensity;

    this.keyLight.color.copy(st.keyColor);
    this.keyLight.intensity = st.keyIntensity;
    this.keyLight.position.copy(st.keyPos);

    this.iceFloorMat.color.copy(st.iceFloorTint);
    this.iceWallMat.color.copy(st.iceWallTint);
    this.iceWallMat.emissive.copy(st.iceWallEmissive);
    this.iceWallMat.emissiveIntensity = st.iceWallEmissiveIntensity;
    this.renderer.toneMappingExposure = st.exposure;

    return st;
  }

  public getDayNightState(): BlendedDayNightState {
    return this.dayNightState;
  }

  public setEndlessBlizzardVisuals(active: boolean, collapseRadius: number, blizzardIntensity: number): void {
    this.blizzardCollapseActive = active;
    this.blizzardCollapseRadius = collapseRadius;
    this.blizzardStormIntensity = active ? Math.max(0, Math.min(1, blizzardIntensity)) : 0;
    this.blizzardCollapseGroup.visible = active;
    if (this.blizzardCollapseMat) {
      this.blizzardCollapseMat.uniforms.uCollapseR.value = collapseRadius * WORLD_SCALE;
    }
  }

  /**
   * Builds detailed 3D environmental props around the labyrinth perimeter:
   * sculpted faceted crystal pillars, hanging glacial icicles beneath the rim,
   * and windswept 3D snowdrifts catching the aurora lighting.
   */
  private buildPerimeterProps(mazeR: number): void {
    const propsGroup = new THREE.Group();
    propsGroup.name = 'perimeterProps';

    // Shared PBR materials for crisp detail with minimal draw-state switches
    const crystalPillarMat = new THREE.MeshPhysicalMaterial({
      color: 0x7ef4ff,
      emissive: 0x1298d8,
      emissiveIntensity: 0.88,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: this.hdTextures.crystalRoughness,
      roughness: 0.09,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.62,
      iridescenceIOR: 1.33,
      envMapIntensity: 1.65,
      flatShading: true,
    });

    const auroraCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x56ffde,
      emissive: 0x12c8a8,
      emissiveIntensity: 1.12,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: this.hdTextures.crystalRoughness,
      roughness: 0.08,
      metalness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.68,
      iridescenceIOR: 1.33,
      envMapIntensity: 1.7,
      flatShading: true,
    });

    const icicleMat = new THREE.MeshPhysicalMaterial({
      color: 0xb4f6ff,
      emissive: 0x166ea8,
      emissiveIntensity: 0.48,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughness: 0.10,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.45,
      envMapIntensity: 1.45,
      flatShading: true,
    });

    const snowdriftMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6f8ff,
      map: this.hdTextures.snowAlbedo,
      normalMap: this.hdTextures.snowNormal,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughnessMap: this.hdTextures.snowRoughness,
      roughness: 0.46,
      metalness: 0.02,
      clearcoat: 0.32,
      clearcoatRoughness: 0.25,
      emissive: 0x0b2a4a,
      emissiveIntensity: 0.18,
    });

    const pillarHaloMat = new THREE.MeshBasicMaterial({
      color: 0x5effea,
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Shared base geometries
    const hexPillarGeo = new THREE.CylinderGeometry(0.14, 0.34, 1.0, 6);
    const spireTipGeo = new THREE.ConeGeometry(0.14, 0.55, 6);
    const shardGeo = new THREE.ConeGeometry(0.20, 1.0, 5);
    const icicleGeo = new THREE.ConeGeometry(0.16, 1.0, 5);
    const driftGeo = new THREE.IcosahedronGeometry(0.65, 2);
    const haloGeo = new THREE.RingGeometry(0.32, 0.52, 6);

    // 1. 12 Sculpted Faceted 3D Crystal Pillar Clusters framing the outer glacier rim
    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const ang = (i / pillarCount) * Math.PI * 2 + 0.13;
      const rad = mazeR + 0.86 + (i % 2) * 0.14;
      const cluster = new THREE.Group();
      const useAurora = i % 3 === 0;
      const mat = useAurora ? auroraCrystalMat : crystalPillarMat;
      const mainH = 1.45 + (i % 3) * 0.48;

      // Main faceted hexagonal obelisk shaft + pointed prism crown
      const shaft = new THREE.Mesh(hexPillarGeo, mat);
      shaft.scale.set(1, mainH, 1);
      shaft.position.y = mainH * 0.5 - 0.18;
      shaft.rotation.y = i * 0.6;
      cluster.add(shaft);

      const tip = new THREE.Mesh(spireTipGeo, mat);
      tip.position.y = mainH - 0.18 + 0.27;
      tip.rotation.y = i * 0.6;
      cluster.add(tip);

      // Two angled satellite crystal shards jutting out from the pillar base
      const s1H = mainH * 0.62;
      const s1 = new THREE.Mesh(shardGeo, useAurora ? crystalPillarMat : auroraCrystalMat);
      s1.scale.set(0.95, s1H, 0.95);
      s1.position.set(0.30, s1H * 0.42 - 0.14, 0.16);
      s1.rotation.set(0.24, 0.4, -0.34);
      cluster.add(s1);

      const s2H = mainH * 0.48;
      const s2 = new THREE.Mesh(shardGeo, mat);
      s2.scale.set(0.82, s2H, 0.82);
      s2.position.set(-0.28, s2H * 0.4 - 0.15, -0.14);
      s2.rotation.set(-0.22, -0.5, 0.36);
      cluster.add(s2);

      // Luminous hexagonal aurora frost ring at pillar base
      const halo = new THREE.Mesh(haloGeo, pillarHaloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.03;
      cluster.add(halo);

      cluster.position.set(Math.cos(ang) * rad, 0.0, Math.sin(ang) * rad);
      cluster.rotation.y = -ang + Math.PI * 0.5;
      propsGroup.add(cluster);
    }

    // 2. 42 Sculpted 3D Hanging Glacial Icicles beneath the outer rim lip
    const icicleCount = 42;
    for (let i = 0; i < icicleCount; i++) {
      const ang = (i / icicleCount) * Math.PI * 2 + (i % 3) * 0.018;
      const rad = mazeR + 0.54 + (i % 2) * 0.14;
      const len = 0.72 + ((i * 7) % 11) * 0.15;
      const widthScale = 0.68 + ((i * 5) % 7) * 0.12;

      const icicle = new THREE.Mesh(icicleGeo, icicleMat);
      // Invert cone so point hangs downward into the arctic aurora abyss
      icicle.rotation.x = Math.PI;
      icicle.rotation.y = i * 0.9;
      icicle.scale.set(widthScale, len, widthScale);
      icicle.position.set(Math.cos(ang) * rad, -0.52 - len * 0.48, Math.sin(ang) * rad);
      propsGroup.add(icicle);
    }

    // 3. 18 Sculpted Windswept 3D Snowdrifts nestled along the perimeter ledge
    const driftCount = 18;
    for (let i = 0; i < driftCount; i++) {
      const ang = (i / driftCount) * Math.PI * 2 + 0.07;
      const rad = mazeR + 0.64 + (i % 2) * 0.10;
      const driftGroup = new THREE.Group();

      const mainLobe = new THREE.Mesh(driftGeo, snowdriftMat);
      mainLobe.scale.set(1.35 + (i % 3) * 0.25, 0.38 + (i % 2) * 0.12, 0.72);
      mainLobe.position.y = -0.04;
      driftGroup.add(mainLobe);

      const sideLobe = new THREE.Mesh(driftGeo, snowdriftMat);
      sideLobe.scale.set(0.85, 0.28, 0.58);
      sideLobe.position.set(0.55, -0.07, 0.06);
      driftGroup.add(sideLobe);

      driftGroup.position.set(Math.cos(ang) * rad, 0.02, Math.sin(ang) * rad);
      driftGroup.rotation.y = -ang + Math.PI * 0.5;
      propsGroup.add(driftGroup);
    }

    this.mazeGroup.add(propsGroup);
  }

  private createSnowboardDeck(): THREE.Group {
    const g = new THREE.Group();
    // Sleek crystalline snowboard deck with upturned nose and tail
    const deckMat = new THREE.MeshPhysicalMaterial({
      color: 0x16b8f5,
      emissive: 0x0b5f8a,
      emissiveIntensity: 0.45,
      roughness: 0.16,
      metalness: 0.25,
      clearcoat: 1.0,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0x6ef7d2,
      emissive: 0x26e5c2,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });

    const boardLen = 1.95;
    const boardW = 0.56;
    const deckGeo = new THREE.BoxGeometry(boardW, 0.08, boardLen);
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.y = 0.05;
    deck.castShadow = true;
    g.add(deck);

    // Rounded upturned nose (-Z is downhill forward) & tail (+Z)
    const tipGeo = new THREE.CylinderGeometry(boardW * 0.5, boardW * 0.5, 0.08, 14);
    const nose = new THREE.Mesh(tipGeo, deckMat);
    nose.position.set(0, 0.12, -boardLen * 0.5 - 0.05);
    nose.rotation.x = 0.28;
    g.add(nose);

    const tail = new THREE.Mesh(tipGeo, deckMat);
    tail.position.set(0, 0.11, boardLen * 0.5 + 0.05);
    tail.rotation.x = -0.22;
    g.add(tail);

    // Glowing racing stripe along the board
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, boardLen * 0.96), stripeMat);
    stripe.position.y = 0.055;
    g.add(stripe);

    return g;
  }

  private buildSnowboardEnvironment(): void {
    // 1. Long glistening high-definition snow & ice downhill slope surface
    this.snowboardSlopeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xe6f8ff),
      map: this.hdTextures.snowAlbedo,
      normalMap: this.hdTextures.snowNormal,
      normalScale: new THREE.Vector2(0.72, 0.72),
      roughnessMap: this.hdTextures.snowRoughness,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.25,
    });

    const trackW = SNOWBOARD_TRACK_HALF_WIDTH * 2 + 2.4;
    const trackLen = 160;
    const slopeGeo = new THREE.PlaneGeometry(trackW, trackLen);
    const slope = new THREE.Mesh(slopeGeo, this.snowboardSlopeMat);
    slope.rotation.x = -Math.PI / 2;
    slope.position.set(0, 0, -56);
    slope.receiveShadow = true;
    this.snowboardGroup.add(slope);

    // 2. Luminous side guide rails & snowbanks framing the downhill run
    this.snowboardRailMat = new THREE.MeshStandardMaterial({
      color: 0x62f2ff,
      emissive: 0x18a8e8,
      emissiveIntensity: 1.1,
      roughness: 0.18,
    });
    this.snowboardBankMat = new THREE.MeshStandardMaterial({
      color: 0xb2e4fa,
      normalMap: this.hdTextures.snowNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: this.hdTextures.snowRoughness,
      roughness: 0.55,
      flatShading: true,
    });

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, trackLen), this.snowboardRailMat);
      rail.position.set(side * (SNOWBOARD_TRACK_HALF_WIDTH + 0.55), 0.16, -56);
      this.snowboardGroup.add(rail);

      const bank = new THREE.Mesh(new THREE.BoxGeometry(6.5, 2.2, trackLen), this.snowboardBankMat);
      bank.position.set(side * (SNOWBOARD_TRACK_HALF_WIDTH + 4.0), 0.7, -56);
      bank.rotation.z = side * 0.24;
      this.snowboardGroup.add(bank);
    }

    // 3. Scrolling decorative border pine trees & ice spires outside the rails
    const count = 26;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -128 + (i / count) * 145;
      const decor = i % 3 === 0 ? this.createIceCrystalSpire(1.35) : this.createArcticPineMesh(1.15);
      decor.position.set(side * (SNOWBOARD_TRACK_HALF_WIDTH + 2.1 + (i % 3) * 0.85), 0.35, z);
      this.snowboardGroup.add(decor);
      this.snowboardSceneryItems.push(decor);
    }

    // 4. Celebratory Aurora Finish Arch
    const arch = new THREE.Group();
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x8ef5ff,
      emissive: 0x18c4e8,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xffe27a,
      emissive: 0xf5a623,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });
    const span = SNOWBOARD_TRACK_HALF_WIDTH * 2 + 1.2;
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 5.4, 12), pillarMat);
      p.position.set(side * (SNOWBOARD_TRACK_HALF_WIDTH + 0.4), 2.7, 0);
      arch.add(p);
    }
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(span, 0.95, 0.6), bannerMat);
    crossbar.position.set(0, 5.1, 0);
    arch.add(crossbar);
    const finishStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(SNOWBOARD_TRACK_HALF_WIDTH * 2, 1.8),
      new THREE.MeshBasicMaterial({ color: 0x6ef7d2, transparent: true, opacity: 0.75 })
    );
    finishStrip.rotation.x = -Math.PI / 2;
    finishStrip.position.y = 0.04;
    arch.add(finishStrip);
    arch.visible = false;
    this.snowboardFinishArch = arch;
    this.snowboardGroup.add(arch);

    // 5. Massive Rolling 3D Avalanche Wall & Churning Snow Spray
    this.buildAvalancheWall(trackW);

    // 6. Weather-responsive Snowfall / Blizzard Particle Volume
    this.buildWeatherSnow();
  }

  private buildAvalancheWall(trackW: number): void {
    const wallWidth = trackW + 7.5;
    const snowWallMat = new THREE.MeshStandardMaterial({
      color: 0xe6f6ff,
      emissive: 0x1c4568,
      emissiveIntensity: 0.2,
      roughness: 0.58,
      metalness: 0.02,
      flatShading: true,
    });
    const crestMat = new THREE.MeshStandardMaterial({
      color: 0xcbe8fa,
      emissive: 0x24567e,
      emissiveIntensity: 0.25,
      roughness: 0.52,
      flatShading: true,
    });
    const iceChunkMat = new THREE.MeshPhysicalMaterial({
      color: 0x52e2ff,
      emissive: 0x1478be,
      emissiveIntensity: 0.55,
      roughness: 0.18,
      flatShading: true,
    });

    // Huge rolling horizontal snow barrel spanning the entire mountain chute (sculpted height so camera sees cleanly over it!)
    const coreGeo = new THREE.CylinderGeometry(1.18, 1.18, wallWidth, 14, 1);
    coreGeo.rotateZ(Math.PI / 2);
    const core = new THREE.Mesh(coreGeo, snowWallMat);
    core.position.set(0, 0.95, 1.0);
    core.castShadow = true;
    core.receiveShadow = true;
    this.avalancheCoreCylinder = core;
    this.avalancheGroup.add(core);

    // Sculpted curling snow wave: churning foam along center behind penguin + towering snow walls on the flanks
    const billowGeo = new THREE.IcosahedronGeometry(1.05, 1);
    const surgeGeo = new THREE.DodecahedronGeometry(0.78, 0);
    const chunkGeo = new THREE.OctahedronGeometry(0.46, 0);

    const billowCount = 15;
    for (let i = 0; i < billowCount; i++) {
      const t = i / (billowCount - 1) - 0.5; // -0.5 .. +0.5
      const absT = Math.abs(t) * 2; // 0 at center .. 1 at outer flanks
      const bx = t * (wallWidth - 1.5);

      // Lower roaring leading surge right along the snow surface
      const surge = new THREE.Mesh(surgeGeo, crestMat);
      const sy = 0.62 + absT * 0.55 + (i % 3) * 0.12;
      const sz = -0.55 + (i % 2) * 0.35;
      surge.position.set(bx, sy, sz);
      surge.scale.set(1.22, 0.78 + absT * 0.35, 1.05);
      surge.castShadow = true;
      this.avalancheGroup.add(surge);
      this.avalancheBillows.push({
        mesh: surge,
        baseX: bx,
        baseY: sy,
        baseZ: sz,
        phase: i * 0.72,
        spinSpeed: 3.6 + (i % 3) * 0.6,
      });

      // Rolling upper wave crest: low-profile in the center corridor, towering high on the left/right canyon flanks!
      const crest = new THREE.Mesh(billowGeo, snowWallMat);
      const flankLift = Math.pow(absT, 1.65) * 2.4;
      const cy = 1.28 + flankLift + (i % 2) * 0.2;
      const cz = 0.75 + (i % 3) * 0.25;
      const crestScale = 0.88 + absT * 0.68;
      crest.position.set(bx * 0.96, cy, cz);
      crest.scale.set(crestScale * 1.12, crestScale, crestScale);
      crest.castShadow = true;
      this.avalancheGroup.add(crest);
      this.avalancheBillows.push({
        mesh: crest,
        baseX: bx * 0.96,
        baseY: cy,
        baseZ: cz,
        phase: i * 1.15 + 1.4,
        spinSpeed: 2.6 + (i % 4) * 0.45,
      });

      // Embedded glinting ice chunks tumbling inside the leading edge
      if (i % 2 === 0) {
        const chunk = new THREE.Mesh(chunkGeo, iceChunkMat);
        const ix = bx * 0.88;
        const iy = 0.95 + absT * 0.85 + (i % 3) * 0.18;
        const iz = -0.78;
        chunk.position.set(ix, iy, iz);
        this.avalancheGroup.add(chunk);
        this.avalancheBillows.push({
          mesh: chunk,
          baseX: ix,
          baseY: iy,
          baseZ: iz,
          phase: i * 0.95 + 2.3,
          spinSpeed: 5.2,
        });
      }
    }

    // Churning billowing snow spray erupting forward from the avalanche wall
    const sprayCount = 220;
    const positions = new Float32Array(sprayCount * 3);
    const vels = new Float32Array(sprayCount * 3);
    for (let i = 0; i < sprayCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * wallWidth * 0.92;
      positions[i * 3 + 1] = Math.random() * 2.6;
      positions[i * 3 + 2] = -Math.random() * 2.8;
      vels[i * 3] = (Math.random() - 0.5) * 3.0;
      vels[i * 3 + 1] = 1.4 + Math.random() * 2.6;
      vels[i * 3 + 2] = -(2.4 + Math.random() * 5.2);
    }
    const softCircleTex = this.createSoftCircleTexture();

    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const sprayMat = new THREE.PointsMaterial({
      color: 0xeef9ff,
      map: softCircleTex,
      size: 0.65,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      alphaTest: 0.02,
    });
    this.avalancheSprayPoints = new THREE.Points(sprayGeo, sprayMat);
    this.avalancheSprayVelocities = vels;
    this.avalancheGroup.add(this.avalancheSprayPoints);

    this.avalancheGroup.position.set(0, 0, 5.4);
    this.snowboardGroup.add(this.avalancheGroup);
  }

  private createSoftCircleTexture(): THREE.CanvasTexture {
    const size = 64;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
      grad.addColorStop(0.55, 'rgba(240, 250, 255, 0.72)');
      grad.addColorStop(1, 'rgba(240, 250, 255, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildWeatherSnow(): void {
    const count = 640;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 42;
      positions[i * 3 + 1] = Math.random() * 18;
      positions[i * 3 + 2] = -Math.random() * 95 + 16;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.weatherSnowMat = new THREE.PointsMaterial({
      color: 0xf4fbff,
      map: this.createSoftCircleTexture(),
      size: 0.36,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      alphaTest: 0.02,
    });
    this.weatherSnowPoints = new THREE.Points(geo, this.weatherSnowMat);
    this.snowboardGroup.add(this.weatherSnowPoints);
  }

  private createArcticPineMesh(scale = 1): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.24, 0.75, 7),
      new THREE.MeshStandardMaterial({ color: 0x5c3a24, roughness: 0.85 })
    );
    trunk.position.y = 0.35;
    trunk.castShadow = true;
    g.add(trunk);

    const foliageMat = new THREE.MeshStandardMaterial({
      color: 0x165e54,
      roughness: 0.6,
      flatShading: true,
    });
    const snowCapMat = new THREE.MeshStandardMaterial({
      color: 0xeef9ff,
      roughness: 0.35,
      flatShading: true,
    });

    const tiers = [
      { y: 1.05, r: 0.92, h: 1.15 },
      { y: 1.8, r: 0.7, h: 1.0 },
      { y: 2.42, r: 0.45, h: 0.82 },
    ];
    for (const t of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(t.r, t.h, 7), foliageMat);
      cone.position.y = t.y;
      cone.castShadow = true;
      g.add(cone);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(t.r * 0.62, t.h * 0.45, 7), snowCapMat);
      cap.position.y = t.y + t.h * 0.28;
      g.add(cap);
    }
    g.scale.setScalar(scale);
    return g;
  }

  private createIceCrystalSpire(scale = 1): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x74eeff,
      emissive: 0x1072a8,
      emissiveIntensity: 0.62,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.hdTextures.crystalRoughness,
      roughness: 0.12,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.4,
      envMapIntensity: 1.5,
      flatShading: true,
    });
    const main = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 6), mat);
    main.position.y = 1.1;
    main.castShadow = true;
    g.add(main);
    const side1 = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.3, 5), mat);
    side1.position.set(-0.42, 0.58, 0.18);
    side1.rotation.z = 0.28;
    g.add(side1);
    const side2 = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.1, 5), mat);
    side2.position.set(0.38, 0.5, -0.14);
    side2.rotation.z = -0.32;
    g.add(side2);
    g.scale.setScalar(scale);
    return g;
  }

  private createRollingSnowballMesh(radius: number): THREE.Group {
    const root = new THREE.Group();
    const body = new THREE.Group();
    body.name = 'snowballBody';
    body.position.y = radius;

    const snowMat = new THREE.MeshPhysicalMaterial({
      color: 0xeef9ff,
      emissive: 0x164a72,
      emissiveIntensity: 0.22,
      roughness: 0.36,
      metalness: 0.04,
      clearcoat: 0.45,
      flatShading: true,
    });
    const ridgeMat = new THREE.MeshStandardMaterial({
      color: 0xbce8ff,
      roughness: 0.42,
      flatShading: true,
    });
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x62f0ff,
      emissive: 0x18a6e8,
      emissiveIntensity: 0.75,
      roughness: 0.14,
      flatShading: true,
    });

    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, 2), snowMat);
    core.castShadow = true;
    core.receiveShadow = true;
    body.add(core);

    // Embedded snow lumps & glowing ice shards so rolling spin is unmistakably visible
    const lumpGeo = new THREE.DodecahedronGeometry(radius * 0.28, 0);
    const shardGeo = new THREE.OctahedronGeometry(radius * 0.22, 0);
    const dirs: [number, number, number][] = [
      [1, 0.2, 0],
      [-1, -0.2, 0],
      [0, 1, 0.2],
      [0, -1, -0.2],
      [0.2, 0, 1],
      [-0.2, 0, -1],
      [0.7, 0.7, 0.2],
      [-0.7, -0.7, -0.2],
    ];
    for (let i = 0; i < dirs.length; i++) {
      const [dx, dy, dz] = dirs[i];
      const len = Math.hypot(dx, dy, dz) || 1;
      const isShard = i % 2 === 0;
      const piece = new THREE.Mesh(isShard ? shardGeo : lumpGeo, isShard ? crystalMat : ridgeMat);
      const dist = radius * (isShard ? 0.92 : 0.84);
      piece.position.set((dx / len) * dist, (dy / len) * dist, (dz / len) * dist);
      piece.rotation.set(i * 0.7, i * 1.1, i * 0.5);
      body.add(piece);
    }
    root.add(body);

    // Ground shadow & subtle icy telegraph ring under the rolling snowball
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(radius * 0.95, 20),
      new THREE.MeshBasicMaterial({ color: 0x071830, transparent: true, opacity: 0.42 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    root.add(shadow);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.98, radius * 1.16, 24),
      new THREE.MeshBasicMaterial({
        color: 0x72f2ff,
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    root.add(ring);

    return root;
  }

  private createIcyLogBarrierMesh(halfWidth: number, angleY = 0): THREE.Group {
    const g = new THREE.Group();
    const fullLen = halfWidth * 2;

    const barkMat = new THREE.MeshStandardMaterial({
      color: 0x4b382e,
      roughness: 0.82,
      metalness: 0.05,
      flatShading: true,
    });
    const endCapMat = new THREE.MeshStandardMaterial({
      color: 0x9b7a62,
      roughness: 0.7,
    });
    const frostSnowMat = new THREE.MeshStandardMaterial({
      color: 0xeef9ff,
      roughness: 0.32,
      flatShading: true,
    });
    const iceCoatMat = new THREE.MeshPhysicalMaterial({
      color: 0x72eeff,
      emissive: 0x1690cc,
      emissiveIntensity: 0.62,
      roughness: 0.14,
      metalness: 0.1,
      clearcoat: 1.0,
      flatShading: true,
    });

    // Main horizontal frosted timber log
    const log = new THREE.Mesh(
      new THREE.CylinderGeometry(0.44, 0.48, fullLen, 10),
      barkMat
    );
    log.rotation.z = Math.PI / 2;
    log.position.y = 0.48;
    log.castShadow = true;
    log.receiveShadow = true;
    g.add(log);

    // Cut wood end-caps + frosty ice collar rings at both ends
    const capGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 10);
    const collarGeo = new THREE.TorusGeometry(0.47, 0.09, 7, 14);
    const chockGeo = new THREE.DodecahedronGeometry(0.48, 0);
    for (const side of [-1, 1]) {
      const endX = side * (halfWidth + 0.01);
      const cap = new THREE.Mesh(capGeo, endCapMat);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(endX, 0.48, 0);
      g.add(cap);

      const collar = new THREE.Mesh(collarGeo, iceCoatMat);
      collar.rotation.y = Math.PI / 2;
      collar.position.set(side * (halfWidth - 0.25), 0.48, 0);
      g.add(collar);

      // Grounded snow/ice support mounds at both ends
      const chock = new THREE.Mesh(chockGeo, frostSnowMat);
      chock.scale.set(1.05, 0.62, 1.25);
      chock.position.set(side * (halfWidth - 0.35), 0.22, 0);
      g.add(chock);
    }

    // Thick frosted snow ridge piled along the top of the log
    const snowRidge = new THREE.Mesh(
      new THREE.BoxGeometry(fullLen * 0.92, 0.22, 0.56),
      frostSnowMat
    );
    snowRidge.position.set(0, 0.88, 0);
    snowRidge.castShadow = true;
    g.add(snowRidge);

    // Glowing cyan ice crystal spikes & icicles along the front/top edges for clear readability
    const icicleGeo = new THREE.ConeGeometry(0.14, 0.48, 5);
    const spikeCount = Math.max(3, Math.floor(fullLen * 1.25));
    for (let i = 0; i < spikeCount; i++) {
      const t = spikeCount === 1 ? 0 : i / (spikeCount - 1) - 0.5;
      const sx = t * (fullLen * 0.84);
      const shard = new THREE.Mesh(icicleGeo, iceCoatMat);
      shard.position.set(sx, 0.96, i % 2 === 0 ? 0.16 : -0.14);
      shard.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.18;
      shard.scale.setScalar(0.8 + (i % 3) * 0.16);
      g.add(shard);
    }

    // Subtle ground highlight strip beneath the log so players judge jump timing cleanly
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(fullLen + 0.3, 1.35),
      new THREE.MeshBasicMaterial({
        color: 0x58e2ff,
        transparent: true,
        opacity: 0.28,
      })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.y = 0.025;
    g.add(strip);

    g.rotation.y = angleY;
    return g;
  }

  private createSnowboardObstacleMesh(obs: SnowboardObstacle): THREE.Object3D {
    const kind: SnowboardObstacleKind = obs.kind;
    if (kind === 'snowball') {
      return this.createRollingSnowballMesh(obs.radius ?? 1.12);
    }
    if (kind === 'icy_log') {
      return this.createIcyLogBarrierMesh(obs.halfWidth, obs.angleY ?? 0);
    }
    if (kind === 'pine') {
      return this.createArcticPineMesh(1.05);
    }
    if (kind === 'spikes') {
      return this.createIceCrystalSpire(0.95);
    }
    if (kind === 'boulder') {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.02, 0),
        new THREE.MeshPhysicalMaterial({
          color: 0x3b6e96,
          emissive: 0x0b2540,
          emissiveIntensity: 0.35,
          roughness: 0.42,
          flatShading: true,
        })
      );
      rock.scale.set(1.1, 0.85, 1.0);
      rock.position.y = 0.72;
      rock.castShadow = true;
      g.add(rock);

      const snow = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.68, 0),
        new THREE.MeshStandardMaterial({ color: 0xebf8ff, roughness: 0.35, flatShading: true })
      );
      snow.scale.set(1.15, 0.45, 1.05);
      snow.position.y = 1.28;
      g.add(snow);
      return g;
    }
    // crevasse: wide glowing dark glacial chasm across the slope
    const g = new THREE.Group();
    const w = obs.halfWidth * 2;
    const core = new THREE.Mesh(
      new THREE.PlaneGeometry(w, 2.3),
      new THREE.MeshBasicMaterial({ color: 0x030714 })
    );
    core.rotation.x = -Math.PI / 2;
    core.position.y = 0.03;
    g.add(core);

    const rim = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 0.45, 2.75),
      new THREE.MeshBasicMaterial({
        color: 0x5c46ff,
        transparent: true,
        opacity: 0.55,
      })
    );
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.02;
    g.add(rim);
    return g;
  }

  private createSpeedRampMesh(halfWidth: number): THREE.Group {
    const g = new THREE.Group();
    const rampMat = new THREE.MeshPhysicalMaterial({
      color: 0xffd95a,
      emissive: 0xe88a12,
      emissiveIntensity: 0.72,
      roughness: 0.2,
      clearcoat: 1.0,
    });
    const shape = new THREE.Shape();
    shape.moveTo(-2.1, 0);
    shape.lineTo(2.1, 0);
    shape.lineTo(-2.1, 1.05);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: halfWidth * 2,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    // Orient ramp so low entry edge faces +Z (toward approaching penguin) and high lip faces -Z
    geo.translate(0, 0, -halfWidth);
    geo.rotateY(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, rampMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);

    // Bright cyan chevron stripe along the rising slope facing the player
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(halfWidth * 1.4, 3.6),
      new THREE.MeshBasicMaterial({ color: 0x72fff2, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    stripe.position.set(0, 0.56, 0);
    stripe.rotation.x = -Math.PI / 2 - 0.245;
    g.add(stripe);
    return g;
  }

  private setMazeSnowVisible(visible: boolean): void {
    if (this.snowNearPoints) this.snowNearPoints.visible = visible;
    if (this.snowMidPoints) this.snowMidPoints.visible = visible;
    if (this.snowFarPoints) this.snowFarPoints.visible = visible;
  }

  private applyMazeAtmosphere(): void {
    this.scene.background = new THREE.Color(0x041022);
    this.fog.color.setHex(0x05152c);
    this.fog.density = 0.0088;

    this.hemiLight.color.setHex(0xb0e8ff);
    this.hemiLight.groundColor.setHex(0x091e3c);
    this.hemiLight.intensity = 1.12;

    this.keyLight.color.setHex(0xeefaff);
    this.keyLight.intensity = 2.25;
    this.keyLight.position.set(13, 26, 11);

    this.rimLight.color.setHex(0x3cfcd4);
    this.rimLight.intensity = 1.25;
    this.rimLight.position.set(-16, 13, -16);

    this.accentRimLight.color.setHex(0x7ad4ff);
    this.accentRimLight.intensity = 0.78;
    this.accentRimLight.position.set(16, 10, -17);

    this.baseBloomStrength = 0.24;
    this.syncBloomForQuality();
    this.renderer.toneMappingExposure = 1.04;
    this.scene.environmentIntensity =
      this.graphicsQuality === 'ultra' ? 0.92 : this.graphicsQuality === 'high' ? 0.78 : 0.65;

    if (this.auroraMat) {
      this.auroraMat.uniforms.uZenithColor.value.setHex(0x041022);
      this.auroraMat.uniforms.uMidColor.value.setHex(0x092246);
      this.auroraMat.uniforms.uHorizonColor.value.setHex(0x0f3b60);
      this.auroraMat.uniforms.uAuroraStrength.value = 0.78;
      this.auroraMat.uniforms.uSunStrength.value = 0.0;
    }
    this.mazeEnvExtras.visible = true;
    this.setMazeSnowVisible(true);
  }

  public applySnowboardWeather(weather: SnowboardWeather): void {
    this.currentWeather = weather;
    this.scene.environmentIntensity = 0.32;
    this.setMazeSnowVisible(false);

    if (weather === 'twilight_sunset') {
      // Twilight Sunset: warm orange/purple sky, dramatic low-angle long shadows
      this.scene.background = new THREE.Color(0x3a2048);
      this.fog.color.setHex(0x7c4460);
      this.fog.density = 0.0085;

      this.hemiLight.color.setHex(0xffc299);
      this.hemiLight.groundColor.setHex(0x362254);
      this.hemiLight.intensity = 1.35;

      // Low-angle warm sunset sun casting dramatic long shadows across the slope
      this.keyLight.color.setHex(0xff9c52);
      this.keyLight.intensity = 2.65;
      this.keyLight.position.set(-28, 9.5, -14);

      this.rimLight.color.setHex(0x8892ff);
      this.rimLight.intensity = 0.95;
      this.rimLight.position.set(18, 12, 10);

      this.bloomPass.strength = 0.28;
      this.renderer.toneMappingExposure = 1.06;

      if (this.auroraMat) {
        this.auroraMat.uniforms.uZenithColor.value.setHex(0x1c1240);
        this.auroraMat.uniforms.uMidColor.value.setHex(0x9a3d6a);
        this.auroraMat.uniforms.uHorizonColor.value.setHex(0xff8c48);
        this.auroraMat.uniforms.uAuroraStrength.value = 0.0;
        this.auroraMat.uniforms.uSunDir.value.set(-0.34, 0.14, -1.0).normalize();
        this.auroraMat.uniforms.uSunColor.value.setHex(0xffb85e);
        this.auroraMat.uniforms.uSunStrength.value = 1.0;
      }
      if (this.snowboardSlopeMat) {
        this.snowboardSlopeMat.color.setHex(0xf2d8cc);
      }
      if (this.snowboardRailMat) {
        this.snowboardRailMat.color.setHex(0xffb066);
        this.snowboardRailMat.emissive.setHex(0xf26430);
      }
      if (this.snowboardBankMat) {
        this.snowboardBankMat.color.setHex(0xc89eb8);
      }
      if (this.weatherSnowMat) {
        this.weatherSnowMat.color.setHex(0xffd8be);
        this.weatherSnowMat.size = 0.28;
        this.weatherSnowMat.opacity = 0.62;
      }
    } else if (weather === 'blinding_blizzard') {
      // Blinding Blizzard: dense blowing snow, moody storm fog, crisp readable rim-lit obstacles
      this.scene.background = new THREE.Color(0x466075);
      this.fog.color.setHex(0x6d8ca6);
      this.fog.density = 0.0195;

      this.hemiLight.color.setHex(0xb8d4ea);
      this.hemiLight.groundColor.setHex(0x22384e);
      this.hemiLight.intensity = 1.35;

      this.keyLight.color.setHex(0xcce6fa);
      this.keyLight.intensity = 1.65;
      this.keyLight.position.set(10, 22, 12);

      this.rimLight.color.setHex(0x5ef2ff);
      this.rimLight.intensity = 1.15;
      this.rimLight.position.set(-14, 14, -14);

      this.bloomPass.strength = 0.22;
      this.renderer.toneMappingExposure = 0.98;

      if (this.auroraMat) {
        this.auroraMat.uniforms.uZenithColor.value.setHex(0x1f3348);
        this.auroraMat.uniforms.uMidColor.value.setHex(0x4a6880);
        this.auroraMat.uniforms.uHorizonColor.value.setHex(0x7c9cb5);
        this.auroraMat.uniforms.uAuroraStrength.value = 0.0;
        this.auroraMat.uniforms.uSunStrength.value = 0.0;
      }
      if (this.snowboardSlopeMat) {
        this.snowboardSlopeMat.color.setHex(0xb8d4e6);
      }
      if (this.snowboardRailMat) {
        this.snowboardRailMat.color.setHex(0x62f7ff);
        this.snowboardRailMat.emissive.setHex(0x14c4ff);
      }
      if (this.snowboardBankMat) {
        this.snowboardBankMat.color.setHex(0x7ca2ba);
      }
      if (this.weatherSnowMat) {
        this.weatherSnowMat.color.setHex(0xf4fbff);
        this.weatherSnowMat.size = 0.36;
        this.weatherSnowMat.opacity = 0.88;
      }
    } else {
      // Crisp Alpine Day: vivid sunlit glacier blue sky & crisp readable snow
      this.scene.background = new THREE.Color(0x4696d8);
      this.fog.color.setHex(0x88c8ef);
      this.fog.density = 0.0068;

      this.hemiLight.color.setHex(0xd4f0ff);
      this.hemiLight.groundColor.setHex(0x3a6e9c);
      this.hemiLight.intensity = 1.38;

      this.keyLight.color.setHex(0xfff9ea);
      this.keyLight.intensity = 2.15;
      this.keyLight.position.set(16, 28, 12);

      this.rimLight.color.setHex(0x6ae8ff);
      this.rimLight.intensity = 0.78;
      this.rimLight.position.set(-16, 14, -14);

      this.bloomPass.strength = 0.18;
      this.renderer.toneMappingExposure = 0.96;

      if (this.auroraMat) {
        this.auroraMat.uniforms.uZenithColor.value.setHex(0x1862b0);
        this.auroraMat.uniforms.uMidColor.value.setHex(0x4fa6e2);
        this.auroraMat.uniforms.uHorizonColor.value.setHex(0xb2e4ff);
        this.auroraMat.uniforms.uAuroraStrength.value = 0.0;
        this.auroraMat.uniforms.uSunDir.value.set(0.28, 0.36, -1.0).normalize();
        this.auroraMat.uniforms.uSunColor.value.setHex(0xfff4d0);
        this.auroraMat.uniforms.uSunStrength.value = 0.78;
      }
      if (this.snowboardSlopeMat) {
        this.snowboardSlopeMat.color.setHex(0xd4eefa);
      }
      if (this.snowboardRailMat) {
        this.snowboardRailMat.color.setHex(0x52e8ff);
        this.snowboardRailMat.emissive.setHex(0x149ee0);
      }
      if (this.snowboardBankMat) {
        this.snowboardBankMat.color.setHex(0x9ed4f0);
      }
      if (this.weatherSnowMat) {
        this.weatherSnowMat.color.setHex(0xf4fcff);
        this.weatherSnowMat.size = 0.24;
        this.weatherSnowMat.opacity = 0.5;
      }
    }
  }

  public setSnowboardMode(enabled: boolean, run?: SnowboardRun): void {
    this.isSnowboardMode = enabled;
    this.mazeGroup.visible = !enabled;
    this.mazeEnvExtras.visible = !enabled;
    this.snowboardGroup.visible = enabled;
    if (this.snowboardDeck) {
      this.snowboardDeck.visible = enabled;
    }
    this.frostTrail.clear();

    if (enabled && run) {
      this.buildSnowboardCourse(run);
      this.applySnowboardWeather(run.weather);
      // Elevated chase camera cleanly frames the penguin, upcoming slope, AND rolling snow wall behind!
      this.camera.position.set(0, 8.2, 14.4);
      this.currentLook.set(0, 0.4, -9.2);
      this.camera.lookAt(this.currentLook);
      this.shieldAura.visible = false;
      this.speedAura.visible = false;
    } else {
      this.applyMazeAtmosphere();
      this.clearGroup(this.snowboardDynamicGroup);
      this.snowboardObstacleMeshes.clear();
      this.snowboardGemMeshes.clear();
      this.snowboardRampMeshes.clear();
      if (this.snowboardFinishArch) {
        this.snowboardFinishArch.visible = false;
      }
      this.penguinRoot.visible = true;
    }
  }

  private buildSnowboardCourse(run: SnowboardRun): void {
    this.clearGroup(this.snowboardDynamicGroup);
    this.snowboardObstacleMeshes.clear();
    this.snowboardGemMeshes.clear();
    this.snowboardRampMeshes.clear();

    for (const obs of run.obstacles) {
      const m = this.createSnowboardObstacleMesh(obs);
      m.position.set(obs.x, 0, obs.z);
      m.visible = obs.z > -120 && obs.z < 18;
      this.snowboardDynamicGroup.add(m);
      this.snowboardObstacleMeshes.set(obs.id, m);
    }

    for (const ramp of run.ramps) {
      const m = this.createSpeedRampMesh(ramp.halfWidth);
      m.position.set(ramp.x, 0, ramp.z);
      m.visible = ramp.z > -120 && ramp.z < 18;
      this.snowboardDynamicGroup.add(m);
      this.snowboardRampMeshes.set(ramp.id, m);
    }

    for (const gem of run.gems) {
      const holder = new THREE.Group();
      holder.position.set(gem.x, gem.y, gem.z);
      if (this.gemTemplate) {
        holder.add(this.gemTemplate.clone());
      } else {
        const fb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45, 0),
          new THREE.MeshStandardMaterial({
            color: 0x5eeeff,
            emissive: 0x22c8ff,
            emissiveIntensity: 1.2,
            roughness: 0.1,
          })
        );
        holder.add(fb);
      }
      holder.visible = gem.z > -120 && gem.z < 18;
      this.snowboardDynamicGroup.add(holder);
      this.snowboardGemMeshes.set(gem.id, holder);
    }
  }

  public updateSnowboardVisuals(run: SnowboardRun, dt: number): void {
    this.elapsed += dt;

    // Scroll snowy slope texture
    if (this.snowboardSlopeMat?.map) {
      this.snowboardSlopeMat.map.offset.y -= run.speed * dt * 0.15;
    }

    // Scroll border scenery
    const dz = run.speed * dt;
    for (const item of this.snowboardSceneryItems) {
      item.position.z += dz;
      if (item.position.z > 18) {
        item.position.z -= 145;
      }
    }

    // Animate Massive Rolling 3D Avalanche Wall right behind the penguin
    const distNorm = Math.max(0, Math.min(1, run.avalancheDistance / 46));
    // Map avalancheDistance [0..46m] -> visible Z [1.0..8.0] right behind penguin, cleanly below camera ray
    const targetWallZ = 1.0 + Math.pow(distNorm, 0.85) * 7.0;
    this.avalancheGroup.position.z += (targetWallZ - this.avalancheGroup.position.z) * Math.min(1, dt * 7.0);
    // Subtle menacing sway & swell as it closes in
    const danger = run.avalancheDanger;
    const scaleY = 1.0 + danger * 0.22;
    this.avalancheGroup.scale.set(1, scaleY, 1 + danger * 0.14);
    if (this.avalancheCoreCylinder) {
      this.avalancheCoreCylinder.rotation.x -= dt * (4.5 + run.avalancheSpeed * 0.08);
    }
    for (const b of this.avalancheBillows) {
      b.mesh.rotation.x -= dt * b.spinSpeed;
      b.mesh.rotation.z += dt * b.spinSpeed * 0.35;
      b.mesh.position.y = b.baseY + Math.sin(this.elapsed * 5.2 + b.phase) * 0.22;
      b.mesh.position.z = b.baseZ + Math.cos(this.elapsed * 4.4 + b.phase) * 0.18;
    }
    if (this.avalancheSprayPoints && this.avalancheSprayVelocities) {
      const pos = this.avalancheSprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const vels = this.avalancheSprayVelocities;
      const wallW = SNOWBOARD_TRACK_HALF_WIDTH * 2 + 7.5;
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i) + vels[i * 3] * dt;
        let y = pos.getY(i) + vels[i * 3 + 1] * dt;
        let z = pos.getZ(i) + vels[i * 3 + 2] * dt;
        vels[i * 3 + 1] -= 5.8 * dt;
        if (y < 0.05 || z < -5.2) {
          x = (Math.random() - 0.5) * wallW * 0.92;
          y = 0.4 + Math.random() * 1.9;
          z = -0.2 - Math.random() * 1.0;
          vels[i * 3] = (Math.random() - 0.5) * 3.0;
          vels[i * 3 + 1] = 1.5 + Math.random() * (2.4 + danger * 1.8);
          vels[i * 3 + 2] = -(2.4 + Math.random() * (4.8 + danger * 3.2));
        }
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
    }

    // Animate weather-specific snowfall / blinding blizzard particles
    if (this.weatherSnowPoints) {
      const pos = this.weatherSnowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const isBlizzard = this.currentWeather === 'blinding_blizzard';
      const windX = isBlizzard ? -19.5 : this.currentWeather === 'twilight_sunset' ? -2.8 : -1.2;
      const fallY = isBlizzard ? -7.2 : -2.6;
      const rushZ = dz * (isBlizzard ? 1.15 : 0.65);
      for (let i = 0; i < pos.count; i++) {
        let x = pos.getX(i) + (windX + Math.sin(this.elapsed * 2.4 + i) * (isBlizzard ? 3.5 : 0.6)) * dt;
        let y = pos.getY(i) + fallY * dt;
        let z = pos.getZ(i) + rushZ;
        if (y < 0 || z > 18 || x < -22 || x > 22) {
          x = (Math.random() - 0.5) * 42 + (isBlizzard ? 8 : 0);
          y = 12 + Math.random() * 8;
          z = -Math.random() * 92 + 6;
        }
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
    }

    // Sync obstacles, ramps, gems, and finish arch
    for (const obs of run.obstacles) {
      const m = this.snowboardObstacleMeshes.get(obs.id);
      if (!m) continue;
      m.position.x = obs.x;
      m.position.z = obs.z;
      m.visible = !obs.hit && obs.z > -125 && obs.z < 18;
      if (m.visible && obs.kind === 'snowball') {
        const body = m.getObjectByName('snowballBody');
        if (body) {
          body.rotation.x = obs.rollX ?? 0;
          body.rotation.z = obs.rollZ ?? 0;
        }
        // Subtle snow spray puffs behind rolling snowballs
        if (obs.z > -75 && obs.z < 8 && Math.random() < dt * 7.5) {
          this.spawnBurst(obs.x, 0.2, obs.z - 0.5, 1, 0xe8f9ff, 1.4, 0.36);
        }
      }
    }

    for (const ramp of run.ramps) {
      const m = this.snowboardRampMeshes.get(ramp.id);
      if (!m) continue;
      m.position.z = ramp.z;
      m.visible = ramp.z > -125 && ramp.z < 18;
    }

    for (const gem of run.gems) {
      const m = this.snowboardGemMeshes.get(gem.id);
      if (!m) continue;
      m.position.z = gem.z;
      m.visible = !gem.collected && gem.z > -125 && gem.z < 18;
      if (m.visible) {
        m.rotation.y = this.elapsed * 2.4 + gem.id * 0.6;
        m.position.y = gem.y + Math.sin(this.elapsed * 4 + gem.id) * 0.12;
      }
    }

    if (this.snowboardFinishArch) {
      this.snowboardFinishArch.position.z = run.finishLineZ;
      this.snowboardFinishArch.visible = run.finishLineZ > -135 && run.finishLineZ < 24;
    }

    // Update penguin riding the snowboard
    const blinkHide = run.invulnTimer > 0 && Math.floor(this.elapsed * 16) % 2 === 0;
    this.penguinRoot.visible = !blinkHide;
    this.penguinRoot.scale.setScalar(1);
    this.penguinRoot.position.set(run.playerX, run.playerY + 0.08, 0);
    // Face downhill (-Z is Math.PI yaw since penguin beak is +Z) + subtle carve yaw
    this.penguinRoot.rotation.y = Math.PI - run.carveAngle * 0.42;

    const airPitch = run.airborne ? THREE.MathUtils.clamp(-run.vy * 0.032, -0.35, 0.35) : 0.12;
    // Stylish 360-degree mid-air trick spin when clearing an obstacle!
    const trickSpinY = run.trickSpinTimer > 0 ? (1 - run.trickSpinTimer / 0.46) * Math.PI * 2 : 0;
    this.penguinTilt.rotation.set(airPitch, trickSpinY, -run.carveAngle * 0.42);

    const flapFreq = run.airborne ? 18 : 10 + Math.abs(run.carveAngle) * 8;
    if (this.flipperL) this.flipperL.rotation.z = Math.sin(this.elapsed * flapFreq) * 0.38;
    if (this.flipperR) this.flipperR.rotation.z = -Math.sin(this.elapsed * flapFreq) * 0.38;
    if (this.scarfTail) this.scarfTail.rotation.x = 0.25 + Math.sin(this.elapsed * 18) * 0.22;

    const boosted = run.boostRemaining > 0;
    this.speedAura.visible = boosted || run.comboCount >= 2;
    if (boosted) {
      this.speedAura.rotation.y = -this.elapsed * 5.2;
      this.penguinLight.color.setHex(0xffd250);
      this.penguinLight.intensity = 3.2;
    } else if (run.comboCount >= 2) {
      this.speedAura.rotation.y = -this.elapsed * 4.0;
      this.penguinLight.color.setHex(0x6ef7d2);
      this.penguinLight.intensity = 2.4;
    } else {
      this.penguinLight.color.setHex(0x62f2ff);
      this.penguinLight.intensity = 1.4;
    }

    // Sparkling frost trail behind the snowboard!
    const speedNorm = Math.min(1.2, run.speed / 44);
    const driftIntensity = Math.min(1.2, Math.abs(run.carveAngle) * 1.15 + (run.airborne ? 0.5 : 0));
    this.frostTrail.emitSlidingTrail(
      dt,
      run.playerX,
      run.playerY + 0.08,
      0.75,
      run.vx * 0.35,
      -run.speed * 0.15,
      speedNorm,
      driftIntensity,
      boosted || run.comboCount >= 2
    );
    this.frostTrail.update(dt, dz * 0.65);

    // Animate sky dome and burst particles
    if (this.auroraMat) {
      this.auroraMat.uniforms.uTime.value = this.elapsed;
    }
    this.updateBurstParticles(dt, dz * 0.55);

    // Dynamic elevated third-person chase camera: cleanly frames penguin, slope ahead, AND rolling avalanche wave behind!
    const aspect = this.camera.aspect || 1.6;
    const camZ = aspect < 0.85 ? 17.0 : 14.4;
    const camY = aspect < 0.85 ? 9.6 : 8.15;
    const boostPull = boosted ? 1.15 : 0;
    this.cameraTargetPos.set(
      run.playerX * 0.58,
      camY + run.playerY * 0.42,
      camZ + boostPull
    );
    this.cameraTargetLook.set(
      run.playerX * 0.42,
      0.38 + run.playerY * 0.28,
      -9.2
    );

    const lerpK = Math.min(1, dt * 8.0);
    this.camera.position.lerp(this.cameraTargetPos, lerpK);
    this.currentLook.lerp(this.cameraTargetLook, lerpK);

    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      const mag = this.shakeIntensity * Math.max(0, this.shakeTime / 0.22);
      sx += (Math.random() - 0.5) * mag;
      sy += (Math.random() - 0.5) * mag;
    }
    // Continuous rumbling camera tremor as the massive avalanche closes in!
    if (danger > 0.12 && !run.finished) {
      const rumbleMag = danger * danger * 0.32;
      sx += (Math.random() - 0.5) * rumbleMag;
      sy += (Math.random() - 0.5) * rumbleMag;
    }
    this.camera.lookAt(this.currentLook.x + sx, this.currentLook.y + sy, this.currentLook.z);
  }

  public emitFrostSparkleBurst(wx: number, wy: number, wz: number, count: number, boosted = false): void {
    this.frostTrail.emitSparkleBurst(wx, wy, wz, count, boosted);
  }

  /**
   * Triggers a dazzling burst of shimmering ice crystal dust, radial frost sparkles,
   * faceted ice shards, and shockwave rings around the landing spot after a trick.
   */
  public emitTrickLandingBurst(
    wx: number,
    wy: number,
    wz: number,
    comboCount = 1,
    boosted = false
  ): void {
    this.frostTrail.emitTrickLandingBurst(wx, wy, wz, comboCount, boosted);
    const shardCount =
      this.graphicsQuality === 'ultra' ? 14 : this.graphicsQuality === 'high' ? 10 : 6;
    const primaryCol = boosted || comboCount >= 2 ? 0xffe27a : this.frostTrail.getPrimaryColorHex();
    this.spawnBurst(wx, wy + 0.14, wz, shardCount, primaryCol, 3.6 + Math.min(1.4, comboCount * 0.3), 0.68);
    this.spawnShockwaveRing(wx, wz, primaryCol, 1.95 + Math.min(0.65, comboCount * 0.15), 0.48);
    this.spawnShockwaveRing(wx, wz, 0xb8fbff, 1.25, 0.34);
  }

  public clearFrostTrail(): void {
    this.frostTrail.clear();
  }

  private buildFallbackPenguin(): void {
    // Lightweight placeholder until penguin.glb loads (usually < 40ms)
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.45, 0.45, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0x162b4f, roughness: 0.3 })
    );
    body.position.y = 0.65;
    body.castShadow = true;
    g.add(body);
    this.penguinModel = g;
    this.penguinTilt.add(g);
  }

  private loadGlbModels(): void {
    const loader = new GLTFLoader();

    loader.load('assets/models/penguin.glb', (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const targetHeight = 1.48;
      const scale = size.y > 0 ? targetHeight / size.y : 1;
      model.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;

      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && typeof std.envMapIntensity === 'number') {
            std.envMapIntensity = 1.2;
          }
          if (obj.name === 'Scarf') this.scarfMesh = m;
          if (obj.name === 'ScarfStripe') this.scarfStripeMesh = m;
          if (obj.name === 'ScarfTail') this.scarfTailMesh = m;
        }
        if (obj.name === 'Flipper_L') this.flipperL = obj;
        if (obj.name === 'Flipper_R') this.flipperR = obj;
        if (obj.name === 'ScarfTail') this.scarfTail = obj;
      });

      if (this.penguinModel) {
        this.penguinTilt.remove(this.penguinModel);
      }
      this.penguinBaseY = model.position.y;
      this.penguinModel = model;
      this.penguinTilt.add(model);
      this.applyWardrobe(this.equippedHat, this.equippedScarf, this.equippedTrail);
    });

    loader.load('assets/models/husky.glb', (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const targetHeight = 1.24;
      const scale = size.y > 0 ? targetHeight / size.y : 1;
      model.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            std.envMapIntensity = 1.25;
          }
        }
      });
      this.huskyTemplate = model.clone();

      this.clearGroup(this.huskyMountRig);
      this.huskyLegs = [];
      this.huskyTail = null;
      model.traverse((obj) => {
        if (
          obj.name === 'Leg_FL' ||
          obj.name === 'Leg_FR' ||
          obj.name === 'Leg_BL' ||
          obj.name === 'Leg_BR'
        ) {
          this.huskyLegs.push(obj);
        }
        if (obj.name === 'HuskyTail') {
          this.huskyTail = obj;
        }
      });
      this.huskyMountRig.add(model);
      if (this.currentCompiled) {
        this.rebuildCollectibles(this.currentCompiled);
      }
    });

    const loadPickup = (
      path: string,
      targetHeight: number,
      emissiveBoost: number,
      assign: (obj: THREE.Object3D) => void
    ) => {
      loader.load(path, (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        box.getSize(size);
        const scale = size.y > 0 ? targetHeight / size.y : 1;
        model.scale.setScalar(scale);
        const scaledBox = new THREE.Box3().setFromObject(model);
        model.position.y -= scaledBox.min.y;
        model.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = true;
            const std = m.material as THREE.MeshStandardMaterial;
            if (std && std.isMeshStandardMaterial) {
              std.envMapIntensity = 1.65;
              if (emissiveBoost > 0 && std.emissive) {
                std.emissiveIntensity = Math.max(std.emissiveIntensity || 0, emissiveBoost);
              }
            }
          }
        });
        assign(model);
        if (this.currentCompiled) {
          this.rebuildCollectibles(this.currentCompiled);
        }
      });
    };

    loadPickup('assets/models/ice_gem.glb', 1.12, 1.35, (m) => {
      this.gemTemplate = m;
    });
    loadPickup('assets/models/shield_powerup.glb', 1.28, 1.1, (m) => {
      this.shieldTemplate = m;
    });
    loadPickup('assets/models/speed_powerup.glb', 1.28, 1.15, (m) => {
      this.speedTemplate = m;
    });

    loader.load('assets/models/frost_elemental.glb', (gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = new THREE.Vector3();
      box.getSize(size);
      const targetHeight = 3.65;
      const scale = size.y > 0 ? targetHeight / size.y : 1;
      model.scale.setScalar(scale);
      const scaledBox = new THREE.Box3().setFromObject(model);
      model.position.y -= scaledBox.min.y;
      model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          const std = m.material as THREE.MeshStandardMaterial;
          if (std && std.isMeshStandardMaterial) {
            std.envMapIntensity = 1.6;
          }
        }
      });
      this.bossTemplate = model;
      if (this.currentCompiled?.boss) {
        this.buildBossEncounter(this.currentCompiled);
      }
    });
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && mesh.geometry !== this.particleGeo) {
          mesh.geometry.dispose();
        }
      });
    }
  }

  public applyWardrobe(hat: HatId, scarf: ScarfId, trail: TrailId): void {
    this.equippedHat = hat;
    this.equippedScarf = scarf;
    this.equippedTrail = trail;
    this.frostTrail.setTrailStyle(trail);
    this.rebuildPenguinHat(hat);
    this.applyScarfStyle(scarf);
  }

  public getTrailPrimaryColorHex(): number {
    return this.frostTrail.getPrimaryColorHex();
  }

  private rebuildPenguinHat(hat: HatId): void {
    this.clearGroup(this.hatAnchor);
    if (hat === 'none') return;

    if (hat === 'beanie') {
      const knitMat = new THREE.MeshStandardMaterial({ color: 0x1e88e5, roughness: 0.72, metalness: 0.04 });
      const cuffMat = new THREE.MeshStandardMaterial({ color: 0xebf8ff, roughness: 0.65 });
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.35, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
        knitMat
      );
      dome.position.y = -0.05;
      dome.castShadow = true;
      this.hatAnchor.add(dome);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.072, 10, 24), cuffMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.02;
      this.hatAnchor.add(cuff);

      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), cuffMat);
      pom.position.y = 0.34;
      pom.castShadow = true;
      this.hatAnchor.add(pom);
    } else if (hat === 'winter_cap') {
      const redMat = new THREE.MeshStandardMaterial({ color: 0xd92638, roughness: 0.62 });
      const furMat = new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.55 });
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.085, 10, 24), furMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = -0.02;
      this.hatAnchor.add(trim);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.66, 18), redMat);
      cone.position.set(0, 0.28, -0.06);
      cone.rotation.x = -0.28;
      cone.castShadow = true;
      this.hatAnchor.add(cone);

      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), furMat);
      pom.position.set(0, 0.58, -0.17);
      this.hatAnchor.add(pom);
    } else if (hat === 'explorer') {
      const leatherMat = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.55, metalness: 0.12 });
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.28, metalness: 0.72 });
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0x6ef6ff,
        emissive: 0x18b8e8,
        emissiveIntensity: 0.85,
        roughness: 0.1,
        metalness: 0.2,
      });

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        leatherMat
      );
      dome.position.y = -0.05;
      dome.castShadow = true;
      this.hatAnchor.add(dome);

      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.032, 8, 24), brassMat);
      strap.rotation.x = Math.PI / 2;
      strap.position.y = 0.06;
      this.hatAnchor.add(strap);

      for (const side of [-1, 1]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.026, 8, 18), brassMat);
        rim.position.set(side * 0.135, 0.07, 0.32);
        rim.rotation.y = side * 0.28;
        this.hatAnchor.add(rim);

        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.092, 16), lensMat);
        lens.position.set(side * 0.138, 0.07, 0.335);
        lens.rotation.y = side * 0.28;
        this.hatAnchor.add(lens);
      }
    } else if (hat === 'crown') {
      const goldMat = new THREE.MeshStandardMaterial({
        color: 0xffcf40,
        emissive: 0xb87600,
        emissiveIntensity: 0.32,
        roughness: 0.2,
        metalness: 0.82,
      });
      const gemMat = new THREE.MeshStandardMaterial({
        color: 0x62f5ff,
        emissive: 0x1ee6ff,
        emissiveIntensity: 1.15,
        roughness: 0.1,
      });

      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.29, 0.18, 20, 1, false), goldMat);
      band.position.y = 0.05;
      band.castShadow = true;
      this.hatAnchor.add(band);

      const points = 5;
      for (let i = 0; i < points; i++) {
        const a = (i / points) * Math.PI * 2;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 6), goldMat);
        spire.position.set(Math.cos(a) * 0.26, 0.24, Math.sin(a) * 0.26);
        spire.castShadow = true;
        this.hatAnchor.add(spire);

        const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), gemMat);
        jewel.position.set(Math.cos(a) * 0.31, 0.06, Math.sin(a) * 0.31);
        this.hatAnchor.add(jewel);
      }
    } else if (hat === 'wizard') {
      const robeMat = new THREE.MeshStandardMaterial({
        color: 0x241d6e,
        emissive: 0x120f48,
        emissiveIntensity: 0.35,
        roughness: 0.45,
      });
      const starMat = new THREE.MeshStandardMaterial({
        color: 0x7ef6ff,
        emissive: 0x3ce8ff,
        emissiveIntensity: 1.1,
        roughness: 0.15,
      });

      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.58, 0.05, 24), robeMat);
      brim.position.y = 0.0;
      brim.castShadow = true;
      this.hatAnchor.add(brim);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.042, 8, 24), starMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.06;
      this.hatAnchor.add(band);

      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.82, 20), robeMat);
      cone.position.set(0, 0.43, -0.04);
      cone.rotation.x = -0.14;
      cone.castShadow = true;
      this.hatAnchor.add(cone);

      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), starMat);
      orb.position.set(0, 0.84, -0.1);
      this.hatAnchor.add(orb);
    } else if (hat === 'crystal_tiara') {
      const silverMat = new THREE.MeshStandardMaterial({
        color: 0xd8fbff,
        emissive: 0x38d8ff,
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.78,
      });
      const diamondMat = new THREE.MeshPhysicalMaterial({
        color: 0x8efaff,
        emissive: 0xffd86b,
        emissiveIntensity: 1.05,
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
      });
      const circlet = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 10, 28), silverMat);
      circlet.rotation.x = Math.PI / 2;
      circlet.position.y = 0.04;
      this.hatAnchor.add(circlet);

      const crystalPositions = [
        { a: 0, h: 0.34, r: 0.075 },
        { a: 0.52, h: 0.24, r: 0.055 },
        { a: -0.52, h: 0.24, r: 0.055 },
        { a: 1.05, h: 0.16, r: 0.042 },
        { a: -1.05, h: 0.16, r: 0.042 },
      ];
      for (const cp of crystalPositions) {
        const spire = new THREE.Mesh(new THREE.OctahedronGeometry(cp.r, 0), diamondMat);
        spire.scale.set(0.85, cp.h / (cp.r * 2), 0.85);
        spire.position.set(Math.sin(cp.a) * 0.3, 0.08 + cp.h * 0.45, Math.cos(cp.a) * 0.3);
        this.hatAnchor.add(spire);
      }
    } else if (hat === 'aurora_antlers') {
      const antlerMat = new THREE.MeshPhysicalMaterial({
        color: 0x4effdc,
        emissive: 0x18e0b8,
        emissiveIntensity: 0.95,
        roughness: 0.14,
        metalness: 0.2,
        clearcoat: 1.0,
      });
      const tipMat = new THREE.MeshStandardMaterial({
        color: 0xb288ff,
        emissive: 0x8854ff,
        emissiveIntensity: 1.2,
        roughness: 0.1,
      });
      for (const side of [-1, 1]) {
        const main = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.56, 8), antlerMat);
        main.position.set(side * 0.24, 0.26, 0.0);
        main.rotation.z = -side * 0.48;
        this.hatAnchor.add(main);

        const tine1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.3, 8), antlerMat);
        tine1.position.set(side * 0.36, 0.38, 0.06);
        tine1.rotation.z = -side * 0.12;
        tine1.rotation.x = 0.25;
        this.hatAnchor.add(tine1);

        const tine2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.26, 8), antlerMat);
        tine2.position.set(side * 0.44, 0.5, -0.02);
        tine2.rotation.z = -side * 0.72;
        this.hatAnchor.add(tine2);

        const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), tipMat);
        orb.position.set(side * 0.52, 0.56, -0.02);
        this.hatAnchor.add(orb);
      }
    } else if (hat === 'aurora_prism_crown') {
      const bandMat = new THREE.MeshPhysicalMaterial({
        color: 0xdcfbff,
        emissive: 0x1ee8c8,
        emissiveIntensity: 0.65,
        roughness: 0.08,
        metalness: 0.72,
        clearcoat: 1.0,
        iridescence: 0.9,
      });
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.038, 12, 32), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.05;
      this.hatAnchor.add(band);

      const prismColors = [0x24ffb8, 0x3ae8ff, 0xa86bff, 0x3ae8ff, 0x24ffb8, 0xffe478];
      for (let k = 0; k < 6; k++) {
        const angle = (k / 6) * Math.PI * 2;
        const isCenter = k === 0 || k === 3;
        const h = isCenter ? 0.42 : 0.28;
        const shardMat = new THREE.MeshPhysicalMaterial({
          color: prismColors[k],
          emissive: prismColors[k],
          emissiveIntensity: 1.15,
          roughness: 0.06,
          metalness: 0.25,
          clearcoat: 1.0,
          iridescence: 0.95,
          flatShading: true,
        });
        const shard = new THREE.Mesh(new THREE.OctahedronGeometry(isCenter ? 0.085 : 0.062, 0), shardMat);
        shard.scale.set(0.8, h / 0.14, 0.8);
        shard.position.set(Math.sin(angle) * 0.31, 0.1 + h * 0.45, Math.cos(angle) * 0.31);
        shard.rotation.y = angle;
        this.hatAnchor.add(shard);
      }
    } else if (hat === 'chrono_visor') {
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x0c2440,
        emissive: 0x0a486e,
        emissiveIntensity: 0.45,
        roughness: 0.22,
        metalness: 0.78,
      });
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: 0x26ffd4,
        emissive: 0x12e6c2,
        emissiveIntensity: 1.25,
        roughness: 0.06,
        metalness: 0.25,
        clearcoat: 1.0,
        iridescence: 0.85,
      });
      const goldTrimMat = new THREE.MeshStandardMaterial({
        color: 0xffd85a,
        emissive: 0xd49612,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.82,
      });

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.044, 10, 28), frameMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.04;
      this.hatAnchor.add(band);

      // Swept-back crystalline visor shield across the front
      const visor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.37, 0.16, 20, 1, true, -Math.PI * 0.38, Math.PI * 0.76),
        lensMat
      );
      visor.position.set(0, 0.05, 0.02);
      this.hatAnchor.add(visor);

      // Twin swept aerodynamic gold speed fins on the sides
      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.34), goldTrimMat);
        fin.position.set(side * 0.36, 0.14, -0.08);
        fin.rotation.x = 0.36;
        fin.rotation.z = -side * 0.22;
        this.hatAnchor.add(fin);
      }
    } else if (hat === 'cozy_beanie') {
      const tealMat = new THREE.MeshStandardMaterial({ color: 0x16a8a8, roughness: 0.78, metalness: 0.04 });
      const coralMat = new THREE.MeshStandardMaterial({ color: 0xff7363, roughness: 0.7 });
      const creamMat = new THREE.MeshStandardMaterial({ color: 0xfff5e4, roughness: 0.65 });

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
        tealMat
      );
      dome.position.y = -0.04;
      dome.castShadow = true;
      this.hatAnchor.add(dome);

      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.042, 8, 24), coralMat);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.y = 0.08;
      this.hatAnchor.add(stripe);

      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.078, 10, 24), creamMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.02;
      this.hatAnchor.add(cuff);

      // Cozy knit earflaps
      for (const side of [-1, 1]) {
        const flap = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.28, 10), tealMat);
        flap.position.set(side * 0.34, -0.14, 0.02);
        flap.rotation.z = side * 0.15;
        flap.rotation.x = Math.PI;
        this.hatAnchor.add(flap);
        const tassel = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), coralMat);
        tassel.position.set(side * 0.36, -0.28, 0.02);
        this.hatAnchor.add(tassel);
      }

      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), coralMat);
      pom.position.y = 0.36;
      pom.castShadow = true;
      this.hatAnchor.add(pom);
    } else if (hat === 'angler_hat') {
      const canvasMat = new THREE.MeshStandardMaterial({ color: 0x2a6654, roughness: 0.68, metalness: 0.05 });
      const bandMat = new THREE.MeshStandardMaterial({ color: 0xc28a3e, roughness: 0.52 });
      const lureMat = new THREE.MeshStandardMaterial({
        color: 0xffd85a,
        emissive: 0xd49612,
        emissiveIntensity: 0.65,
        roughness: 0.2,
        metalness: 0.78,
      });
      const featherMat = new THREE.MeshStandardMaterial({
        color: 0x56f5ff,
        emissive: 0x1ac8e8,
        emissiveIntensity: 0.75,
        roughness: 0.3,
      });

      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.6, 0.045, 24), canvasMat);
      brim.position.y = 0.02;
      brim.castShadow = true;
      this.hatAnchor.add(brim);

      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.32, 20), canvasMat);
      crown.position.y = 0.18;
      crown.castShadow = true;
      this.hatAnchor.add(crown);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.036, 8, 24), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.08;
      this.hatAnchor.add(band);

      // Gleaming lures & turquoise feather pinned on side
      const lure1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), lureMat);
      lure1.position.set(0.32, 0.12, 0.16);
      this.hatAnchor.add(lure1);
      const lure2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), featherMat);
      lure2.position.set(-0.32, 0.12, 0.16);
      this.hatAnchor.add(lure2);
      const feather = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.34, 8), featherMat);
      feather.position.set(0.3, 0.28, -0.05);
      feather.rotation.z = -0.35;
      this.hatAnchor.add(feather);
    } else if (hat === 'aurora_crown') {
      const haloMat = new THREE.MeshPhysicalMaterial({
        color: 0x2effc8,
        emissive: 0x1ee8b8,
        emissiveIntensity: 1.35,
        roughness: 0.06,
        metalness: 0.2,
        clearcoat: 1.0,
        iridescence: 1.0,
      });
      const violetMat = new THREE.MeshPhysicalMaterial({
        color: 0xb67cff,
        emissive: 0x8a4cff,
        emissiveIntensity: 1.35,
        roughness: 0.08,
        metalness: 0.25,
        clearcoat: 1.0,
      });
      const starMat = new THREE.MeshStandardMaterial({
        color: 0xfff099,
        emissive: 0xffd85a,
        emissiveIntensity: 1.4,
        roughness: 0.1,
      });

      // Floating northern-lights halo ring
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.034, 12, 32), haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.26;
      this.hatAnchor.add(halo);

      // Crown crystal spires alternating emerald & violet
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const tall = i % 2 === 0;
        const spire = new THREE.Mesh(
          new THREE.OctahedronGeometry(tall ? 0.072 : 0.052, 0),
          tall ? haloMat : violetMat
        );
        spire.scale.set(0.75, tall ? 2.6 : 1.7, 0.75);
        spire.position.set(Math.cos(a) * 0.34, 0.28 + (tall ? 0.12 : 0.04), Math.sin(a) * 0.34);
        this.hatAnchor.add(spire);
      }

      // Central floating aurora star
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), starMat);
      star.position.set(0, 0.52, 0);
      this.hatAnchor.add(star);
    }
  }

  private applyScarfStyle(scarf: ScarfId): void {
    const configs: Record<
      ScarfId,
      { main: number; stripe: number; emissive: number; emissiveInt: number; metalness: number; roughness: number }
    > = {
      classic_red: { main: 0xe0293d, stripe: 0xffcc40, emissive: 0x000000, emissiveInt: 0, metalness: 0.02, roughness: 0.65 },
      frostbite_blue: { main: 0x19b5fe, stripe: 0xe6fbff, emissive: 0x0e6a9c, emissiveInt: 0.42, metalness: 0.12, roughness: 0.28 },
      aurora_glow: { main: 0x1ef5b8, stripe: 0x7a5cff, emissive: 0x10a888, emissiveInt: 0.8, metalness: 0.15, roughness: 0.25 },
      golden_royal: { main: 0xffc93c, stripe: 0xfff8dc, emissive: 0xb87600, emissiveInt: 0.45, metalness: 0.72, roughness: 0.22 },
      polar_prism: { main: 0xd645ff, stripe: 0x62f5ff, emissive: 0x8a18cc, emissiveInt: 0.72, metalness: 0.22, roughness: 0.22 },
      glacier_velvet: { main: 0x1c4ed8, stripe: 0xffda57, emissive: 0x1238a8, emissiveInt: 0.68, metalness: 0.35, roughness: 0.24 },
      starlight_shawl: { main: 0x7af0ff, stripe: 0xff9ce6, emissive: 0x3ec8e8, emissiveInt: 0.88, metalness: 0.28, roughness: 0.18 },
      velocity_ribbon: { main: 0x18d8ff, stripe: 0xffd84d, emissive: 0x1298e8, emissiveInt: 0.92, metalness: 0.38, roughness: 0.16 },
    };
    const cfg = configs[scarf] ?? configs.classic_red;

    const applyMat = (mesh: THREE.Mesh | null, colorHex: number, isStripe: boolean) => {
      if (!mesh) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (mat && mat.color) {
        mat.color.setHex(colorHex);
        if (mat.emissive) {
          mat.emissive.setHex(isStripe ? colorHex : cfg.emissive);
          mat.emissiveIntensity = isStripe ? cfg.emissiveInt * 0.85 : cfg.emissiveInt;
        }
        mat.metalness = isStripe ? Math.min(0.85, cfg.metalness + 0.15) : cfg.metalness;
        mat.roughness = cfg.roughness;
      }
    };

    applyMat(this.scarfMesh, cfg.main, false);
    applyMat(this.scarfTailMesh, cfg.main, false);
    applyMat(this.scarfStripeMesh, cfg.stripe, true);
  }

  private createMazeRampMesh(): THREE.Group {
    const g = new THREE.Group();
    const padMat = new THREE.MeshPhysicalMaterial({
      color: 0xffdf62,
      emissive: 0xeb8d14,
      emissiveIntensity: 0.68,
      roughness: 0.16,
      metalness: 0.18,
      clearcoat: 1.0,
    });
    const cyanGlowMat = new THREE.MeshBasicMaterial({
      color: 0x6ef8ff,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });

    // Sleek glowing octagonal ice jump pad with raised launch lip
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.82, 0.16, 8), padMat);
    base.position.y = 0.08;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const innerRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.56, 8), cyanGlowMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.175;
    innerRing.name = 'rampGlow';
    g.add(innerRing);

    // Floating holographic upward launch chevron ring
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.54, 0.042, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x9cfcff, transparent: true, opacity: 0.82 })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.34;
    halo.name = 'rampHalo';
    g.add(halo);

    return g;
  }

  private createMazeSpikeMesh(): THREE.Group {
    const g = new THREE.Group();
    const spikeMat = new THREE.MeshPhysicalMaterial({
      color: 0xff5280,
      emissive: 0xd41a50,
      emissiveIntensity: 0.92,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.hdTextures.crystalRoughness,
      roughness: 0.12,
      metalness: 0.24,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      iridescence: 0.38,
      envMapIntensity: 1.5,
      flatShading: true,
    });
    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x261030,
      emissive: 0x681440,
      emissiveIntensity: 0.5,
      roughness: 0.4,
    });

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.6, 0.12, 12), baseMat);
    disc.position.y = 0.06;
    g.add(disc);

    // Danger telegraph ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.72, 20),
      new THREE.MeshBasicMaterial({ color: 0xff5a7a, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    g.add(ring);

    // Central + 4 angled crystalline danger spikes
    const center = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.78, 5), spikeMat);
    center.position.y = 0.44;
    center.castShadow = true;
    g.add(center);

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.54, 5), spikeMat);
      s.position.set(Math.cos(a) * 0.28, 0.3, Math.sin(a) * 0.28);
      s.rotation.z = -Math.cos(a) * 0.32;
      s.rotation.x = Math.sin(a) * 0.32;
      s.castShadow = true;
      g.add(s);
    }

    return g;
  }

  public syncSpikePositions(level: CompiledLevel): void {
    for (let i = 0; i < level.spikes.length && i < this.spikeMeshes.length; i++) {
      const sp = level.spikes[i];
      const mesh = this.spikeMeshes[i];
      mesh.position.set(sp.x * WORLD_SCALE, 0.015, sp.y * WORLD_SCALE);
      mesh.rotation.y = this.elapsed * 2.4 + i;
    }
  }

  /**
   * Rebuilds the entire 3D labyrinth geometry (beveled concentric arcs, radial dividers,
   * glowing abyss holes, ice launch ramps, moving spike hazards, exit portal, gems, and power-ups).
   */
  public buildLevel(level: CompiledLevel): void {
    this.currentCompiled = level;
    this.clearGroup(this.wallsGroup);
    this.clearGroup(this.holesGroup);
    this.clearGroup(this.rampsGroup);
    this.clearGroup(this.spikesGroup);
    this.clearGroup(this.portalGroup);
    this.holeSwirls = [];
    this.rampMeshes = [];
    this.spikeMeshes = [];

    const extrudeOpts: THREE.ExtrudeGeometryOptions = {
      depth: WALL_HEIGHT - 0.12,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 24,
    };

    // 1. Concentric beveled 3D arc walls
    const halfT = WALL_THICK_W * 0.5;
    for (const arc of level.arcs) {
      const r = arc.radius * WORLD_SCALE;
      const rIn = Math.max(0.2, r - halfT);
      const rOut = r + halfT;
      const span = arc.endRad - arc.startRad;

      let shape: THREE.Shape;
      if (span >= Math.PI * 2 - 0.01) {
        shape = new THREE.Shape();
        shape.absarc(0, 0, rOut, 0, Math.PI * 2, false);
        const hole = new THREE.Path();
        hole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
        shape.holes.push(hole);
      } else {
        shape = new THREE.Shape();
        const steps = Math.max(8, Math.ceil((span / (Math.PI * 2)) * 64));
        const sx = Math.cos(arc.startRad) * rOut;
        const sy = Math.sin(arc.startRad) * rOut;
        shape.moveTo(sx, sy);

        // Outer arc from startRad to endRad
        for (let i = 1; i <= steps; i++) {
          const a = arc.startRad + (span * i) / steps;
          shape.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
        }
        // Rounded endcap at endRad
        const ecX = Math.cos(arc.endRad) * r;
        const ecY = Math.sin(arc.endRad) * r;
        for (let i = 1; i <= 5; i++) {
          const a = arc.endRad + (Math.PI * i) / 6;
          shape.lineTo(ecX + Math.cos(a) * halfT, ecY + Math.sin(a) * halfT);
        }
        // Inner arc back from endRad to startRad
        for (let i = steps; i >= 0; i--) {
          const a = arc.startRad + (span * i) / steps;
          shape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
        }
        // Rounded endcap at startRad
        const scX = Math.cos(arc.startRad) * r;
        const scY = Math.sin(arc.startRad) * r;
        for (let i = 1; i <= 5; i++) {
          const a = arc.startRad + Math.PI + (Math.PI * i) / 6;
          shape.lineTo(scX + Math.cos(a) * halfT, scY + Math.sin(a) * halfT);
        }
        shape.closePath();
      }

      const geo = new THREE.ExtrudeGeometry(shape, extrudeOpts);
      // Map Shape (x, y) -> World (x, z) and extrude height -> +Y
      geo.rotateX(Math.PI / 2);
      geo.translate(0, WALL_HEIGHT - 0.06, 0);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, this.iceWallMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.wallsGroup.add(mesh);
    }

    // 1b. Sculpted crystalline frost finials perched on top of the glacial ring walls (non-blocking 3D detail)
    const crestCrystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x9cf8ff,
      emissive: 0x18b4ee,
      emissiveIntensity: 0.92,
      normalMap: this.hdTextures.crystalNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.08,
      metalness: 0.16,
      clearcoat: 1.0,
      iridescence: 0.62,
      flatShading: true,
    });
    const crestSpireGeo = new THREE.OctahedronGeometry(0.14, 0);
    let crestIdx = 0;
    for (const arc of level.arcs) {
      const span = arc.endRad - arc.startRad;
      if (span < 0.72) continue;
      const r = arc.radius * WORLD_SCALE;
      const count = span >= Math.PI * 1.9 ? 8 : Math.min(3, Math.floor(span / 0.85));
      for (let k = 0; k < count; k++) {
        const frac = span >= Math.PI * 1.9 ? k / count : (k + 0.5) / count;
        const a = arc.startRad + span * frac;
        const hScale = 1.25 + (crestIdx % 3) * 0.42;
        const finial = new THREE.Mesh(crestSpireGeo, crestCrystalMat);
        finial.scale.set(0.75, hScale, 0.75);
        finial.position.set(Math.cos(a) * r, WALL_HEIGHT + 0.04 + hScale * 0.06, Math.sin(a) * r);
        finial.rotation.y = -a + crestIdx * 0.7;
        this.wallsGroup.add(finial);
        crestIdx++;
      }
    }

    // 2. Beveled 3D radial spoke walls
    for (const rw of level.radials) {
      const len = (rw.rOuter - rw.rInner) * WORLD_SCALE;
      if (len <= 0.05) continue;
      const midR = ((rw.rInner + rw.rOuter) * 0.5) * WORLD_SCALE;

      const hw = len * 0.5;
      const ht = halfT * 0.94;
      const shape = new THREE.Shape();
      shape.moveTo(-hw, -ht);
      shape.lineTo(hw, -ht);
      shape.lineTo(hw, ht);
      shape.lineTo(-hw, ht);
      shape.closePath();

      const geo = new THREE.ExtrudeGeometry(shape, extrudeOpts);
      geo.rotateX(Math.PI / 2);
      geo.translate(0, WALL_HEIGHT - 0.06, 0);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, this.iceWallMat);
      mesh.position.set(Math.cos(rw.angleRad) * midR, 0, Math.sin(rw.angleRad) * midR);
      mesh.rotation.y = -rw.angleRad;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.wallsGroup.add(mesh);
    }

    // 2b. Breakable Fractured Glacial Ice Blocks (smashable when riding the Husky companion!)
    this.clearGroup(this.breakableBlocksGroup);
    this.breakableBlockMeshes = [];
    if (level.breakableBlocks.length > 0) {
      const breakIceMat = new THREE.MeshPhysicalMaterial({
        color: 0xb6f8ff,
        emissive: 0x38d8ff,
        emissiveIntensity: 0.65,
        normalMap: this.hdTextures.crystalNormal,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughness: 0.14,
        metalness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
        flatShading: true,
      });
      const crackMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
      });
      for (const bb of level.breakableBlocks) {
        const len = Math.max(0.4, (bb.rOuter - bb.rInner) * WORLD_SCALE - 0.18);
        const midR = ((bb.rInner + bb.rOuter) * 0.5) * WORLD_SCALE;
        const blockGroup = new THREE.Group();
        blockGroup.position.set(Math.cos(bb.angleRad) * midR, 0, Math.sin(bb.angleRad) * midR);
        blockGroup.rotation.y = -bb.angleRad;
        blockGroup.visible = !bb.broken;

        // 3 chunky faceted crystal ice slabs forming a clearly smashable glacial barrier
        const segCount = 3;
        const segLen = len / segCount;
        for (let k = 0; k < segCount; k++) {
          const offsetX = (k - 1) * segLen;
          const slabH = WALL_HEIGHT * (k === 1 ? 1.06 : 0.92);
          const slab = new THREE.Mesh(
            new THREE.BoxGeometry(segLen * 0.92, slabH, WALL_THICK_W * 1.18),
            breakIceMat
          );
          slab.position.set(offsetX, slabH * 0.5, 0);
          slab.rotation.z = (k - 1) * 0.04;
          slab.castShadow = true;
          slab.receiveShadow = true;
          blockGroup.add(slab);
        }

        // Glowing white-cyan frost crack seam across the barrier face
        const seam = new THREE.Mesh(new THREE.BoxGeometry(len * 0.96, 0.1, WALL_THICK_W * 1.32), crackMat);
        seam.position.y = WALL_HEIGHT * 0.58;
        seam.rotation.z = 0.12;
        blockGroup.add(seam);

        // Top jagged crystal teeth signifying fragile ice
        for (let k = -1; k <= 1; k++) {
          const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), breakIceMat);
          shard.position.set(k * (len * 0.28), WALL_HEIGHT + 0.08, 0);
          shard.scale.set(0.85, 1.35, 0.85);
          blockGroup.add(shard);
        }

        this.breakableBlocksGroup.add(blockGroup);
        this.breakableBlockMeshes.push(blockGroup);
      }
    }

    // 3. Glowing 3D Abyss Holes with dark misty depth
    const abyssCoreMat = new THREE.MeshBasicMaterial({ color: 0x020612 });
    const abyssRimMat = new THREE.MeshStandardMaterial({
      color: 0x62dcff,
      emissive: 0x1a8cff,
      emissiveIntensity: 1.1,
      roughness: 0.15,
      metalness: 0.2,
    });
    const abyssSwirlMat = new THREE.MeshBasicMaterial({
      color: 0x6e44ff,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });

    for (const h of level.holes) {
      const hr = h.r * WORLD_SCALE;
      const hx = h.x * WORLD_SCALE;
      const hz = h.y * WORLD_SCALE;

      const holeGroup = new THREE.Group();
      holeGroup.position.set(hx, 0.015, hz);

      const core = new THREE.Mesh(new THREE.CircleGeometry(hr * 0.96, 28), abyssCoreMat);
      core.rotation.x = -Math.PI / 2;
      holeGroup.add(core);

      const swirl = new THREE.Mesh(new THREE.RingGeometry(hr * 0.42, hr * 0.84, 24), abyssSwirlMat);
      swirl.rotation.x = -Math.PI / 2;
      swirl.position.y = 0.012;
      holeGroup.add(swirl);
      this.holeSwirls.push(swirl);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(hr, 0.075, 10, 28), abyssRimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.03;
      holeGroup.add(rim);

      this.holesGroup.add(holeGroup);
    }

    // 3b. Luminous 3D Ice Launch Ramps
    for (const rm of level.ramps) {
      const rampObj = this.createMazeRampMesh();
      rampObj.position.set(rm.x * WORLD_SCALE, 0.015, rm.y * WORLD_SCALE);
      rampObj.rotation.y = -rm.angleRad;
      this.rampsGroup.add(rampObj);
      this.rampMeshes.push(rampObj);
    }

    // 3c. Patrolling 3D Crystal Spike Hazards
    for (const sp of level.spikes) {
      const spikeObj = this.createMazeSpikeMesh();
      spikeObj.position.set(sp.x * WORLD_SCALE, 0.015, sp.y * WORLD_SCALE);
      this.spikesGroup.add(spikeObj);
      this.spikeMeshes.push(spikeObj);
    }

    // 4. Dramatic 3D Glacial Vortex Exit Portal with Orbiting Crystal Shards & Rising Aurora Light Particles
    const px = level.portalLocal.x * WORLD_SCALE;
    const pz = level.portalLocal.y * WORLD_SCALE;
    const pr = PORTAL_RADIUS * WORLD_SCALE;
    this.portalGroup.position.set(px, 0.03, pz);
    this.portalLight.position.set(px, 1.8, pz);

    // Swirling translucent glacial-aurora vortex core shader (rich teal/cyan/violet depth with luminous bloom)
    this.portalVortexMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: this.elapsed },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);

          // Counter-rotating glacial energy spirals
          float spiral1 = sin(ang * 4.0 - r * 11.0 + uTime * 3.4) * 0.5 + 0.5;
          float spiral2 = sin(ang * 6.0 + r * 14.0 - uTime * 2.6) * 0.5 + 0.5;
          float swirl = spiral1 * 0.65 + spiral2 * 0.35;

          // Concentric pulse rings + deep sapphire eye
          float pulseRing = smoothstep(0.08, 0.0, abs(fract(r * 2.4 - uTime * 0.55) - 0.5));
          float coreGlow = exp(-r * r * 4.8);
          float rimGlow = smoothstep(0.60, 0.96, r) * (1.0 - smoothstep(0.95, 1.0, r));

          vec3 deepCol = vec3(0.04, 0.24, 0.56);
          vec3 emeraldCol = vec3(0.14, 1.0, 0.84);
          vec3 cyanCol = vec3(0.24, 0.88, 1.0);
          vec3 violetCol = vec3(0.58, 0.44, 1.0);

          vec3 col = mix(deepCol, mix(cyanCol, emeraldCol, spiral1), swirl * 0.86);
          col = mix(col, violetCol, spiral2 * (1.0 - r) * 0.40);
          col += vec3(0.76, 1.0, 0.98) * (coreGlow * 0.92 + pulseRing * 0.32 + rimGlow * 0.72);

          float alpha = smoothstep(1.0, 0.76, r) * (0.82 + 0.18 * swirl);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    this.portalCore = new THREE.Mesh(new THREE.CircleGeometry(pr * 0.94, 40), this.portalVortexMat);
    this.portalCore.rotation.x = -Math.PI / 2;
    this.portalCore.position.y = 0.02;
    this.portalGroup.add(this.portalCore);

    // Sculpted crystalline outer portal bezel ring
    const outerRingMat = new THREE.MeshPhysicalMaterial({
      color: 0xaafaff,
      emissive: 0x1ee6ff,
      emissiveIntensity: 1.85,
      roughness: 0.06,
      metalness: 0.28,
      clearcoat: 1.0,
      iridescence: 0.62,
    });
    this.portalRingOuter = new THREE.Mesh(new THREE.TorusGeometry(pr * 0.96, 0.105, 16, 48), outerRingMat);
    this.portalRingOuter.rotation.x = Math.PI / 2;
    this.portalRingOuter.position.y = 0.1;
    this.portalGroup.add(this.portalRingOuter);

    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0x98fff0,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.portalRingInner = new THREE.Mesh(new THREE.TorusGeometry(pr * 0.62, 0.046, 10, 32), innerRingMat);
    this.portalRingInner.rotation.x = Math.PI / 2;
    this.portalRingInner.position.y = 0.24;
    this.portalGroup.add(this.portalRingInner);

    // 6 orbiting sculpted crystalline portal shards hovering around the rim
    this.portalShards = [];
    const shardMat = new THREE.MeshPhysicalMaterial({
      color: 0x9efcff,
      emissive: 0x22f5df,
      emissiveIntensity: 1.65,
      roughness: 0.06,
      metalness: 0.18,
      clearcoat: 1.0,
      iridescence: 0.58,
      flatShading: true,
    });
    const shardGeo = new THREE.OctahedronGeometry(0.17, 0);
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const shard = new THREE.Mesh(shardGeo, shardMat);
      shard.scale.set(0.68, 1.95, 0.68);
      const baseY = 0.44 + (i % 2) * 0.18;
      shard.position.set(Math.cos(angle) * pr * 1.06, baseY, Math.sin(angle) * pr * 1.06);
      this.portalGroup.add(shard);
      this.portalShards.push({ mesh: shard, angle, baseY, phase: i * 1.05 });
    }

    // Feathered rising aurora light pillar shader
    this.portalBeamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: this.elapsed },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float vFade = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.30, 1.0, vUv.y));
          float streak1 = 0.55 + 0.45 * sin(vUv.x * 25.13 + uTime * 2.2 - vUv.y * 5.0);
          float streak2 = 0.55 + 0.45 * sin(vUv.x * 12.56 - uTime * 1.6 + vUv.y * 3.5);
          vec3 col = mix(vec3(0.18, 1.0, 0.88), vec3(0.42, 0.78, 1.0), vUv.y);
          float alpha = vFade * (0.20 + 0.22 * streak1 * streak2);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(pr * 0.48, pr * 0.95, 6.4, 28, 1, true),
      this.portalBeamMat
    );
    beam.position.y = 3.2;
    this.portalGroup.add(beam);

    // Ascending holographic portal energy rings
    this.portalEnergyRings = [];
    const energyRingGeo = new THREE.TorusGeometry(pr * 0.82, 0.036, 8, 32);
    for (let i = 0; i < 4; i++) {
      const eMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0x52ffea : 0x72c2ff,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const eRing = new THREE.Mesh(energyRingGeo, eMat);
      eRing.rotation.x = Math.PI / 2;
      eRing.position.y = 0.2 + i * 1.05;
      this.portalGroup.add(eRing);
      this.portalEnergyRings.push({ mesh: eRing, phase: i / 4 });
    }

    // Swirling orbiting portal light particles rising inside the aurora beam (emerald, cyan & gold sparkles)
    const moteCount = 44;
    const motePos = new Float32Array(moteCount * 3);
    const moteCol = new Float32Array(moteCount * 3);
    const palette = [
      new THREE.Color(0x64ffec),
      new THREE.Color(0x62d8ff),
      new THREE.Color(0xb6a4ff),
      new THREE.Color(0xfff09a),
    ];
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * Math.PI * 2;
      const rad = pr * (0.28 + (i % 5) * 0.16);
      motePos[i * 3] = Math.cos(a) * rad;
      motePos[i * 3 + 1] = (i / moteCount) * 4.8 + 0.12;
      motePos[i * 3 + 2] = Math.sin(a) * rad;
      const c = palette[i % palette.length];
      moteCol[i * 3] = c.r;
      moteCol[i * 3 + 1] = c.g;
      moteCol[i * 3 + 2] = c.b;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('color', new THREE.BufferAttribute(moteCol, 3));
    const moteMat = new THREE.PointsMaterial({
      vertexColors: true,
      map: this.createSoftCircleTexture(),
      size: 0.36,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      alphaTest: 0.02,
      blending: THREE.AdditiveBlending,
    });
    this.portalMotes = new THREE.Points(moteGeo, moteMat);
    this.portalGroup.add(this.portalMotes);

    // 5. Collectibles, Secret Bonus Ice Caves, Aurora Canopy, Puzzle Mechanics, Frozen Canyon & Boss Encounter
    this.rebuildCollectibles(level);
    this.buildSecretCaves(level);
    this.buildCavernAuroraCanopy(level);
    this.buildPuzzleMechanics(level);
    this.buildFrozenCanyon(level);
    this.buildBossEncounter(level);
  }

  /**
   * Builds the giant 3D Frost Elemental Boss arena visuals:
   * - Sculpted 3D Frost Elemental (frost_elemental.glb) blocking the central exit portal
   * - Shimmering Frozen Portal Barrier Dome & orbiting ice shield shards
   * - 3 glowing Resonance Crystal Pillars with Frost-Lightning strike beams
   * - Dynamic ground telegraph beams & tumbling 3D Ice Boulders
   */
  private buildBossEncounter(level: CompiledLevel): void {
    this.clearGroup(this.bossGroup);
    this.clearGroup(this.bossTelegraphGroup);
    this.clearGroup(this.bossBoulderGroup);
    this.bossBoulderMeshes.clear();
    this.bossNodeVisuals = [];
    this.bossModelRoot = null;
    this.bossArmL = null;
    this.bossArmR = null;
    this.bossBarrierDome = null;
    this.bossBarrierMat = null;
    this.bossShieldRing = null;
    this.bossDefeatAnim = 0;

    const boss = level.boss;
    if (!boss) return;

    this.bossGroup.add(this.bossTelegraphGroup);
    this.bossGroup.add(this.bossBoulderGroup);

    // 1. Giant 3D Frost Elemental standing guard over the central exit portal
    const bossRoot = new THREE.Group();
    bossRoot.position.set(0, 0.12, 0);
    if (this.bossTemplate) {
      const cloned = this.bossTemplate.clone();
      cloned.traverse((obj) => {
        if (obj.name === 'BossArm_L') this.bossArmL = obj;
        if (obj.name === 'BossArm_R') this.bossArmR = obj;
      });
      bossRoot.add(cloned);
    } else {
      // Crystalline fallback while GLB finishes loading
      const fbMat = new THREE.MeshPhysicalMaterial({
        color: 0x52c8ff,
        emissive: 0x1266b8,
        emissiveIntensity: 0.9,
        roughness: 0.14,
        flatShading: true,
      });
      const fb = new THREE.Mesh(new THREE.OctahedronGeometry(1.4, 1), fbMat);
      fb.position.y = 1.65;
      fb.castShadow = true;
      bossRoot.add(fb);
    }
    this.bossModelRoot = bossRoot;
    this.bossGroup.add(bossRoot);

    // 2. Orbiting Ice Shield Shards around the Frost Elemental (3 shards = 3 HP!)
    const shieldRing = new THREE.Group();
    shieldRing.position.set(0, 1.55, 0);
    const shardMat = new THREE.MeshPhysicalMaterial({
      color: 0x8ef8ff,
      emissive: 0x22c4ff,
      emissiveIntensity: 1.25,
      roughness: 0.08,
      metalness: 0.2,
      clearcoat: 1.0,
      flatShading: true,
    });
    for (let i = 0; i < boss.maxHp; i++) {
      const a = (i / boss.maxHp) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), shardMat);
      shard.scale.set(0.65, 1.55, 0.45);
      shard.position.set(Math.cos(a) * 1.95, 0, Math.sin(a) * 1.95);
      shard.rotation.y = -a;
      shard.name = `bossShieldShard_${i}`;
      shieldRing.add(shard);
    }
    this.bossShieldRing = shieldRing;
    this.bossGroup.add(shieldRing);

    // 3. Frozen Barrier Dome sealing the central exit portal until boss is shattered
    const domeRadius = 54 * WORLD_SCALE;
    const domeMat = new THREE.MeshPhysicalMaterial({
      color: 0x58e4ff,
      emissive: 0x1688d8,
      emissiveIntensity: 0.72,
      roughness: 0.1,
      metalness: 0.15,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(domeRadius, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeMat
    );
    dome.position.set(0, 0.02, 0);
    this.bossBarrierDome = dome;
    this.bossBarrierMat = domeMat;
    this.bossGroup.add(dome);

    // 4. Three Glowing Resonance Crystal Pillars around the arena + Frost-Lightning Beams
    const nodeColors: Record<'cyan' | 'gold' | 'emerald', number> = {
      cyan: 0x4ef6ff,
      gold: 0xffd85a,
      emerald: 0x36ffc8,
    };

    for (let i = 0; i < boss.nodes.length; i++) {
      const n = boss.nodes[i];
      const hex = nodeColors[n.color] ?? 0x4ef6ff;
      const nx = n.x * WORLD_SCALE;
      const nz = n.y * WORLD_SCALE;

      const nGroup = new THREE.Group();
      nGroup.position.set(nx, 0.02, nz);

      // Pedestal disc
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.78, 0.22, 8),
        new THREE.MeshStandardMaterial({
          color: 0x123254,
          emissive: hex,
          emissiveIntensity: 0.45,
          roughness: 0.3,
        })
      );
      base.position.y = 0.11;
      nGroup.add(base);

      // Floating glowing Resonance Crystal Obelisk
      const crystalMat = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 1.45,
        roughness: 0.08,
        metalness: 0.2,
        clearcoat: 1.0,
        flatShading: true,
      });
      const crystalMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), crystalMat);
      crystalMesh.scale.set(0.82, 1.85, 0.82);
      crystalMesh.position.y = 1.08;
      crystalMesh.castShadow = true;
      nGroup.add(crystalMesh);

      // Pulsing target ring on the ice floor so player immediately spots the objective
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.72, 0.96, 24),
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.05;
      nGroup.add(ringMesh);

      this.bossGroup.add(nGroup);

      // Frost-Lightning Energy Beam connecting this pillar to the Frost Elemental's chest!
      const startPt = new THREE.Vector3(nx, 1.15, nz);
      const endPt = new THREE.Vector3(0, 1.85, 0);
      const beamDir = new THREE.Vector3().subVectors(endPt, startPt);
      const beamLen = beamDir.length();
      const beamGeo = new THREE.CylinderGeometry(0.14, 0.22, beamLen, 8, 1, true);
      const beamMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      beamMesh.position.copy(startPt).addScaledVector(beamDir, 0.5);
      beamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamDir.clone().normalize());
      beamMesh.visible = false;
      this.bossGroup.add(beamMesh);

      this.bossNodeVisuals.push({
        group: nGroup,
        crystalMesh,
        ringMesh,
        beamMesh,
        beamMat,
        colorHex: hex,
      });
    }
  }

  private createBossBoulderMesh(): THREE.Group {
    const g = new THREE.Group();
    const rockMat = new THREE.MeshPhysicalMaterial({
      color: 0x6ce8ff,
      emissive: 0x1688e0,
      emissiveIntensity: 0.85,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 1.0,
      flatShading: true,
    });
    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.68, 0), rockMat);
    core.castShadow = true;
    g.add(core);

    const spikeMat = new THREE.MeshBasicMaterial({ color: 0xd8fbff });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 5), spikeMat);
      sp.position.set(Math.cos(a) * 0.52, (i % 2 === 0 ? 0.2 : -0.2), Math.sin(a) * 0.52);
      sp.rotation.z = -Math.cos(a) * 1.1;
      sp.rotation.x = Math.sin(a) * 1.1;
      g.add(sp);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.84, 20),
      new THREE.MeshBasicMaterial({
        color: 0xff5a80,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.58;
    ring.name = 'boulderRing';
    g.add(ring);
    return g;
  }

  private syncBossVisuals(level: CompiledLevel, dt: number): void {
    const boss = level.boss;
    if (!boss) return;

    // 1. Animate Frost Elemental body, articulated throwing arms, stagger & defeat shatter
    if (this.bossModelRoot) {
      if (boss.defeated) {
        this.bossDefeatAnim = Math.min(1, this.bossDefeatAnim + dt * 1.85);
        const s = Math.max(0.001, 1 - this.bossDefeatAnim);
        this.bossModelRoot.scale.setScalar(s);
        this.bossModelRoot.rotation.y += dt * 10;
        this.bossModelRoot.position.y = 0.12 + this.bossDefeatAnim * 2.2;
        this.bossModelRoot.visible = this.bossDefeatAnim < 0.99;
      } else {
        this.bossModelRoot.visible = true;
        const bob = Math.sin(this.elapsed * 2.8) * 0.16;
        const staggerShake = boss.staggerTimer > 0 ? Math.sin(this.elapsed * 55) * 0.18 * boss.staggerTimer : 0;
        this.bossModelRoot.position.set(staggerShake, 0.14 + bob, 0);
        // Face the penguin (GLB front is +Z, so yaw = atan2(x, z) = PI/2 - facingRad)
        this.bossModelRoot.rotation.y = Math.PI * 0.5 - boss.facingRad;

        const telegraphing = boss.telegraphs.length > 0;
        const throwT = boss.throwAnimTimer > 0 ? Math.sin((boss.throwAnimTimer / 0.52) * Math.PI) : 0;
        const rageScale = 1 + (boss.phase - 1) * 0.06 + (boss.staggerTimer > 0 ? Math.sin(this.elapsed * 32) * 0.08 : 0);
        this.bossModelRoot.scale.setScalar(rageScale);

        if (this.bossArmL && this.bossArmR) {
          if (telegraphing) {
            // Raise both glacial arms high overhead while charging boulder volley!
            const lift = -1.75 + Math.sin(this.elapsed * 18) * 0.12;
            this.bossArmL.rotation.x = lift;
            this.bossArmR.rotation.x = lift;
          } else if (throwT > 0.01) {
            // Slam arms forward when hurling boulders!
            const slam = -1.6 + throwT * 2.4;
            this.bossArmL.rotation.x = slam;
            this.bossArmR.rotation.x = slam;
          } else {
            const idleSwing = Math.sin(this.elapsed * 2.6) * 0.22;
            this.bossArmL.rotation.x = idleSwing;
            this.bossArmR.rotation.x = -idleSwing;
          }
        }
      }
    }

    // 2. Orbiting Ice Shield Shards (hide shards as boss HP drops)
    if (this.bossShieldRing) {
      this.bossShieldRing.visible = !boss.defeated;
      this.bossShieldRing.rotation.y = this.elapsed * (1.2 + boss.phase * 0.55);
      for (let i = 0; i < boss.maxHp; i++) {
        const sh = this.bossShieldRing.getObjectByName(`bossShieldShard_${i}`);
        if (sh) {
          sh.visible = i < boss.hp;
          sh.position.y = Math.sin(this.elapsed * 3.5 + i * 2.1) * 0.24;
        }
      }
    }

    // 3. Frozen Barrier Dome over the exit portal
    if (this.bossBarrierDome && this.bossBarrierMat) {
      this.bossBarrierDome.visible = !boss.defeated;
      if (!boss.defeated) {
        this.bossBarrierDome.rotation.y = -this.elapsed * 0.65;
        const hpRatio = boss.hp / Math.max(1, boss.maxHp);
        this.bossBarrierMat.opacity = 0.14 + hpRatio * 0.18 + Math.sin(this.elapsed * 4.5) * 0.04;
        this.bossBarrierMat.emissive.setHex(boss.phase === 3 ? 0xff4c98 : 0x1688d8);
      }
    }

    // 4. Resonance Crystal Pillars & Frost-Lightning Energy Beams
    for (let i = 0; i < boss.nodes.length && i < this.bossNodeVisuals.length; i++) {
      const n = boss.nodes[i];
      const vis = this.bossNodeVisuals[i];
      if (!n.activated) {
        vis.crystalMesh.visible = true;
        vis.crystalMesh.rotation.y = this.elapsed * 2.4 + i * 1.2;
        vis.crystalMesh.position.y = 1.08 + Math.sin(this.elapsed * 3.6 + i) * 0.14;
        vis.ringMesh.visible = true;
        const pulse = 0.92 + Math.sin(this.elapsed * 5.2 + i) * 0.16;
        vis.ringMesh.scale.setScalar(pulse);
      } else {
        vis.crystalMesh.visible = false;
        vis.ringMesh.visible = false;
      }

      if (n.beamTimer > 0) {
        vis.beamMesh.visible = true;
        const frac = n.beamTimer / 0.95;
        vis.beamMat.opacity = Math.min(0.95, frac * 1.25);
        const thick = 0.55 + Math.sin(this.elapsed * 44) * 0.25 + frac * 0.6;
        vis.beamMesh.scale.set(thick, 1, thick);
      } else {
        vis.beamMesh.visible = false;
      }
    }

    // 5. Ground Telegraph Warning Stripes showing incoming Ice Boulder trajectories
    this.clearGroup(this.bossTelegraphGroup);
    if (!boss.defeated && boss.telegraphs.length > 0) {
      const lenW = (MAZE_UNIT_RADIUS - 42) * WORLD_SCALE;
      const midR = (42 + MAZE_UNIT_RADIUS) * 0.5 * WORLD_SCALE;
      for (const tg of boss.telegraphs) {
        const progress = 1 - tg.timer / Math.max(0.01, tg.duration);
        const blink = 0.45 + 0.55 * Math.sin(this.elapsed * 24);
        const mat = new THREE.MeshBasicMaterial({
          color: progress > 0.7 ? 0xff4d7a : 0x5ef6ff,
          transparent: true,
          opacity: (0.28 + progress * 0.45) * blink,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const stripe = new THREE.Mesh(new THREE.PlaneGeometry(lenW, 0.92), mat);
        stripe.rotation.x = -Math.PI / 2;
        stripe.rotation.z = -tg.angleRad;
        stripe.position.set(Math.cos(tg.angleRad) * midR, 0.06, Math.sin(tg.angleRad) * midR);
        this.bossTelegraphGroup.add(stripe);
      }
    }

    // 6. Tumbling 3D Hurled Ice Boulders
    const activeIds = new Set<number>();
    for (const b of boss.boulders) {
      activeIds.add(b.id);
      let mesh = this.bossBoulderMeshes.get(b.id);
      if (!mesh) {
        mesh = this.createBossBoulderMesh();
        this.bossBoulderGroup.add(mesh);
        this.bossBoulderMeshes.set(b.id, mesh);
      }
      mesh.position.set(b.x * WORLD_SCALE, 0.66, b.y * WORLD_SCALE);
      mesh.rotation.x = b.spin;
      mesh.rotation.z = b.spin * 0.72;
    }
    for (const [id, mesh] of this.bossBoulderMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.bossBoulderGroup.remove(mesh);
        this.bossBoulderMeshes.delete(id);
      }
    }
  }

  /**
   * Creates a lightweight additive GLSL shader for flowing emerald/cyan/violet
   * Aurora Borealis overhead ribbons & volumetric light shafts.
   */
  private createCaveAuroraRibbonMaterial(phaseOffset = 0, opacityScale = 0.62): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: this.elapsed },
        uPhase: { value: phaseOffset },
        uOpacity: { value: opacityScale },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPhase;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 pos = position;
          float wave = sin(uv.x * 6.28318 * 2.0 + uTime * 1.15 + uPhase) * 0.22;
          float sway = cos(uv.x * 6.28318 * 1.0 - uTime * 0.72 + uPhase) * 0.16;
          pos.z += wave * (0.35 + uv.y * 0.65);
          pos.y += sway * 0.4;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPhase;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          // Vertical curtain rays flowing across emerald -> cyan -> arctic violet
          float ray1 = sin(vUv.x * 26.0 + uTime * 1.35 + uPhase) * 0.5 + 0.5;
          float ray2 = sin(vUv.x * 44.0 - uTime * 0.95 + uPhase * 1.7) * 0.5 + 0.5;
          float curtain = pow(ray1 * 0.62 + ray2 * 0.38, 1.8);

          // Soft vertical fade (luminous core near lower-mid edge, feathered top & bottom)
          float vFade = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
          float hFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 1.0, vUv.x));

          float hueShift = sin(vUv.x * 4.5 + uTime * 0.55 + uPhase) * 0.5 + 0.5;
          vec3 emerald = vec3(0.12, 1.0, 0.72);
          vec3 cyan = vec3(0.22, 0.88, 1.0);
          vec3 violet = vec3(0.66, 0.36, 1.0);
          vec3 col = mix(emerald, cyan, smoothstep(0.15, 0.65, hueShift));
          col = mix(col, violet, smoothstep(0.45, 0.98, vUv.y) * 0.85);

          float alpha = curtain * vFade * hFade * uOpacity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  /**
   * Creates a shimmering cavern reflection shader that projects dancing emerald/cyan/violet
   * aurora caustics across the icy floor and crystal walls inside secret caves.
   */
  private createCavernReflectionMaterial(intensity = 0.42): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      uniforms: {
        uTime: { value: this.elapsed },
        uIntensity: { value: intensity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vec2 p = vWorldPos.xz * 0.62;
          float c1 = sin(p.x * 2.4 + uTime * 1.1 + cos(p.y * 2.1 - uTime * 0.85));
          float c2 = cos(p.y * 2.7 - uTime * 0.92 + sin(p.x * 1.9 + uTime * 0.72));
          float shimmer = pow(clamp((c1 * 0.5 + c2 * 0.5) * 0.5 + 0.5, 0.0, 1.0), 2.6);

          float sweep = sin(p.x * 0.8 - p.y * 0.6 + uTime * 0.68) * 0.5 + 0.5;
          vec3 col = mix(vec3(0.14, 1.0, 0.76), vec3(0.54, 0.38, 1.0), sweep);
          col = mix(col, vec3(0.45, 0.96, 1.0), shimmer * 0.55);

          float edgeFade = smoothstep(0.0, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 1.0, vUv.x))
                         * smoothstep(0.0, 0.16, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
          float alpha = (0.14 + shimmer * 0.86) * uIntensity * (0.35 + 0.65 * edgeFade);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  }

  private buildCavernAuroraCanopy(level: CompiledLevel): void {
    this.clearGroup(this.cavernAuroraGroup);
    this.cavernAuroraMats = [];
    if (!level.def.isSecretCaveLevel) return;

    // 1. Grand overhead sweeping Aurora Borealis light ribbons arching over Aurora Prism Cavern
    const ribbonConfigs = [
      { radius: 9.8, y: 4.6, height: 3.0, phase: 0.0, rotY: 0.25 },
      { radius: 7.2, y: 5.2, height: 2.7, phase: 2.1, rotY: -0.9 },
      { radius: 12.2, y: 4.0, height: 3.3, phase: 4.2, rotY: 1.45 },
    ];
    for (const cfg of ribbonConfigs) {
      const mat = this.createCaveAuroraRibbonMaterial(cfg.phase, 0.62);
      const geo = new THREE.CylinderGeometry(cfg.radius, cfg.radius * 1.04, cfg.height, 48, 4, true, 0, Math.PI * 1.35);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.y = cfg.y;
      mesh.rotation.y = cfg.rotY;
      this.cavernAuroraGroup.add(mesh);
      this.cavernAuroraMats.push(mat);
    }

    // 2. Shimmering Aurora Cavern Floor Reflection overlay across the entire icy cavern
    const floorReflectMat = this.createCavernReflectionMaterial(0.46);
    const floorReflectGeo = new THREE.CircleGeometry(MAZE_UNIT_RADIUS * WORLD_SCALE * 0.99, 56);
    floorReflectGeo.rotateX(-Math.PI / 2);
    const floorReflectMesh = new THREE.Mesh(floorReflectGeo, floorReflectMat);
    floorReflectMesh.position.y = 0.028;
    this.cavernAuroraGroup.add(floorReflectMesh);
    this.cavernAuroraMats.push(floorReflectMat);
  }

  private buildSecretCaves(level: CompiledLevel): void {
    this.clearGroup(this.secretCavesGroup);
    this.secretCaveVisuals = [];
    if (!level.secretCaves || level.secretCaves.length === 0) return;

    const halfT = WALL_THICK_W * 0.5;
    const extrudeOpts: THREE.ExtrudeGeometryOptions = {
      depth: WALL_HEIGHT - 0.1,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 16,
    };

    for (const cave of level.secretCaves) {
      const span = cave.endRad - cave.startRad;
      const rInFloor = (cave.innerRadius - 4) * WORLD_SCALE;
      const rOutFloor = (cave.outerRadius + 7) * WORLD_SCALE;
      const midR = (cave.innerRadius + cave.outerRadius) * 0.5 * WORLD_SCALE;
      const centerX = Math.cos(cave.angleRad) * midR;
      const centerZ = Math.sin(cave.angleRad) * midR;
      const auroraMats: THREE.ShaderMaterial[] = [];
      const reflectionMats: THREE.ShaderMaterial[] = [];

      // 1. Enchanted Ice Cave Floor Slab extending outward from the outer ring
      const floorShape = new THREE.Shape();
      const steps = 16;
      floorShape.moveTo(Math.cos(cave.startRad) * rOutFloor, Math.sin(cave.startRad) * rOutFloor);
      for (let i = 1; i <= steps; i++) {
        const a = cave.startRad + (span * i) / steps;
        floorShape.lineTo(Math.cos(a) * rOutFloor, Math.sin(a) * rOutFloor);
      }
      for (let i = steps; i >= 0; i--) {
        const a = cave.startRad + (span * i) / steps;
        floorShape.lineTo(Math.cos(a) * rInFloor, Math.sin(a) * rInFloor);
      }
      floorShape.closePath();

      const floorGeo = new THREE.ExtrudeGeometry(floorShape, {
        depth: 0.86,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.05,
        bevelSegments: 2,
      });
      floorGeo.rotateX(Math.PI / 2);
      floorGeo.translate(0, -0.02, 0);
      const floorMesh = new THREE.Mesh(floorGeo, this.iceFloorMat);
      floorMesh.receiveShadow = true;
      this.secretCavesGroup.add(floorMesh);

      // 1b. Shimmering Aurora Cavern Floor Reflection layer inside the cave alcove
      const reflectGeo = new THREE.RingGeometry(
        (cave.innerRadius + 4) * WORLD_SCALE,
        (cave.outerRadius - 4) * WORLD_SCALE,
        20,
        2,
        cave.startRad + 0.02,
        span - 0.04
      );
      reflectGeo.rotateX(Math.PI / 2);
      const floorReflectMat = this.createCavernReflectionMaterial(0.58);
      const reflectMesh = new THREE.Mesh(reflectGeo, floorReflectMat);
      reflectMesh.position.y = 0.032;
      this.secretCavesGroup.add(reflectMesh);
      reflectionMats.push(floorReflectMat);

      // 1c. Shimmering Cavern Reflections along the inner curved crystal back wall
      const wallReflectMat = this.createCavernReflectionMaterial(0.46);
      const wallReflectGeo = new THREE.CylinderGeometry(
        (cave.outerRadius - 6) * WORLD_SCALE,
        (cave.outerRadius - 6) * WORLD_SCALE,
        WALL_HEIGHT * 0.92,
        16,
        1,
        true,
        Math.PI * 0.5 - cave.endRad,
        span
      );
      const wallReflectMesh = new THREE.Mesh(wallReflectGeo, wallReflectMat);
      wallReflectMesh.position.y = WALL_HEIGHT * 0.48;
      this.secretCavesGroup.add(wallReflectMesh);
      reflectionMats.push(wallReflectMat);

      // 1d. Dynamic Aurora Borealis Overhead Lighting Ribbons hovering above the secret cave
      for (let rIdx = 0; rIdx < 2; rIdx++) {
        const aurMat = this.createCaveAuroraRibbonMaterial(rIdx * 2.4 + cave.angleRad, rIdx === 0 ? 0.68 : 0.46);
        const arcR = (cave.innerRadius + 24 + rIdx * 28) * WORLD_SCALE;
        const ribbonW = Math.max(2.6, span * arcR * 1.25);
        const ribbonGeo = new THREE.PlaneGeometry(ribbonW, 1.85, 18, 2);
        const ribbon = new THREE.Mesh(ribbonGeo, aurMat);
        ribbon.position.set(
          Math.cos(cave.angleRad) * arcR,
          2.25 + rIdx * 0.55,
          Math.sin(cave.angleRad) * arcR
        );
        ribbon.rotation.y = -cave.angleRad + Math.PI * 0.5;
        ribbon.rotation.x = rIdx === 0 ? 0.14 : -0.12;
        this.secretCavesGroup.add(ribbon);
        auroraMats.push(aurMat);
      }

      // Soft volumetric-style overhead aurora glow cone bathing the cave treasures
      const shaftMat = this.createCaveAuroraRibbonMaterial(1.1, 0.26);
      const shaftGeo = new THREE.ConeGeometry(1.65, 2.9, 16, 1, true);
      const shaft = new THREE.Mesh(shaftGeo, shaftMat);
      shaft.position.set(centerX, 1.55, centerZ);
      this.secretCavesGroup.add(shaft);
      auroraMats.push(shaftMat);

      // Flanking glowing prism crystal clusters at the cave back corners
      const spireMat = new THREE.MeshPhysicalMaterial({
        color: 0x9ef8ff,
        emissive: 0x26f2d4,
        emissiveIntensity: 1.05,
        roughness: 0.08,
        metalness: 0.22,
        clearcoat: 1.0,
        iridescence: 0.85,
        flatShading: true,
      });
      for (const sideAngle of [cave.startRad, cave.endRad]) {
        const sx = Math.cos(sideAngle) * (cave.outerRadius + 5) * WORLD_SCALE;
        const sz = Math.sin(sideAngle) * (cave.outerRadius + 5) * WORLD_SCALE;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.55, 5), spireMat);
        spire.position.set(sx, 0.76, sz);
        spire.rotation.z = (Math.random() - 0.5) * 0.22;
        spire.castShadow = true;
        this.secretCavesGroup.add(spire);

        const miniSpire = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.92, 5), spireMat);
        miniSpire.position.set(sx * 0.97, 0.45, sz * 0.97);
        miniSpire.rotation.z = 0.28;
        this.secretCavesGroup.add(miniSpire);
      }

      // 2. Movable Glacial Wall (distinct shimmering rune-etched / cracked crystalline barrier)
      const gateGroup = new THREE.Group();
      const gateR = cave.gateArc.radius * WORLD_SCALE;
      const gIn = gateR - halfT * 1.05;
      const gOut = gateR + halfT * 1.05;
      const gateShape = new THREE.Shape();
      gateShape.moveTo(Math.cos(cave.startRad) * gOut, Math.sin(cave.startRad) * gOut);
      for (let i = 1; i <= 12; i++) {
        const a = cave.startRad + (span * i) / 12;
        gateShape.lineTo(Math.cos(a) * gOut, Math.sin(a) * gOut);
      }
      for (let i = 12; i >= 0; i--) {
        const a = cave.startRad + (span * i) / 12;
        gateShape.lineTo(Math.cos(a) * gIn, Math.sin(a) * gIn);
      }
      gateShape.closePath();

      const gateGeo = new THREE.ExtrudeGeometry(gateShape, extrudeOpts);
      gateGeo.rotateX(Math.PI / 2);
      gateGeo.translate(0, WALL_HEIGHT - 0.04, 0);
      gateGeo.computeVertexNormals();

      const gateMat = new THREE.MeshPhysicalMaterial({
        color: 0x9cfcff,
        emissive: 0x1ee8d4,
        emissiveIntensity: 0.65,
        roughness: 0.08,
        metalness: 0.14,
        clearcoat: 1.0,
        iridescence: 0.72,
        transparent: true,
        opacity: 0.88,
      });
      const gateMesh = new THREE.Mesh(gateGeo, gateMat);
      gateMesh.castShadow = true;
      gateMesh.receiveShadow = true;
      gateGroup.add(gateMesh);

      // Glowing golden-cyan rune crystals & cracked seams along the movable glacial barrier
      const runeMat = new THREE.MeshStandardMaterial({
        color: 0xffe67a,
        emissive: 0xffc83c,
        emissiveIntensity: 1.35,
        roughness: 0.1,
        metalness: 0.4,
      });
      for (let k = -1; k <= 1; k++) {
        const ra = cave.angleRad + k * (span * 0.28);
        const rx = Math.cos(ra) * gateR;
        const rz = Math.sin(ra) * gateR;
        const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), runeMat);
        rune.scale.set(0.8, 1.45, 0.8);
        rune.position.set(rx, WALL_HEIGHT + 0.14, rz);
        gateGroup.add(rune);

        // Glowing vertical crack fissure on the inner face facing the outer lane
        const fx = Math.cos(ra) * (gIn - 0.04);
        const fz = Math.sin(ra) * (gIn - 0.04);
        const fissure = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.68, 0.06), runeMat);
        fissure.position.set(fx, WALL_HEIGHT * 0.52, fz);
        fissure.rotation.y = -ra;
        fissure.rotation.z = k * 0.24;
        gateGroup.add(fissure);
      }

      this.secretCavesGroup.add(gateGroup);

      // 3. Rare Golden/Prismatic Gems inside the Secret Cave
      const rareGemMeshes: THREE.Object3D[] = [];
      const rareGemMat = new THREE.MeshPhysicalMaterial({
        color: 0xffe56b,
        emissive: 0xffaa1a,
        emissiveIntensity: 1.25,
        roughness: 0.06,
        metalness: 0.35,
        clearcoat: 1.0,
        iridescence: 0.85,
        flatShading: true,
      });
      const rareHaloMat = new THREE.MeshBasicMaterial({
        color: 0xfff099,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      for (const rg of cave.rareGems) {
        const holder = new THREE.Group();
        holder.position.set(rg.x * WORLD_SCALE, 0.26, rg.y * WORLD_SCALE);
        holder.visible = !rg.collected;

        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), rareGemMat);
        core.scale.set(0.95, 1.35, 0.95);
        core.position.y = 0.52;
        core.castShadow = true;
        holder.add(core);

        const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.036, 8, 28), rareHaloMat);
        orbitRing.position.y = 0.52;
        orbitRing.rotation.x = Math.PI * 0.36;
        orbitRing.name = 'rareHalo';
        holder.add(orbitRing);

        const floorRing = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.56, 24), rareHaloMat);
        floorRing.rotation.x = -Math.PI / 2;
        floorRing.position.y = -0.22;
        holder.add(floorRing);

        this.secretCavesGroup.add(holder);
        rareGemMeshes.push(holder);
      }

      // 4. Optional Cave-Exclusive Penguin Outfit Relic Pedestal
      let outfitRelicMesh: THREE.Object3D | null = null;
      if (cave.outfitRelic) {
        const relic = new THREE.Group();
        relic.position.set(cave.outfitRelic.x * WORLD_SCALE, 0.22, cave.outfitRelic.y * WORLD_SCALE);
        relic.visible = !cave.outfitRelic.collected;

        const pedMat = new THREE.MeshPhysicalMaterial({
          color: 0x32d8ff,
          emissive: 0x7c5cff,
          emissiveIntensity: 0.95,
          roughness: 0.1,
          metalness: 0.3,
          clearcoat: 1.0,
        });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.16, 12), pedMat);
        base.position.y = -0.1;
        relic.add(base);

        const crystal = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.42, 0),
          new THREE.MeshPhysicalMaterial({
            color: 0xc882ff,
            emissive: 0x5cf2ff,
            emissiveIntensity: 1.15,
            roughness: 0.08,
            metalness: 0.28,
            clearcoat: 1.0,
            iridescence: 0.9,
          })
        );
        crystal.position.y = 0.55;
        crystal.castShadow = true;
        relic.add(crystal);

        const crownRing = new THREE.Mesh(
          new THREE.TorusGeometry(0.58, 0.04, 10, 28),
          new THREE.MeshBasicMaterial({
            color: 0xffd86b,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        crownRing.position.y = 0.55;
        crownRing.rotation.x = Math.PI * 0.4;
        crownRing.name = 'relicRing';
        relic.add(crownRing);

        this.secretCavesGroup.add(relic);
        outfitRelicMesh = relic;
      }

      this.secretCaveVisuals.push({
        gateGroup,
        rareGemMeshes,
        outfitRelicMesh,
        runeMat,
        auroraMats,
        reflectionMats,
        centerWorldLocal: new THREE.Vector3(centerX, 2.8, centerZ),
      });
    }
  }

  private getSwitchColorHex(color: 'emerald' | 'violet' | 'gold'): number {
    if (color === 'emerald') return 0x22ffb8;
    if (color === 'violet') return 0xb46bff;
    return 0xffd85a;
  }

  private buildBarrierMeshGeometry(
    kind: 'arc' | 'radial',
    arc?: { radius: number; startRad: number; endRad: number },
    radial?: { angleRad: number; rInner: number; rOuter: number }
  ): THREE.BufferGeometry {
    const halfT = WALL_THICK_W * 0.46;
    if (kind === 'arc' && arc) {
      const r = arc.radius * WORLD_SCALE;
      const rIn = r - halfT;
      const rOut = r + halfT;
      const span = arc.endRad - arc.startRad;
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(arc.startRad) * rOut, Math.sin(arc.startRad) * rOut);
      for (let i = 1; i <= 12; i++) {
        const a = arc.startRad + (span * i) / 12;
        shape.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      }
      for (let i = 12; i >= 0; i--) {
        const a = arc.startRad + (span * i) / 12;
        shape.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      }
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: WALL_HEIGHT - 0.14,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 1,
      });
      geo.rotateX(Math.PI / 2);
      geo.translate(0, WALL_HEIGHT - 0.08, 0);
      geo.computeVertexNormals();
      return geo;
    }

    const rw = radial ?? { angleRad: 0, rInner: 84, rOuter: 156 };
    const len = Math.max(0.4, (rw.rOuter - rw.rInner) * WORLD_SCALE);
    const midR = (rw.rInner + rw.rOuter) * 0.5 * WORLD_SCALE;
    const geo = new THREE.BoxGeometry(len, WALL_HEIGHT - 0.1, halfT * 1.9);
    geo.rotateY(-rw.angleRad);
    geo.translate(
      Math.cos(rw.angleRad) * midR,
      (WALL_HEIGHT - 0.1) * 0.5,
      Math.sin(rw.angleRad) * midR
    );
    return geo;
  }

  private buildPuzzleMechanics(level: CompiledLevel): void {
    this.clearGroup(this.puzzleGroup);
    this.switchVisuals = [];
    this.switchGateVisuals = [];
    this.timedBarrierVisuals = [];
    this.timeCrystalMeshes = [];

    // 1. Crystal Pressure-Plate Switches
    for (const sw of level.crystalSwitches) {
      const hex = this.getSwitchColorHex(sw.color);
      const group = new THREE.Group();
      group.position.set(sw.x * WORLD_SCALE, 0.05, sw.y * WORLD_SCALE);

      const frameMat = new THREE.MeshStandardMaterial({
        color: 0x0c2c4a,
        metalness: 0.55,
        roughness: 0.25,
      });
      const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.08, 6), frameMat);
      group.add(frame);

      const padMat = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.85,
        roughness: 0.12,
        metalness: 0.15,
        clearcoat: 1.0,
      });
      const padMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.1, 6), padMat);
      padMesh.position.y = 0.05;
      group.add(padMesh);

      const ringMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.82, 24), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.02;
      group.add(ringMesh);

      this.puzzleGroup.add(group);
      this.switchVisuals.push({ group, padMesh, padMat, ringMesh });
    }

    // 2. Switch-Linked Crystal Gates
    for (const sg of level.switchGates) {
      const hex = this.getSwitchColorHex(sg.color);
      const group = new THREE.Group();
      const geo = this.buildBarrierMeshGeometry(sg.kind, sg.arc, sg.radial);
      const mat = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.95,
        roughness: 0.08,
        metalness: 0.15,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.84,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      group.add(mesh);
      this.puzzleGroup.add(group);
      this.switchGateVisuals.push({ group, mat });
    }

    // 3. Rhythmic Timed Crystal Barriers
    for (const tb of level.timedBarriers) {
      const group = new THREE.Group();
      const geo = this.buildBarrierMeshGeometry(tb.kind, tb.arc, tb.radial);
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x52e8ff,
        emissive: 0x24b4ff,
        emissiveIntensity: 1.0,
        roughness: 0.08,
        metalness: 0.2,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
      });
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      this.puzzleGroup.add(group);
      this.timedBarrierVisuals.push({ group, mesh, mat, baseY: 0 });
    }

    // 4. Time-Crystal Checkpoints (Ice Slide Time Attack)
    const tcMat = new THREE.MeshPhysicalMaterial({
      color: 0x4effdc,
      emissive: 0x16f2c8,
      emissiveIntensity: 1.35,
      roughness: 0.05,
      metalness: 0.2,
      clearcoat: 1.0,
      iridescence: 0.9,
      flatShading: true,
    });
    const tcHaloMat = new THREE.MeshBasicMaterial({
      color: 0x7effec,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    for (const tc of level.timeCrystals) {
      const holder = new THREE.Group();
      holder.position.set(tc.x * WORLD_SCALE, 0.24, tc.y * WORLD_SCALE);
      holder.visible = !tc.collected;

      // Double-pointed glowing hourglass crystal
      const upper = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.52, 6), tcMat);
      upper.position.y = 0.72;
      upper.rotation.x = Math.PI;
      holder.add(upper);

      const lower = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.52, 6), tcMat);
      lower.position.y = 0.26;
      holder.add(lower);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.036, 8, 28), tcHaloMat);
      ring.position.y = 0.48;
      ring.rotation.x = Math.PI * 0.35;
      ring.name = 'tcRing';
      holder.add(ring);

      const floorRing = new THREE.Mesh(new THREE.RingGeometry(0.36, 0.52, 24), tcHaloMat);
      floorRing.rotation.x = -Math.PI / 2;
      floorRing.position.y = -0.2;
      holder.add(floorRing);

      this.puzzleGroup.add(holder);
      this.timeCrystalMeshes.push(holder);
    }
  }

  public syncPuzzleMechanics(level: CompiledLevel): void {
    // 1. Sync Crystal Switches
    for (let i = 0; i < level.crystalSwitches.length && i < this.switchVisuals.length; i++) {
      const sw = level.crystalSwitches[i];
      const vis = this.switchVisuals[i];
      if (sw.activated) {
        vis.padMesh.position.y = 0.015;
        vis.padMat.emissiveIntensity = 1.9;
        vis.ringMesh.scale.setScalar(1.18 + Math.sin(this.elapsed * 5 + i) * 0.06);
      } else {
        vis.padMesh.position.y = 0.055;
        vis.padMat.emissiveIntensity = 0.75 + Math.sin(this.elapsed * 4 + i) * 0.25;
        vis.ringMesh.scale.setScalar(1.0 + Math.sin(this.elapsed * 3.5 + i) * 0.08);
      }
      vis.ringMesh.rotation.z = this.elapsed * (sw.activated ? 2.4 : 1.0);
    }

    // 2. Sync Switch Gates
    for (let i = 0; i < level.switchGates.length && i < this.switchGateVisuals.length; i++) {
      const sg = level.switchGates[i];
      const vis = this.switchGateVisuals[i];
      if (sg.opened) {
        const t = Math.min(1, sg.openAnim);
        const ease = t * t * (3 - 2 * t);
        vis.group.position.y = -ease * (WALL_HEIGHT + 0.3);
        vis.mat.opacity = Math.max(0, 0.84 * (1 - ease));
        vis.group.visible = t < 0.99;
      } else {
        vis.group.visible = true;
        vis.group.position.y = 0;
        vis.mat.emissiveIntensity = 0.8 + Math.sin(this.elapsed * 4.2 + i) * 0.25;
      }
    }

    // 3. Sync Timed Crystal Barriers
    for (let i = 0; i < level.timedBarriers.length && i < this.timedBarrierVisuals.length; i++) {
      const tb = level.timedBarriers[i];
      const vis = this.timedBarrierVisuals[i];
      vis.group.position.y = -tb.openAmount * (WALL_HEIGHT * 0.82);
      vis.mat.opacity = 0.86 - tb.openAmount * 0.68;
      if (tb.warningClose) {
        const blink = Math.sin(this.elapsed * 26) > 0;
        vis.mat.emissive.setHex(blink ? 0xffe46b : 0xff5a8c);
        vis.mat.emissiveIntensity = blink ? 1.8 : 0.9;
      } else if (tb.isOpen) {
        vis.mat.emissive.setHex(0x28ffd0);
        vis.mat.emissiveIntensity = 0.55;
      } else {
        vis.mat.emissive.setHex(0x884eff);
        vis.mat.emissiveIntensity = 1.15;
      }
    }

    // 4. Sync Time-Crystal Checkpoints
    for (let i = 0; i < level.timeCrystals.length && i < this.timeCrystalMeshes.length; i++) {
      const tc = level.timeCrystals[i];
      const mesh = this.timeCrystalMeshes[i];
      mesh.visible = !tc.collected;
      if (mesh.visible) {
        mesh.rotation.y = this.elapsed * 2.6 + i * 1.1;
        mesh.position.y = 0.24 + Math.sin(this.elapsed * 3.8 + i) * 0.12;
        const ring = mesh.getObjectByName('tcRing');
        if (ring) ring.rotation.z = -this.elapsed * 3.4;
      }
    }
  }

  /**
   * Builds Frozen Canyon 3D geometry:
   *  - Deep Chasms with dramatic multi-tiered descending icy canyon walls & subterranean mist
   *  - Rotating Ice Bridge Platforms that sweep over the chasms
   *  - Movable Glacial Barriers with carved glowing floor slide tracks
   */
  private buildFrozenCanyon(level: CompiledLevel): void {
    this.clearGroup(this.canyonGroup);
    this.rotatingPlatformPivots = [];
    this.movableBarrierPivots = [];
    this.chasmMistMeshes = [];
    this.windGustVisuals = [];

    if (
      level.chasms.length === 0 &&
      level.rotatingPlatforms.length === 0 &&
      level.movableBarriers.length === 0 &&
      level.windGusts.length === 0
    ) {
      return;
    }

    const buildArcRibbonShape = (rInW: number, rOutW: number, startRad: number, endRad: number): THREE.Shape => {
      const span = endRad - startRad;
      const steps = Math.max(10, Math.ceil((Math.abs(span) / (Math.PI * 2)) * 64));
      const shape = new THREE.Shape();
      shape.moveTo(Math.cos(startRad) * rOutW, Math.sin(startRad) * rOutW);
      for (let i = 1; i <= steps; i++) {
        const a = startRad + (span * i) / steps;
        shape.lineTo(Math.cos(a) * rOutW, Math.sin(a) * rOutW);
      }
      for (let i = steps; i >= 0; i--) {
        const a = startRad + (span * i) / steps;
        shape.lineTo(Math.cos(a) * rInW, Math.sin(a) * rInW);
      }
      shape.closePath();
      return shape;
    };

    // 1. Deep Chasms with dramatic recessed icy canyon walls, stepped cliff ledges & deep midnight gorge
    const chasmVoidMat = new THREE.MeshBasicMaterial({ color: 0x01030a, side: THREE.DoubleSide });
    const canyonLedgeMat1 = new THREE.MeshBasicMaterial({ color: 0x0b284e, side: THREE.DoubleSide });
    const canyonLedgeMat2 = new THREE.MeshBasicMaterial({ color: 0x05142e, side: THREE.DoubleSide });
    const canyonWallMat = new THREE.MeshPhysicalMaterial({
      color: 0x164a7a,
      emissive: 0x062044,
      emissiveIntensity: 0.48,
      roughness: 0.24,
      metalness: 0.14,
      clearcoat: 0.85,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const chasmRimMat = new THREE.MeshStandardMaterial({
      color: 0x7ef2ff,
      emissive: 0x22a6ff,
      emissiveIntensity: 1.15,
      roughness: 0.15,
      metalness: 0.2,
    });
    const chasmMistMat = new THREE.MeshBasicMaterial({
      color: 0x1e4eff,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (const ch of level.chasms) {
      const rInW = ch.rInner * WORLD_SCALE;
      const rOutW = ch.rOuter * WORLD_SCALE;
      const span = ch.endRad - ch.startRad;
      const radSpan = rOutW - rInW;
      const chasmShape = buildArcRibbonShape(rInW, rOutW, ch.startRad, ch.endRad);

      // Stepped receding icy canyon cliff shelves visible from top-down camera (creates dramatic gorge depth!)
      const ledge1Geo = new THREE.ShapeGeometry(chasmShape, 20);
      ledge1Geo.rotateX(Math.PI / 2);
      const ledge1Mesh = new THREE.Mesh(ledge1Geo, canyonLedgeMat1);
      ledge1Mesh.position.y = 0.014;
      this.canyonGroup.add(ledge1Mesh);

      const inset1 = Math.min(0.28, radSpan * 0.16);
      const angInset1 = Math.min(0.055, span * 0.1);
      const ledge2Geo = new THREE.ShapeGeometry(
        buildArcRibbonShape(rInW + inset1, rOutW - inset1, ch.startRad + angInset1, ch.endRad - angInset1),
        18
      );
      ledge2Geo.rotateX(Math.PI / 2);
      const ledge2Mesh = new THREE.Mesh(ledge2Geo, canyonLedgeMat2);
      ledge2Mesh.position.y = 0.019;
      this.canyonGroup.add(ledge2Mesh);

      const inset2 = Math.min(0.56, radSpan * 0.31);
      const angInset2 = Math.min(0.11, span * 0.19);
      const voidGeo = new THREE.ShapeGeometry(
        buildArcRibbonShape(rInW + inset2, rOutW - inset2, ch.startRad + angInset2, ch.endRad - angInset2),
        16
      );
      voidGeo.rotateX(Math.PI / 2);
      const voidMesh = new THREE.Mesh(voidGeo, chasmVoidMat);
      voidMesh.position.y = 0.024;
      this.canyonGroup.add(voidMesh);

      // Subtle glowing deep-canyon mist hovering in the abyssal core
      const mistGeo = new THREE.ShapeGeometry(
        buildArcRibbonShape(rInW + inset2 * 0.85, rOutW - inset2 * 0.85, ch.startRad + angInset2 * 0.85, ch.endRad - angInset2 * 0.85),
        14
      );
      mistGeo.rotateX(Math.PI / 2);
      const mistMesh = new THREE.Mesh(mistGeo, chasmMistMat);
      mistMesh.position.y = 0.029;
      this.canyonGroup.add(mistMesh);
      this.chasmMistMeshes.push(mistMesh);

      // Tiered descending icy canyon cliff walls below the surface (depth down to -4.6)
      const cliffDepth = 4.6;
      const cliffSegs = Math.max(8, Math.ceil((span / (Math.PI * 2)) * 40));
      const innerCliffGeo = new THREE.CylinderGeometry(
        rInW,
        rInW * 0.94,
        cliffDepth,
        cliffSegs,
        3,
        true,
        Math.PI * 0.5 - ch.endRad,
        span
      );
      const innerCliff = new THREE.Mesh(innerCliffGeo, canyonWallMat);
      innerCliff.position.y = -cliffDepth * 0.5 + 0.01;
      this.canyonGroup.add(innerCliff);

      const outerCliffGeo = new THREE.CylinderGeometry(
        rOutW,
        rOutW * 1.04,
        cliffDepth,
        cliffSegs,
        3,
        true,
        Math.PI * 0.5 - ch.endRad,
        span
      );
      const outerCliff = new THREE.Mesh(outerCliffGeo, canyonWallMat);
      outerCliff.position.y = -cliffDepth * 0.5 + 0.01;
      this.canyonGroup.add(outerCliff);

      // Two end-cap icy cliff ledges + glowing frost-crystal rim markers along both chasm edges
      const rimThickness = 0.11;
      const midR = (rInW + rOutW) * 0.5;
      const radLen = rOutW - rInW;
      for (const edgeAngle of [ch.startRad, ch.endRad]) {
        const edgeRim = new THREE.Mesh(new THREE.BoxGeometry(radLen, 0.08, rimThickness), chasmRimMat);
        edgeRim.position.set(Math.cos(edgeAngle) * midR, 0.04, Math.sin(edgeAngle) * midR);
        edgeRim.rotation.y = -edgeAngle;
        this.canyonGroup.add(edgeRim);

        // Steep cliff face at each end of the chasm
        const endCliff = new THREE.Mesh(new THREE.PlaneGeometry(radLen, cliffDepth), canyonWallMat);
        endCliff.position.set(Math.cos(edgeAngle) * midR, -cliffDepth * 0.5 + 0.01, Math.sin(edgeAngle) * midR);
        endCliff.rotation.y = -edgeAngle;
        this.canyonGroup.add(endCliff);
      }

      // Luminous inner & outer rim arcs framing the chasm lip
      for (const rimR of [rInW, rOutW]) {
        const rimShape = buildArcRibbonShape(rimR - 0.055, rimR + 0.055, ch.startRad, ch.endRad);
        const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
          depth: 0.065,
          bevelEnabled: false,
          curveSegments: 20,
        });
        rimGeo.rotateX(Math.PI / 2);
        rimGeo.translate(0, 0.065, 0);
        const rimMesh = new THREE.Mesh(rimGeo, chasmRimMat);
        this.canyonGroup.add(rimMesh);
      }
    }

    // 2. Rotating Ice Bridge Platforms
    const bridgeDeckMat = new THREE.MeshPhysicalMaterial({
      color: 0x9ef6ff,
      emissive: 0x1688cc,
      emissiveIntensity: 0.42,
      roughness: 0.12,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      iridescence: 0.45,
    });
    const bridgeRailMat = new THREE.MeshStandardMaterial({
      color: 0x52ffea,
      emissive: 0x18e0c8,
      emissiveIntensity: 1.25,
      roughness: 0.14,
      metalness: 0.28,
    });
    const bridgeChevronMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });

    for (const rp of level.rotatingPlatforms) {
      const pivot = new THREE.Group();
      const rInW = (rp.radius - rp.radialHalfWidth) * WORLD_SCALE;
      const rOutW = (rp.radius + rp.radialHalfWidth) * WORLD_SCALE;
      const halfSpan = rp.widthRad * 0.5;

      // Sculpted beveled ice bridge deck centered at angle = 0 in pivot space
      const deckShape = buildArcRibbonShape(rInW, rOutW, -halfSpan, halfSpan);
      const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.03,
        bevelSegments: 2,
        curveSegments: 18,
      });
      deckGeo.rotateX(Math.PI / 2);
      deckGeo.translate(0, 0.12, 0);
      const deckMesh = new THREE.Mesh(deckGeo, bridgeDeckMat);
      deckMesh.castShadow = true;
      deckMesh.receiveShadow = true;
      pivot.add(deckMesh);

      // Luminous guide rails along inner and outer arcs of the moving bridge (golden-amber trim on narrow oscillating bridges)
      const narrowRailMat = rp.isNarrow
        ? new THREE.MeshStandardMaterial({
            color: 0xffe27a,
            emissive: 0xffa62b,
            emissiveIntensity: 1.25,
            roughness: 0.14,
            metalness: 0.28,
          })
        : bridgeRailMat;
      for (const railR of [rInW + 0.06, rOutW - 0.06]) {
        const railShape = buildArcRibbonShape(railR - 0.045, railR + 0.045, -halfSpan, halfSpan);
        const railGeo = new THREE.ExtrudeGeometry(railShape, {
          depth: 0.09,
          bevelEnabled: false,
          curveSegments: 16,
        });
        railGeo.rotateX(Math.PI / 2);
        railGeo.translate(0, 0.19, 0);
        pivot.add(new THREE.Mesh(railGeo, narrowRailMat));
      }

      // Glowing ice-crystal chevron on the bridge center showing motion direction
      const midR = (rInW + rOutW) * 0.5;
      const chev = new THREE.Mesh(new THREE.CircleGeometry(rp.isNarrow ? 0.26 : 0.32, 3), bridgeChevronMat);
      chev.rotation.x = -Math.PI / 2;
      chev.rotation.z = rp.angularSpeedRad >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      chev.position.set(midR, 0.165, 0);
      pivot.add(chev);

      // Subtle guide track showing the oscillation span for narrow moving bridges
      if (rp.oscillateArcRad > 0.001) {
        const spanStart = rp.baseAngleRad - rp.oscillateArcRad;
        const spanEnd = rp.baseAngleRad + rp.oscillateArcRad;
        const railTrackShape = buildArcRibbonShape(midR - 0.06, midR + 0.06, spanStart, spanEnd);
        const railTrackGeo = new THREE.ShapeGeometry(railTrackShape, 18);
        railTrackGeo.rotateX(Math.PI / 2);
        const railTrackMat = new THREE.MeshBasicMaterial({
          color: 0x7ef8ff,
          transparent: true,
          opacity: 0.24,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const railTrackMesh = new THREE.Mesh(railTrackGeo, railTrackMat);
        railTrackMesh.position.y = 0.045;
        this.canyonGroup.add(railTrackMesh);
      }

      pivot.rotation.y = -rp.angleRad;
      this.canyonGroup.add(pivot);
      this.rotatingPlatformPivots.push(pivot);
    }

    // 3. Movable Glacial Barriers + Carved Glowing Floor Slide Tracks
    const trackMat = new THREE.MeshBasicMaterial({
      color: 0xffe27a,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const barrierBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x72dcff,
      emissive: 0x10588c,
      emissiveIntensity: 0.45,
      roughness: 0.14,
      metalness: 0.18,
      clearcoat: 1.0,
      iridescence: 0.5,
      flatShading: true,
    });

    for (const mb of level.movableBarriers) {
      const rInW = mb.rInner * WORLD_SCALE;
      const rOutW = mb.rOuter * WORLD_SCALE;
      const midR = (rInW + rOutW) * 0.5;
      const len = Math.max(0.2, rOutW - rInW - 0.12);

      // Glowing floor track arc showing the exact slide range [minAngleRad..maxAngleRad]
      const trackShape = buildArcRibbonShape(midR - 0.11, midR + 0.11, mb.minAngleRad, mb.maxAngleRad);
      const trackGeo = new THREE.ShapeGeometry(trackShape, 18);
      trackGeo.rotateX(Math.PI / 2);
      const trackMesh = new THREE.Mesh(trackGeo, trackMat);
      trackMesh.position.y = 0.025;
      this.canyonGroup.add(trackMesh);

      // Pivot group for the sliding glacial slab
      const pivot = new THREE.Group();
      const slabGeo = new THREE.BoxGeometry(len, WALL_HEIGHT * 0.96, WALL_THICK_W * 1.45);
      const slab = new THREE.Mesh(slabGeo, barrierBodyMat);
      slab.position.set(midR, WALL_HEIGHT * 0.48, 0);
      slab.castShadow = true;
      slab.receiveShadow = true;
      pivot.add(slab);

      // Luminous push-rune crest along the top of the movable barrier
      const runeHex = mb.triggerSwitchId ? 0x38ffd4 : 0xffd65a;
      const runeMat = new THREE.MeshStandardMaterial({
        color: runeHex,
        emissive: runeHex,
        emissiveIntensity: 1.15,
        roughness: 0.16,
        metalness: 0.25,
      });
      const crest = new THREE.Mesh(new THREE.BoxGeometry(len * 0.78, 0.12, WALL_THICK_W * 0.85), runeMat);
      crest.position.set(midR, WALL_HEIGHT * 0.98, 0);
      pivot.add(crest);

      pivot.rotation.y = -mb.angleRad;
      this.canyonGroup.add(pivot);
      this.movableBarrierPivots.push({ pivot, runeMat });
    }

    // 4. Periodic Directional Wind Gust Zones (glowing wind lanes + directional chevrons + swirling snow streaks)
    for (const wg of level.windGusts) {
      const rInW = wg.rInner * WORLD_SCALE;
      const rOutW = wg.rOuter * WORLD_SCALE;
      const midR = (rInW + rOutW) * 0.5;
      const zoneShape = buildArcRibbonShape(rInW + 0.06, rOutW - 0.06, wg.startRad, wg.endRad);
      const zoneGeo = new THREE.ShapeGeometry(zoneShape, 16);
      zoneGeo.rotateX(Math.PI / 2);
      const floorMat = new THREE.MeshBasicMaterial({
        color: 0x7ef6ff,
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const floorMesh = new THREE.Mesh(zoneGeo, floorMat);
      floorMesh.position.y = 0.032;
      this.canyonGroup.add(floorMesh);

      // Three glowing directional wind chevrons along the arc pointing in pushAngleRad
      const chevronMats: THREE.MeshBasicMaterial[] = [];
      for (let c = 0; c < 3; c++) {
        const frac = (c + 0.5) / 3;
        const a = wg.startRad + wg.spanRad * frac;
        const cMat = new THREE.MeshBasicMaterial({
          color: 0xc2fbff,
          transparent: true,
          opacity: 0.25,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        chevronMats.push(cMat);
        const chevMesh = new THREE.Mesh(new THREE.CircleGeometry(0.36, 3), cMat);
        chevMesh.rotation.x = -Math.PI / 2;
        chevMesh.rotation.z = -wg.pushAngleRad;
        chevMesh.position.set(Math.cos(a) * midR, 0.055, Math.sin(a) * midR);
        this.canyonGroup.add(chevMesh);
      }

      // Swirling 3D snow/wind streak particles streaming across this wind zone
      const streakCount = 26;
      const positions = new Float32Array(streakCount * 3);
      const streakMeta: {
        baseR: number;
        baseTheta: number;
        height: number;
        progress: number;
        speed: number;
      }[] = [];
      for (let k = 0; k < streakCount; k++) {
        const baseR = rInW + (0.12 + ((k * 0.37) % 0.76)) * (rOutW - rInW);
        const baseTheta = wg.startRad + ((k * 0.6180339) % 1) * wg.spanRad;
        const height = 0.16 + ((k * 0.29) % 0.78);
        const progress = (k / streakCount) % 1;
        const speed = 0.85 + ((k * 0.43) % 0.75);
        streakMeta.push({ baseR, baseTheta, height, progress, speed });
        positions[k * 3] = Math.cos(baseTheta) * baseR;
        positions[k * 3 + 1] = height;
        positions[k * 3 + 2] = Math.sin(baseTheta) * baseR;
      }
      const streakGeo = new THREE.BufferGeometry();
      streakGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const streakMat = new THREE.PointsMaterial({
        color: 0xe6fbff,
        size: 0.28,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const streakPoints = new THREE.Points(streakGeo, streakMat);
      this.canyonGroup.add(streakPoints);

      this.windGustVisuals.push({
        floorMat,
        chevronMats,
        streakPoints,
        streakMat,
        streakMeta,
      });
    }
  }

  public syncFrozenCanyon(level: CompiledLevel): void {
    for (let i = 0; i < level.rotatingPlatforms.length && i < this.rotatingPlatformPivots.length; i++) {
      this.rotatingPlatformPivots[i].rotation.y = -level.rotatingPlatforms[i].angleRad;
    }
    for (let i = 0; i < level.movableBarriers.length && i < this.movableBarrierPivots.length; i++) {
      const mb = level.movableBarriers[i];
      const vis = this.movableBarrierPivots[i];
      vis.pivot.rotation.y = -mb.angleRad;
      const moving = Math.abs(mb.angularVel) > 0.05 || mb.triggeredOpen;
      vis.runeMat.emissiveIntensity = moving
        ? 1.75 + Math.sin(this.elapsed * 12) * 0.35
        : 0.95 + Math.sin(this.elapsed * 3.5 + i) * 0.25;
    }
    for (let i = 0; i < this.chasmMistMeshes.length; i++) {
      const m = this.chasmMistMeshes[i];
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.14 + Math.sin(this.elapsed * 2.1 + i * 1.4) * 0.06;
    }

    // Animate periodic directional wind gust zones & swirling snow/wind particles
    for (let i = 0; i < level.windGusts.length && i < this.windGustVisuals.length; i++) {
      const wg = level.windGusts[i];
      const vis = this.windGustVisuals[i];
      const g = wg.gustStrength;
      const tele = wg.telegraphing ? 0.5 + Math.sin(this.elapsed * 16) * 0.5 : 0;

      vis.floorMat.opacity = 0.05 + g * 0.24 + tele * 0.09;
      for (let c = 0; c < vis.chevronMats.length; c++) {
        const wave = Math.sin(this.elapsed * 7.5 - c * 1.1) * 0.5 + 0.5;
        vis.chevronMats[c].opacity = 0.14 + g * (0.42 + wave * 0.42) + tele * 0.24;
      }

      vis.streakMat.opacity = g > 0.03 ? 0.25 + g * 0.72 : tele * 0.22;
      if (g > 0.02 || wg.telegraphing) {
        const posAttr = vis.streakPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const travelDist = 2.6;
        const speedMult = g > 0.02 ? 1.45 + g * 1.9 : 0.45;
        for (let k = 0; k < vis.streakMeta.length; k++) {
          const meta = vis.streakMeta[k];
          const p = (meta.progress + this.elapsed * meta.speed * speedMult) % 1;
          const centered = (p - 0.5) * travelDist;
          const bx = Math.cos(meta.baseTheta) * meta.baseR;
          const bz = Math.sin(meta.baseTheta) * meta.baseR;
          const swirl = Math.sin(this.elapsed * 6.5 + k * 1.7) * 0.18 * (0.3 + g);
          arr[k * 3] = bx + wg.pushDirX * centered - wg.pushDirY * swirl;
          arr[k * 3 + 1] = meta.height + Math.sin(p * Math.PI) * 0.22;
          arr[k * 3 + 2] = bz + wg.pushDirY * centered + wg.pushDirX * swirl;
        }
        posAttr.needsUpdate = true;
      }
    }
  }

  public syncSecretCaves(level: CompiledLevel): void {
    // Animate full-cavern aurora canopy & reflections when inside the Secret Bonus Ice Cave level
    for (const mat of this.cavernAuroraMats) {
      mat.uniforms.uTime.value = this.elapsed;
    }

    const aPhase = Math.sin(this.elapsed * 0.85) * 0.5 + 0.5;
    if (this.caveAuroraLight) {
      if (level.def.isSecretCaveLevel) {
        this.caveAuroraLight.position.set(
          Math.sin(this.elapsed * 0.5) * 3.2,
          4.6,
          Math.cos(this.elapsed * 0.42) * 3.2
        );
        this.caveAuroraLight.color.setRGB(
          0.18 + aPhase * 0.44,
          0.95 - aPhase * 0.42,
          0.78 + aPhase * 0.22
        );
        this.caveAuroraLight.intensity = 7.2 + Math.sin(this.elapsed * 2.1) * 1.4;
      } else if (this.secretCaveVisuals.length > 0) {
        const firstVis = this.secretCaveVisuals[0];
        const firstCave = level.secretCaves[0];
        this.caveAuroraLight.position.copy(firstVis.centerWorldLocal);
        this.caveAuroraLight.color.setRGB(
          0.15 + aPhase * 0.45,
          0.96 - aPhase * 0.40,
          0.80 + aPhase * 0.20
        );
        this.caveAuroraLight.intensity = firstCave?.opened
          ? 6.8 + Math.sin(this.elapsed * 2.6) * 1.2
          : 3.4 + Math.sin(this.elapsed * 2.0) * 0.8;
      } else {
        this.caveAuroraLight.intensity = 0;
      }
    }

    if (!level.secretCaves) return;
    for (let i = 0; i < level.secretCaves.length && i < this.secretCaveVisuals.length; i++) {
      const cave = level.secretCaves[i];
      const vis = this.secretCaveVisuals[i];

      for (const aMat of vis.auroraMats) {
        aMat.uniforms.uTime.value = this.elapsed;
        aMat.uniforms.uOpacity.value = cave.opened ? 0.72 : 0.42;
      }
      for (const rMat of vis.reflectionMats) {
        rMat.uniforms.uTime.value = this.elapsed;
        rMat.uniforms.uIntensity.value = cave.opened ? 0.62 : 0.36;
      }

      // Animate movable glacial gate: pulse runes & vibrate when lingering, slide down/out when opened
      if (cave.opened) {
        const t = Math.min(1, cave.openAnim);
        const ease = t * t * (3 - 2 * t);
        vis.gateGroup.position.y = -ease * (WALL_HEIGHT + 0.55);
        vis.gateGroup.visible = t < 0.99;
      } else {
        vis.gateGroup.visible = true;
        const pulse = 1.05 + Math.sin(this.elapsed * 4.5 + i) * 0.45 + cave.lingerTimer * 1.4;
        vis.runeMat.emissiveIntensity = pulse;
        const tremor = cave.lingerTimer > 0.05 ? Math.sin(this.elapsed * 48) * 0.045 * Math.min(1, cave.lingerTimer / 0.5) : 0;
        vis.gateGroup.position.set(tremor, 0, -tremor);
      }

      // Animate & sync rare gems
      for (let g = 0; g < cave.rareGems.length && g < vis.rareGemMeshes.length; g++) {
        const mesh = vis.rareGemMeshes[g];
        mesh.visible = !cave.rareGems[g].collected;
        if (mesh.visible) {
          mesh.rotation.y = this.elapsed * 2.4 + g * 1.2;
          mesh.position.y = 0.26 + Math.sin(this.elapsed * 3.6 + g) * 0.12;
          const halo = mesh.getObjectByName('rareHalo');
          if (halo) halo.rotation.z = -this.elapsed * 3.2;
        }
      }

      // Animate & sync outfit relic
      if (vis.outfitRelicMesh && cave.outfitRelic) {
        vis.outfitRelicMesh.visible = !cave.outfitRelic.collected;
        if (vis.outfitRelicMesh.visible) {
          vis.outfitRelicMesh.rotation.y = -this.elapsed * 2.0;
          vis.outfitRelicMesh.position.y = 0.24 + Math.sin(this.elapsed * 3.2 + 1.5) * 0.12;
          const ring = vis.outfitRelicMesh.getObjectByName('relicRing');
          if (ring) ring.rotation.z = this.elapsed * 2.8;
        }
      }
    }
  }

  private rebuildCollectibles(level: CompiledLevel): void {
    this.clearGroup(this.gemsGroup);
    this.clearGroup(this.powerUpsGroup);
    this.gemMeshes = [];
    this.powerUpMeshes = [];

    const glowRingGeo = new THREE.RingGeometry(0.32, 0.46, 20);

    for (const g of level.gems) {
      const holder = new THREE.Group();
      holder.position.set(g.x * WORLD_SCALE, 0.18, g.y * WORLD_SCALE);
      holder.visible = !g.collected;

      if (this.gemTemplate) {
        holder.add(this.gemTemplate.clone());
      } else {
        const fallback = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.38, 0),
          new THREE.MeshStandardMaterial({
            color: 0x5eeeff,
            emissive: 0x22c8ff,
            emissiveIntensity: 1.1,
            roughness: 0.1,
          })
        );
        fallback.position.y = 0.45;
        holder.add(fallback);
      }

      const ring = new THREE.Mesh(
        glowRingGeo.clone(),
        new THREE.MeshBasicMaterial({ color: 0x62f2ff, transparent: true, opacity: 0.45, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.15;
      holder.add(ring);

      this.gemsGroup.add(holder);
      this.gemMeshes.push(holder);
    }

    for (const pu of level.powerUps) {
      const holder = new THREE.Group();
      holder.position.set(pu.x * WORLD_SCALE, 0.18, pu.y * WORLD_SCALE);
      holder.visible = !pu.collected;

      if (pu.type === 'husky') {
        if (this.huskyTemplate) {
          const pup = this.huskyTemplate.clone();
          pup.scale.multiplyScalar(0.88);
          pup.position.y = -0.14;
          holder.add(pup);
        } else {
          const fallback = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.46, 0),
            new THREE.MeshStandardMaterial({ color: 0xaad8ff, emissive: 0x38c8ff, emissiveIntensity: 0.75, roughness: 0.35 })
          );
          fallback.position.y = 0.45;
          holder.add(fallback);
        }
        const ring = new THREE.Mesh(
          glowRingGeo.clone(),
          new THREE.MeshBasicMaterial({ color: 0xffd86b, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.14;
        ring.scale.setScalar(1.38);
        holder.add(ring);
      } else {
        const tmpl = pu.type === 'shield' ? this.shieldTemplate : this.speedTemplate;
        if (tmpl) {
          holder.add(tmpl.clone());
        } else {
          const col = pu.type === 'shield' ? 0x3cc8ff : 0xffcf40;
          const fallback = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.42, 0),
            new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.15 })
          );
          fallback.position.y = 0.45;
          holder.add(fallback);
        }

        const ringCol = pu.type === 'shield' ? 0x55e2ff : 0xffd24c;
        const ring = new THREE.Mesh(
          glowRingGeo.clone(),
          new THREE.MeshBasicMaterial({ color: ringCol, transparent: true, opacity: 0.55, side: THREE.DoubleSide })
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.15;
        holder.add(ring);
      }

      this.powerUpsGroup.add(holder);
      this.powerUpMeshes.push(holder);
    }
  }

  public syncCollectibleVisibility(level: CompiledLevel): void {
    for (let i = 0; i < level.gems.length && i < this.gemMeshes.length; i++) {
      this.gemMeshes[i].visible = !level.gems[i].collected;
    }
    for (let i = 0; i < level.powerUps.length && i < this.powerUpMeshes.length; i++) {
      this.powerUpMeshes[i].visible = !level.powerUps[i].collected;
    }
    for (let i = 0; i < level.breakableBlocks.length && i < this.breakableBlockMeshes.length; i++) {
      this.breakableBlockMeshes[i].visible = !level.breakableBlocks[i].broken;
    }
    this.syncSecretCaves(level);
  }

  public setRidingHusky(riding: boolean): void {
    this.ridingHusky = riding;
    this.huskyMountRig.visible = riding && !this.isSnowboardMode;
    if (this.penguinModel) {
      this.penguinModel.position.y = this.penguinBaseY + (riding && !this.isSnowboardMode ? 0.58 : 0);
      this.penguinModel.position.z = riding && !this.isSnowboardMode ? -0.06 : 0;
    }
    this.hatAnchor.position.y = riding && !this.isSnowboardMode ? 1.96 : 1.38;
    this.hatAnchor.position.z = riding && !this.isSnowboardMode ? -0.04 : 0.02;
  }

  public setMazeAngle(mazeAngle: number): void {
    // 2D (x cosA - y sinA, x sinA + y cosA) corresponds to Three.js rotation.y = -mazeAngle
    this.mazeGroup.rotation.y = -mazeAngle;
  }

  public triggerPenguinBounce(amount = 0.24): void {
    this.penguinScalePulse = Math.max(this.penguinScalePulse, Math.min(0.42, amount));
  }

  /**
   * Directional elastic squash-and-stretch impulse:
   * negative values squash wide on wall impacts / landings,
   * positive values stretch tall on jump / ramp launches.
   */
  public triggerPenguinSquash(amount: number): void {
    this.penguinSquash = THREE.MathUtils.clamp(this.penguinSquash + amount, -0.34, 0.36);
    this.penguinSquashVel += amount * 7.5;
  }

  public triggerPenguinCelebrate(duration = 0.55): void {
    this.penguinCelebrateTimer = Math.max(this.penguinCelebrateTimer, duration);
    this.triggerPenguinSquash(0.18);
  }

  /**
   * Triggers an expressive 3D penguin emote dance:
   * - 'slide': playful belly-slide wiggle with kicking flippers
   * - 'flip': joyful celebratory backflip + twirl hop
   * - 'squawk': puffed-up cheerful squawk with rapid wing flaps & head bob
   */
  public triggerPenguinEmote(kind: EmoteKind): void {
    this.activeEmote = kind;
    this.emoteDuration = kind === 'flip' ? 0.92 : kind === 'slide' ? 1.15 : 0.85;
    this.emoteTimer = this.emoteDuration;
    this.penguinCelebrateTimer = Math.max(this.penguinCelebrateTimer, this.emoteDuration * 0.9);
    if (kind === 'squawk') {
      this.triggerPenguinSquash(0.28);
      this.triggerPenguinBounce(0.26);
    } else if (kind === 'flip') {
      this.triggerPenguinSquash(0.32);
      this.triggerPenguinBounce(0.3);
    } else {
      this.triggerPenguinSquash(-0.24);
    }
  }

  public getActiveEmote(): EmoteKind | null {
    return this.emoteTimer > 0 ? this.activeEmote : null;
  }

  public startVictoryCelebration(style: VictoryAnimStyle, wx = 0, wy = 0, isGrand = false): void {
    this.victoryAnimStyle = style;
    this.victoryShowerTimer = 0.25;
    this.spawnConfettiBurst(wx * WORLD_SCALE, 1.05, wy * WORLD_SCALE, isGrand ? 76 : 52);
    this.emitFrostSparkleBurst(wx * WORLD_SCALE, 0.85, wy * WORLD_SCALE, isGrand ? 48 : 34, true);
  }

  public getVictoryAnimStyle(): VictoryAnimStyle {
    return this.victoryAnimStyle;
  }

  public hasActiveConfetti(): boolean {
    return this.confettiParticles.length > 0;
  }

  /**
   * Spawns a festive 3D burst of colorful tumbling confetti ribbons & icy sparkle prisms
   * around the penguin and exit portal!
   */
  public spawnConfettiBurst(wx: number, wy: number, wz: number, count = 48): void {
    const palette = [0xffe27a, 0x5ef6ff, 0xff6b9d, 0x4effc8, 0xb87bff, 0xffffff, 0xff9f43];
    const cap = this.graphicsQuality === 'ultra' ? 160 : this.graphicsQuality === 'high' ? 110 : 65;
    for (let i = 0; i < count; i++) {
      if (this.confettiParticles.length >= cap) break;
      const colorHex = palette[i % palette.length];
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.96,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.confettiGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const horizSpeed = 1.4 + Math.random() * 4.4;
      mesh.position.set(
        wx + (Math.random() - 0.5) * 0.65,
        wy + Math.random() * 0.6,
        wz + (Math.random() - 0.5) * 0.65
      );
      const s = 0.72 + Math.random() * 0.88;
      mesh.scale.set(s, s * (0.65 + Math.random() * 0.7), s);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      this.confettiGroup.add(mesh);
      const maxLife = 1.65 + Math.random() * 1.15;
      this.confettiParticles.push({
        mesh,
        vx: Math.cos(ang) * horizSpeed,
        vy: 3.4 + Math.random() * 4.2,
        vz: Math.sin(ang) * horizSpeed,
        rx: (Math.random() - 0.5) * 12,
        ry: (Math.random() - 0.5) * 12,
        rz: (Math.random() - 0.5) * 10,
        swayPhase: Math.random() * Math.PI * 2,
        life: maxLife,
        maxLife,
      });
    }
  }

  public updatePenguin(
    wx: number,
    wy: number,
    vx: number,
    vy: number,
    facingRad: number,
    hasShield: boolean,
    speedBoostActive: boolean,
    fallAnim: number,
    winAnim: number,
    dt: number,
    airHeight = 0,
    trickKind: TrickKind | null = null,
    trickProgress = 0
  ): void {
    const px = wx * WORLD_SCALE;
    const pz = wy * WORLD_SCALE;
    const speed = Math.hypot(vx, vy);

    if (this.emoteTimer > 0) {
      this.emoteTimer = Math.max(0, this.emoteTimer - dt);
      if (this.emoteTimer <= 0) {
        this.activeEmote = null;
      }
    }
    const emoteKind = this.emoteTimer > 0 ? this.activeEmote : null;
    const emoteT =
      emoteKind && this.emoteDuration > 0
        ? Math.max(0, Math.min(1, 1 - this.emoteTimer / this.emoteDuration))
        : 0;

    if (fallAnim > 0) {
      this.penguinShadow.visible = false;
      const t = Math.min(1, fallAnim);
      const drop = t < 0.22 ? Math.sin((t / 0.22) * Math.PI) * 0.28 : -Math.pow((t - 0.22) / 0.78, 1.85) * 4.4;
      this.penguinRoot.position.set(px, drop, pz);
      const s = t < 0.22 ? 1.0 : Math.max(0.04, 1 - ((t - 0.22) / 0.78) * 0.9);
      this.penguinRoot.scale.setScalar(s);
      this.penguinTilt.rotation.set(t * 7.2, t * 11.5, t * 5.4);
      if (this.flipperL) this.flipperL.rotation.z = 0.65 + Math.sin(this.elapsed * 34) * 0.45;
      if (this.flipperR) this.flipperR.rotation.z = -0.65 - Math.sin(this.elapsed * 34) * 0.45;
      if (this.scarfTail) this.scarfTail.rotation.x = 0.65 + Math.sin(this.elapsed * 28) * 0.35;
      this.shieldAura.visible = false;
      this.speedAura.visible = false;
      this.penguinLight.intensity = 0;
      return;
    }

    if (winAnim > 0) {
      this.penguinShadow.visible = false;
      const t = Math.min(1, winAnim);

      // Periodic celebratory confetti & icy sparkle fountains while the penguin dances at the portal!
      this.victoryShowerTimer -= dt;
      if (this.victoryShowerTimer <= 0) {
        this.victoryShowerTimer = 0.48;
        this.spawnConfettiBurst(px, 1.35, pz, 14);
        this.emitFrostSparkleBurst(px, 1.1, pz, 10, true);
      }

      // Three joyful 3D celebratory penguin victory dances right at the portal!
      let baseHoverY = 0.65;
      let extraY = 0;
      let scaleY = 1.0;
      let rotX = 0;
      let rotY = 0;
      let rotZ = 0;
      let flapSpeed = 26;

      if (this.victoryAnimStyle === 'hop_spin') {
        // Joyful triple hop-spin with triumphant 720-degree twirl & squash-stretch!
        const hopWave = Math.abs(Math.sin(this.elapsed * 5.8));
        baseHoverY = 0.55 + Math.min(1, t) * 0.65 + hopWave * 0.85;
        scaleY = 0.92 + hopWave * 0.26;
        rotX = -hopWave * 0.24;
        rotY = t * Math.PI * 4.0 + this.elapsed * 2.4;
        rotZ = Math.sin(this.elapsed * 7.2) * 0.16;
        flapSpeed = 30;
      } else if (this.victoryAnimStyle === 'wing_dance') {
        // Energetic side-to-side wing-flapping dance with rhythmic head-bobs & beat hops!
        const beat = Math.abs(Math.sin(this.elapsed * 7.4));
        baseHoverY = 0.55 + Math.min(1, t) * 0.6 + beat * 0.46;
        scaleY = 0.94 + beat * 0.22;
        rotX = -0.14 + Math.sin(this.elapsed * 7.4) * 0.2;
        rotY = Math.sin(this.elapsed * 3.7) * 0.85 + Math.min(1, t) * Math.PI * 2;
        rotZ = Math.sin(this.elapsed * 7.4) * 0.34;
        flapSpeed = 36;
      } else {
        // Playful slide-twirl: cheeky belly-slide swoop popping into a sparkling aerial spiral!
        const cycle = (this.elapsed * 0.9) % 1;
        if (cycle < 0.38) {
          const dip = Math.sin((cycle / 0.38) * Math.PI);
          baseHoverY = 0.45 + Math.min(1, t) * 0.5 - dip * 0.22;
          scaleY = 1.0 - dip * 0.15;
          rotX = dip * 1.15;
          rotY = this.elapsed * 3.2;
          rotZ = Math.sin(this.elapsed * 14) * 0.25 * dip;
        } else {
          const soar = Math.sin(((cycle - 0.38) / 0.62) * Math.PI);
          baseHoverY = 0.65 + Math.min(1, t) * 0.65 + soar * 0.95;
          scaleY = 1.0 + soar * 0.22;
          rotX = -soar * 0.28;
          rotY = this.elapsed * 6.5;
          rotZ = Math.sin(this.elapsed * 8.0) * 0.14;
        }
        flapSpeed = 28;
      }

      if (emoteKind === 'slide') {
        const bellyCurve = Math.sin(emoteT * Math.PI);
        extraY = -0.25 * bellyCurve;
        rotX = bellyCurve * 1.28;
        rotZ = Math.sin(emoteT * Math.PI * 6) * 0.36 * bellyCurve;
        scaleY = 1 - bellyCurve * 0.16;
      } else if (emoteKind === 'flip') {
        const hop = Math.sin(emoteT * Math.PI);
        extraY = hop * 1.45;
        rotX = -emoteT * Math.PI * 2;
        rotY = emoteT * Math.PI * 2;
        scaleY = 1 + hop * 0.18;
      } else if (emoteKind === 'squawk') {
        const puff = Math.abs(Math.sin(emoteT * Math.PI * 3));
        extraY = puff * 0.36;
        rotX = -puff * 0.38;
        rotZ = Math.sin(emoteT * Math.PI * 6) * 0.18;
        scaleY = 1 + puff * 0.24;
        flapSpeed = 38;
      }

      this.penguinRoot.position.set(px, baseHoverY + extraY, pz);
      const scaleXZ = 1 / Math.sqrt(Math.max(0.6, scaleY));
      this.penguinRoot.scale.set(scaleXZ, scaleY, scaleXZ);
      this.penguinTilt.rotation.set(rotX, rotY, rotZ);
      if (this.flipperL) this.flipperL.rotation.z = 0.82 + Math.sin(this.elapsed * flapSpeed) * 0.38;
      if (this.flipperR) this.flipperR.rotation.z = -0.82 - Math.sin(this.elapsed * flapSpeed) * 0.38;
      if (this.scarfTail) this.scarfTail.rotation.x = 0.38 + Math.sin(this.elapsed * 22) * 0.3;
      this.penguinLight.color.setHex(emoteKind === 'flip' ? 0xffe27a : 0x62fff2);
      this.penguinLight.intensity = emoteKind ? 5.0 : 3.8;
      return;
    }

    // Ground contact shadow stays anchored on the ice and shrinks with airborne altitude
    this.penguinShadow.visible = !this.isSnowboardMode;
    this.penguinShadow.position.set(px, 0.035, pz);
    const shadowScale = Math.max(0.38, 1 - airHeight * 0.18);
    this.penguinShadow.scale.setScalar(shadowScale);
    const shadowMat = this.penguinShadow.material as THREE.ShaderMaterial;
    if (shadowMat.uniforms?.uOpacity) {
      shadowMat.uniforms.uOpacity.value = Math.max(0.14, 0.48 - airHeight * 0.1);
    }

    // Damped spring squash-and-stretch on wall bumps, jump takeoffs, landings, and pickups
    if (this.penguinScalePulse > 0.001) {
      this.penguinScalePulse *= Math.exp(-9.5 * dt);
    } else {
      this.penguinScalePulse = 0;
    }
    const springK = 190;
    const springDamp = 15;
    const accel = -springK * this.penguinSquash - springDamp * this.penguinSquashVel;
    this.penguinSquashVel += accel * dt;
    this.penguinSquash += this.penguinSquashVel * dt;
    if (Math.abs(this.penguinSquash) < 0.001 && Math.abs(this.penguinSquashVel) < 0.01) {
      this.penguinSquash = 0;
      this.penguinSquashVel = 0;
    }

    if (this.penguinCelebrateTimer > 0) {
      this.penguinCelebrateTimer = Math.max(0, this.penguinCelebrateTimer - dt);
    }

    const pulseWave = Math.sin(this.elapsed * 26) * this.penguinScalePulse;
    const airStretch = airHeight > 0.08 ? Math.min(0.14, airHeight * 0.09) : 0;
    const emoteStretch =
      emoteKind === 'squawk'
        ? Math.abs(Math.sin(emoteT * Math.PI * 3)) * 0.22
        : emoteKind === 'slide'
          ? -Math.sin(emoteT * Math.PI) * 0.16
          : 0;
    const scaleY = THREE.MathUtils.clamp(
      1 + pulseWave + this.penguinSquash + airStretch + emoteStretch,
      0.66,
      1.38
    );
    const scaleXZ = 1 / Math.sqrt(scaleY);
    this.penguinRoot.scale.set(scaleXZ, scaleY, scaleXZ);

    // Subtle idle breathing bob when resting, rhythmic glide hop when sliding, plus airborne height & emote hops
    const speedNorm = Math.min(1, speed / 420);
    const isAirborne = airHeight > 0.04;
    const idleBob = !isAirborne && speed <= 22 ? Math.sin(this.elapsed * 3.4) * 0.032 : 0;
    const slideBounce = !isAirborne && speed > 22 ? Math.abs(Math.sin(this.elapsed * (7.5 + speed * 0.025))) * Math.min(0.15, speed * 0.00048) : 0;
    const celebrateHop = this.penguinCelebrateTimer > 0 && !isAirborne && !emoteKind ? Math.sin((this.penguinCelebrateTimer / 0.55) * Math.PI) * 0.16 : 0;
    const emoteHop =
      emoteKind === 'flip'
        ? Math.sin(emoteT * Math.PI) * 1.15
        : emoteKind === 'squawk'
          ? Math.abs(Math.sin(emoteT * Math.PI * 3)) * 0.28
          : 0;
    this.penguinRoot.position.set(px, airHeight + idleBob + slideBounce + celebrateHop + emoteHop, pz);

    // Orient penguin so its belly/beak (+Z in GLB) faces along its movement direction
    const targetYaw = speed > 16 ? Math.atan2(vx, vy) : -facingRad + Math.PI;
    let diff = targetYaw - this.penguinRoot.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.penguinRoot.rotation.y += diff * Math.min(1, dt * 11.5);

    // Expressive dynamic carving lean, playful waddle sway + acrobatic 3D flip/spin tricks & emote dances
    const waddleRoll = !isAirborne && speed > 18 ? Math.sin(this.elapsed * (8.5 + speedNorm * 7)) * 0.09 * Math.min(1, speed / 120) : 0;
    const targetBank = THREE.MathUtils.clamp(-diff * 1.05 * Math.max(0.28, speedNorm) + waddleRoll, -0.58, 0.58);
    this.smoothBank += (targetBank - this.smoothBank) * Math.min(1, dt * 11);
    const targetPitch = speedNorm * 0.38 + (speedBoostActive ? 0.12 : 0) - (isAirborne ? 0.12 : 0);

    if (trickKind && trickProgress > 0 && trickProgress < 1) {
      const eased = trickProgress < 0.5
        ? 2 * trickProgress * trickProgress
        : 1 - Math.pow(-2 * trickProgress + 2, 2) / 2;
      const tau = Math.PI * 2;
      if (trickKind === 'spin360') {
        this.penguinTilt.rotation.set(targetPitch * 0.5, eased * tau, this.smoothBank * 0.5);
      } else if (trickKind === 'backflip') {
        this.penguinTilt.rotation.set(-eased * tau, 0, this.smoothBank * 0.3);
      } else if (trickKind === 'frontflip') {
        this.penguinTilt.rotation.set(eased * tau, 0, this.smoothBank * 0.3);
      } else {
        // barrel_roll
        this.penguinTilt.rotation.set(targetPitch * 0.4, eased * Math.PI, eased * tau);
      }
    } else if (emoteKind) {
      if (emoteKind === 'slide') {
        const belly = Math.sin(emoteT * Math.PI);
        this.penguinTilt.rotation.set(
          belly * 1.24,
          Math.sin(emoteT * Math.PI * 4) * 0.22 * belly,
          Math.sin(emoteT * Math.PI * 6) * 0.34 * belly
        );
      } else if (emoteKind === 'flip') {
        const eased = emoteT < 0.5 ? 2 * emoteT * emoteT : 1 - Math.pow(-2 * emoteT + 2, 2) / 2;
        this.penguinTilt.rotation.set(-eased * Math.PI * 2, eased * Math.PI * 2, this.smoothBank * 0.25);
      } else {
        // squawk
        const puff = Math.abs(Math.sin(emoteT * Math.PI * 3));
        this.penguinTilt.rotation.set(-puff * 0.36, Math.sin(emoteT * Math.PI * 4) * 0.24, Math.sin(emoteT * Math.PI * 6) * 0.16);
      }
    } else {
      this.penguinTilt.rotation.x += (targetPitch - this.penguinTilt.rotation.x) * Math.min(1, dt * 10);
      this.penguinTilt.rotation.z = this.smoothBank;
      this.penguinTilt.rotation.y = 0;
    }

    // Expressive articulated wing flapping (joyful celebration burst, emote dance, rapid air flapping)
    const celebrating = this.penguinCelebrateTimer > 0 || emoteKind !== null;
    const flapFreq = emoteKind === 'squawk' ? 34 : celebrating ? 26 : isAirborne ? 21 : 4.5 + speedNorm * 16;
    const flapAmp = emoteKind === 'squawk' ? 0.54 : celebrating ? 0.46 : isAirborne ? 0.40 : 0.08 + speedNorm * 0.34;
    const flapWave = Math.sin(this.elapsed * flapFreq) * flapAmp;
    const balanceBias = this.smoothBank * 0.95;
    const airLift = celebrating ? 0.52 : isAirborne || trickKind ? 0.46 : 0;
    if (this.flipperL) {
      this.flipperL.rotation.z = flapWave + Math.max(-0.28, balanceBias) + speedNorm * 0.16 + airLift;
    }
    if (this.flipperR) {
      this.flipperR.rotation.z = -flapWave + Math.min(0.28, balanceBias) - speedNorm * 0.16 - airLift;
    }
    if (this.scarfTail) {
      this.scarfTail.rotation.x = 0.08 + speedNorm * 0.32 + (isAirborne ? 0.28 : 0) + Math.sin(this.elapsed * (6.5 + speedNorm * 19)) * (0.09 + speedNorm * 0.25);
    }

    // Articulated Husky companion galloping legs & happy tail wag when riding!
    if (this.ridingHusky && this.huskyMountRig.visible) {
      const gallopFreq = 8.5 + speedNorm * 14.5;
      const gallopAmp = 0.14 + speedNorm * 0.58;
      for (let i = 0; i < this.huskyLegs.length; i++) {
        const leg = this.huskyLegs[i];
        const isFront = leg.name.includes('_F');
        const isLeft = leg.name.endsWith('_L');
        const phase = (isFront ? 0 : Math.PI) + (isLeft ? 0 : 0.45);
        leg.rotation.x = Math.sin(this.elapsed * gallopFreq + phase) * gallopAmp;
      }
      if (this.huskyTail) {
        this.huskyTail.rotation.z = Math.sin(this.elapsed * (11 + speedNorm * 10)) * 0.42;
      }
    }

    // Power-up 3D auras
    this.shieldAura.visible = hasShield;
    if (hasShield) {
      this.shieldAura.rotation.y = this.elapsed * 1.6;
      const s = 1 + Math.sin(this.elapsed * 4.2) * 0.04;
      this.shieldAura.scale.setScalar(s);
    }

    this.speedAura.visible = speedBoostActive || Boolean(trickKind) || emoteKind === 'flip';
    if (this.speedAura.visible) {
      this.speedAura.rotation.y = -this.elapsed * (trickKind || emoteKind === 'flip' ? 7.5 : 4.5);
    }

    if (trickKind || emoteKind) {
      this.penguinLight.color.setHex(emoteKind === 'squawk' ? 0x6ef7d2 : 0xffe27a);
      this.penguinLight.intensity = 3.6;
    } else if (speedBoostActive) {
      this.penguinLight.color.setHex(0xffd250);
      this.penguinLight.intensity = 3.2;
    } else if (hasShield) {
      this.penguinLight.color.setHex(0x52e5ff);
      this.penguinLight.intensity = 2.6;
    } else {
      this.penguinLight.intensity = 0;
    }

    // Sparkling 3D frost particle trail scaled by slide speed, drift angle, & aerial tricks
    const driftIntensity = Math.min(1.35, Math.abs(diff) * 1.55 * Math.min(1, speed / 110)) + (trickKind ? 0.85 : 0);
    this.frostTrail.emitSlidingTrail(
      dt,
      px,
      airHeight + slideBounce + 0.1,
      pz,
      vx * WORLD_SCALE,
      vy * WORLD_SCALE,
      Math.max(speedNorm, trickKind ? 0.95 : 0),
      driftIntensity,
      speedBoostActive || Boolean(trickKind)
    );

    // Crisp faceted ice crystal spray at high speed or sharp drifts
    this.trailCooldown -= dt;
    if ((speed > 125 || driftIntensity > 0.4 || trickKind) && this.trailCooldown <= 0) {
      this.trailCooldown = speedBoostActive || trickKind ? 0.038 : 0.072;
      const color = trickKind ? 0xffe27a : speedBoostActive ? 0xffe066 : this.frostTrail.getPrimaryColorHex();
      this.spawnBurst(px, airHeight + 0.16, pz, speed > 260 || trickKind ? 2 : 1, color, 1.55, 0.52);
    }
  }

  public spawnShockwaveRing(
    wx: number,
    wz: number,
    colorHex: number,
    maxRadius = 1.65,
    duration = 0.52
  ): void {
    if (this.shockwaves.length >= 24) return;
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(wx, 0.08, wz);
    mesh.scale.setScalar(0.25);
    this.shockwaveGroup.add(mesh);
    this.shockwaves.push({
      mesh,
      age: 0,
      maxAge: duration,
      startScale: 0.25,
      endScale: maxRadius,
    });
  }

  public spawnWorldShockwaveAtCanonical(
    cx: number,
    cy: number,
    colorHex: number,
    maxRadius = 1.65,
    duration = 0.52
  ): void {
    this.spawnShockwaveRing(cx * WORLD_SCALE, cy * WORLD_SCALE, colorHex, maxRadius, duration);
  }

  public spawnBurst(
    wx: number,
    wy: number,
    wz: number,
    count: number,
    colorHex: number,
    speed = 3.2,
    lifeSec = 0.65
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
    });
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= this.maxBurstParticles) break;
      const mesh = new THREE.Mesh(this.particleGeo, mat.clone());
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.85);
      mesh.position.set(wx + (Math.random() - 0.5) * 0.25, wy + Math.random() * 0.2, wz + (Math.random() - 0.5) * 0.25);
      const baseScale = 0.65 + Math.random() * 0.85;
      mesh.scale.setScalar(baseScale);
      this.particleGroup.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * sp,
        vy: 1.0 + Math.random() * 2.4,
        vz: Math.sin(a) * sp,
        life: lifeSec * (0.7 + Math.random() * 0.45),
        maxLife: lifeSec,
        baseScale,
      });
    }
  }

  public spawnWorldBurstAtCanonical(cx: number, cy: number, count: number, colorHex: number, speed = 3.6): void {
    this.spawnBurst(cx * WORLD_SCALE, 0.45, cy * WORLD_SCALE, count, colorHex, speed, 0.72);
  }

  public triggerShake(intensity = 0.35, duration = 0.22): void {
    if (intensity >= this.shakeIntensity || this.shakeTime <= 0.02) {
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
      this.shakeTime = Math.max(this.shakeTime, duration);
      this.shakeMaxDuration = Math.max(this.shakeTime, 0.08);
    }
  }

  public setAbyssDanger(danger01: number, edgeWorld?: { x: number; y: number } | null): void {
    const clamped = Math.max(0, Math.min(1, danger01));
    this.abyssDanger += (clamped - this.abyssDanger) * 0.28;
    if (clamped > 0.26 && edgeWorld && this.abyssSparkleCooldown <= 0) {
      this.abyssSparkleCooldown = Math.max(0.055, 0.16 - clamped * 0.1);
      const col = clamped > 0.65 ? 0xb388ff : 0x7ef4ff;
      this.spawnBurst(
        edgeWorld.x * WORLD_SCALE,
        0.18,
        edgeWorld.y * WORLD_SCALE,
        clamped > 0.65 ? 3 : 2,
        col,
        1.6 + clamped * 1.4,
        0.38
      );
    }
  }

  public setEditorMode(enabled: boolean, grid?: CustomMazeGrid): void {
    this.isEditorCamera = enabled;
    this.editorOverlayGroup.visible = enabled;
    this.editorHoverGroup.visible = enabled;
    this.penguinRoot.visible = true;
    if (enabled && grid) {
      this.rebuildEditorGridOverlay();
    } else {
      this.clearGroup(this.editorHoverGroup);
    }
  }

  private rebuildEditorGridOverlay(): void {
    this.clearGroup(this.editorOverlayGroup);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x7ae8ff,
      transparent: true,
      opacity: 0.35,
    });

    // Guide circles at editable rings
    for (const r of [...EDITOR_RING_RADII, EDITOR_OUTER_RADIUS]) {
      const rw = r * WORLD_SCALE;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rw, 0.04, Math.sin(a) * rw));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.editorOverlayGroup.add(new THREE.Line(geo, lineMat));
    }

    // 12 radial sector spokes
    const r0 = EDITOR_RING_RADII[0] * WORLD_SCALE;
    const r1 = EDITOR_OUTER_RADIUS * WORLD_SCALE;
    for (let s = 0; s < EDITOR_SECTORS; s++) {
      const a = (s * EDITOR_SECTOR_DEG * Math.PI) / 180;
      const pts = [
        new THREE.Vector3(Math.cos(a) * r0, 0.04, Math.sin(a) * r0),
        new THREE.Vector3(Math.cos(a) * r1, 0.04, Math.sin(a) * r1),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      this.editorOverlayGroup.add(new THREE.Line(geo, lineMat));
    }
  }

  public updateEditorHover(
    tool: EditorTool,
    wallTarget: EditorWallTarget | null,
    cellTarget: EditorCellTarget | null
  ): void {
    this.clearGroup(this.editorHoverGroup);
    if (!this.isEditorCamera) return;

    const hiMat = new THREE.MeshBasicMaterial({
      color:
        tool === 'hole'
          ? 0xff5a8a
          : tool === 'spike'
            ? 0xff3b5c
            : tool === 'ramp' || tool === 'speed'
              ? 0xffd24c
              : 0x5effe4,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });

    if (tool === 'wall' && wallTarget) {
      if (wallTarget.kind === 'ring') {
        const r = EDITOR_RING_RADII[wallTarget.ringIdx] * WORLD_SCALE;
        const a0 = (wallTarget.segIdx * EDITOR_SECTOR_DEG * Math.PI) / 180;
        const a1 = ((wallTarget.segIdx + 1) * EDITOR_SECTOR_DEG * Math.PI) / 180;
        const geo = new THREE.RingGeometry(r - 0.28, r + 0.28, 16, 1, a0, a1 - a0);
        geo.rotateX(Math.PI / 2);
        const mesh = new THREE.Mesh(geo, hiMat);
        mesh.position.y = 0.09;
        this.editorHoverGroup.add(mesh);
      } else {
        const bounds: [number, number][] = [
          [EDITOR_RING_RADII[0], EDITOR_RING_RADII[1]],
          [EDITOR_RING_RADII[1], EDITOR_RING_RADII[2]],
          [EDITOR_RING_RADII[2], EDITOR_OUTER_RADIUS],
        ];
        const [rIn, rOut] = bounds[wallTarget.laneIdx];
        const len = (rOut - rIn) * WORLD_SCALE;
        const midR = ((rIn + rOut) * 0.5) * WORLD_SCALE;
        const a = (wallTarget.spokeIdx * EDITOR_SECTOR_DEG * Math.PI) / 180;
        const geo = new THREE.PlaneGeometry(len, 0.5);
        geo.rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geo, hiMat);
        mesh.position.set(Math.cos(a) * midR, 0.09, Math.sin(a) * midR);
        mesh.rotation.y = -a;
        this.editorHoverGroup.add(mesh);
      }
    } else if (tool !== 'wall' && cellTarget) {
      const p = cellCenterXY(cellTarget.laneIdx, cellTarget.sectorIdx);
      const geo = new THREE.RingGeometry(0.42, 0.72, 24);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, hiMat);
      mesh.position.set(p.x * WORLD_SCALE, 0.1, p.y * WORLD_SCALE);
      this.editorHoverGroup.add(mesh);
    }
  }

  /**
   * Raycasts a screen pointer event onto the y = 0 maze plane and returns
   * canonical maze coordinates (wx, wy).
   */
  public screenToCanonical(clientX: number, clientY: number): { wx: number; wy: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.rayHit);
    if (!hit) return null;
    return {
      wx: this.rayHit.x / WORLD_SCALE,
      wy: this.rayHit.z / WORLD_SCALE,
    };
  }

  public update(
    dt: number,
    penguinWx: number,
    penguinWy: number,
    mazeAngVel: number,
    isTitle: boolean
  ): void {
    this.elapsed += dt;
    this.iceTimeUniform.value = this.elapsed;

    // 1. Animate aurora sky, aurora ocean, 3D aurora curtains, starfield, dynamic Day-Night rim lights, icebergs, crystals & layered snow
    if (this.auroraMat) {
      this.auroraMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.oceanMat) {
      this.oceanMat.uniforms.uTime.value = this.elapsed;
    }
    for (const rMat of this.auroraRibbonMats) {
      rMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.starfieldMat) {
      this.starfieldMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.blizzardCollapseActive && this.blizzardCollapseMat) {
      this.blizzardCollapseMat.uniforms.uTime.value = this.elapsed;
      const rimR = this.blizzardCollapseRadius * WORLD_SCALE;
      for (const ch of this.blizzardCollapseChunks) {
        const dropCycle = (this.elapsed * ch.speed + ch.phase) % 1;
        const jitterR = rimR + 0.12 + dropCycle * 0.55;
        ch.mesh.position.set(
          Math.cos(ch.angle) * jitterR,
          0.18 - dropCycle * dropCycle * 3.4,
          Math.sin(ch.angle) * jitterR
        );
        ch.mesh.rotation.set(dropCycle * 4.2 + ch.phase, ch.angle, dropCycle * 3.1);
        const sFade = 1 - Math.max(0, (dropCycle - 0.72) / 0.28);
        ch.mesh.scale.setScalar(Math.max(0.05, sFade));
      }
    }

    // Dynamic aurora rim lighting gently shimmering on top of the active Day-Night phase palette
    if (!this.isSnowboardMode) {
      const aPhase = Math.sin(this.elapsed * 0.45) * 0.5 + 0.5;
      const bPhase = Math.cos(this.elapsed * 0.34) * 0.5 + 0.5;
      const auroraW = this.dayNightState.auroraStrength;
      this.rimLight.color.copy(this.dayNightState.rimColor);
      if (auroraW > 0.05) {
        this.rimLight.color.offsetHSL((aPhase - 0.5) * 0.06 * auroraW, 0, 0);
      }
      this.rimLight.intensity =
        this.dayNightState.rimIntensity + Math.sin(this.elapsed * 0.9) * (0.14 * Math.max(0.3, auroraW));
      this.accentRimLight.color.copy(this.dayNightState.accentRimColor);
      if (auroraW > 0.05) {
        this.accentRimLight.color.offsetHSL((bPhase - 0.5) * 0.05 * auroraW, 0, 0);
      }
      this.accentRimLight.intensity = this.dayNightState.accentRimIntensity;
    }

    for (const b of this.icebergs) {
      b.mesh.position.y = b.baseY + Math.sin(this.elapsed * b.speed + b.phase) * 0.28;
      b.mesh.rotation.y += dt * 0.035;
      b.mesh.rotation.z = Math.sin(this.elapsed * b.speed * 0.7 + b.phase) * b.tiltAmp;
      b.mesh.rotation.x = Math.cos(this.elapsed * b.speed * 0.6 + b.phase) * b.tiltAmp;
    }

    for (const fc of this.floatingCrystals) {
      fc.orbitAngle += dt * fc.orbitSpeed;
      fc.mesh.position.x = Math.cos(fc.orbitAngle) * fc.orbitRadius;
      fc.mesh.position.z = Math.sin(fc.orbitAngle) * fc.orbitRadius;
      fc.mesh.position.y = fc.baseY + Math.sin(this.elapsed * 1.15 + fc.bobPhase) * 0.42;
      fc.mesh.rotation.y += dt * fc.spinSpeed;
      fc.mesh.rotation.z = Math.sin(this.elapsed * 0.8 + fc.bobPhase) * 0.14;
    }

    // Layered 3D snow flurries with depth parallax, wind curl & escalating Endless Blizzard storm gusts!
    const storm = this.blizzardStormIntensity;
    const stormSpeed = 1 + storm * 2.4;
    const stormWind = 1 + storm * 8.5;
    const updateSnowLayer = (
      pts: THREE.Points | null,
      fallSpeed: number,
      swirlSpeed: number,
      swirlAmp: number,
      windX: number,
      boundXZ: number,
      yMin: number,
      yMax: number
    ) => {
      if (!pts || !pts.visible) return;
      const pos = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - dt * fallSpeed * stormSpeed;
        let x = pos.getX(i) + (windX * stormWind + Math.sin(this.elapsed * swirlSpeed + i * 0.7) * swirlAmp * (1 + storm * 1.4)) * dt;
        let z = pos.getZ(i) + Math.cos(this.elapsed * swirlSpeed * 0.8 + i * 0.5) * swirlAmp * (0.55 + storm * 0.9) * dt;
        if (y < yMin) y = yMax;
        if (x > boundXZ) x = -boundXZ;
        if (x < -boundXZ) x = boundXZ;
        if (z > boundXZ) z = -boundXZ;
        if (z < -boundXZ) z = boundXZ;
        pos.setXYZ(i, x, y, z);
      }
      pos.needsUpdate = true;
    };

    updateSnowLayer(this.snowNearPoints, 2.1, 1.1, 0.72, -0.45, 17, 2, 22);
    updateSnowLayer(this.snowMidPoints, 1.45, 0.75, 0.44, -0.25, 23, -1.5, 22);
    updateSnowLayer(this.snowFarPoints, 0.85, 0.48, 0.24, -0.12, 31, -3.0, 24);

    // 2. Animate portal vortex, feathered aurora beam, orbiting crystal shards, ascending rings, motes & collectibles
    if (this.portalVortexMat) {
      this.portalVortexMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.portalBeamMat) {
      this.portalBeamMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.portalRingOuter) {
      this.portalRingOuter.rotation.z = this.elapsed * 1.1;
    }
    if (this.portalRingInner) {
      this.portalRingInner.rotation.z = -this.elapsed * 1.9;
    }
    if (this.portalCore) {
      const pulse = 0.96 + Math.sin(this.elapsed * 3.2) * 0.05;
      this.portalCore.scale.setScalar(pulse);
    }
    const pr = PORTAL_RADIUS * WORLD_SCALE;
    for (const sh of this.portalShards) {
      const a = sh.angle + this.elapsed * 0.95;
      sh.mesh.position.x = Math.cos(a) * pr * 1.06;
      sh.mesh.position.z = Math.sin(a) * pr * 1.06;
      sh.mesh.position.y = sh.baseY + Math.sin(this.elapsed * 2.8 + sh.phase) * 0.16;
      sh.mesh.rotation.y = this.elapsed * 2.2 + sh.phase;
    }
    for (const er of this.portalEnergyRings) {
      const cycle = (this.elapsed * 0.44 + er.phase) % 1;
      er.mesh.position.y = 0.16 + cycle * 4.2;
      const sc = 0.70 + cycle * 0.44;
      er.mesh.scale.setScalar(sc);
      const fade = Math.sin(cycle * Math.PI);
      (er.mesh.material as THREE.MeshBasicMaterial).opacity = fade * 0.65;
    }
    if (this.portalMotes) {
      this.portalMotes.rotation.y = this.elapsed * 1.55;
      const mPos = this.portalMotes.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < mPos.count; i++) {
        let my = mPos.getY(i) + dt * 1.48;
        if (my > 4.9) my = 0.12;
        mPos.setY(i, my);
      }
      mPos.needsUpdate = true;
    }
    this.portalLight.intensity = 6.0 + Math.sin(this.elapsed * 4.0) * 1.5;

    for (let i = 0; i < this.holeSwirls.length; i++) {
      this.holeSwirls[i].rotation.z = this.elapsed * (1.2 + (i % 3) * 0.3);
    }

    for (let i = 0; i < this.rampMeshes.length; i++) {
      const rm = this.rampMeshes[i];
      const halo = rm.getObjectByName('rampHalo');
      if (halo) {
        halo.position.y = 0.34 + Math.sin(this.elapsed * 4.2 + i * 1.1) * 0.1;
        halo.rotation.z = this.elapsed * 2.2;
      }
    }

    for (let i = 0; i < this.gemMeshes.length; i++) {
      const gm = this.gemMeshes[i];
      if (!gm.visible) continue;
      gm.rotation.y = this.elapsed * 1.8 + i * 0.7;
      gm.position.y = 0.22 + Math.sin(this.elapsed * 3.1 + i) * 0.1;
    }
    for (let i = 0; i < this.powerUpMeshes.length; i++) {
      const pm = this.powerUpMeshes[i];
      if (!pm.visible) continue;
      pm.rotation.y = this.elapsed * 2.1 + i * 1.1;
      pm.position.y = 0.24 + Math.sin(this.elapsed * 3.4 + i) * 0.12;
    }

    // 3. Update 3D particles, confetti, shockwaves, secret caves, puzzles, Frozen Canyon, Boss & sparkling frost trail
    if (this.currentCompiled) {
      this.syncSecretCaves(this.currentCompiled);
      this.syncPuzzleMechanics(this.currentCompiled);
      this.syncFrozenCanyon(this.currentCompiled);
      this.syncBossVisuals(this.currentCompiled, dt);
    }
    this.updateBurstParticles(dt, 0);
    this.updateConfettiParticles(dt);
    this.updateShockwaves(dt);
    this.frostTrail.update(dt, 0);

    // 4. Smooth responsive 3D camera framing (Photo Mode OrbitControls, Cozy Fishing, Classic Top-Down, Cinematic Follow)
    if (this.photoModeActive) {
      this.orbitControls.update();
      return;
    }

    const aspect = this.camera.aspect || 1.6;
    const baseDist = aspect < 0.85 ? 56 / Math.max(0.55, aspect) : aspect < 1.25 ? 46 : 40.5;
    let targetFov = 38;
    if (this.isFishingMode) {
      targetFov = aspect < 0.85 ? 48 : 42;
      const swayX = Math.sin(this.elapsed * 0.25) * 0.55;
      const camZ = aspect < 0.85 ? 10.2 : 8.4;
      const camY = aspect < 0.85 ? 4.6 : 3.9;
      this.cameraTargetPos.set(2.4 + swayX, camY, camZ);
      this.cameraTargetLook.set(0.0, 0.9, -0.4);
    } else if (this.isEditorCamera) {
      const edDist = baseDist * 1.12;
      this.cameraTargetPos.set(0, edDist * 0.96, edDist * 0.22);
      this.cameraTargetLook.set(0, 0, 0.3);
    } else if (isTitle) {
      const orbitA = Math.sin(this.elapsed * 0.28) * 0.22;
      this.cameraTargetPos.set(
        Math.sin(orbitA) * baseDist * 0.42,
        baseDist * 0.78,
        Math.cos(orbitA) * baseDist * 0.58
      );
      this.cameraTargetLook.set(0, -0.3, 0.2);
    } else if (this.cameraMode === 'cinematic') {
      // Dramatic low-angle 3D Cinematic Follow camera showcasing beveled ice depth, icicles & aurora portal
      targetFov = aspect < 0.85 ? 50 : 46;
      const px = penguinWx * WORLD_SCALE;
      const pz = penguinWy * WORLD_SCALE;
      const bankX = THREE.MathUtils.clamp(-mazeAngVel * 0.95, -2.0, 2.0);
      const camHeight = aspect < 0.85 ? 14.5 : aspect < 1.25 ? 12.2 : 10.6;
      const camBack = aspect < 0.85 ? 16.5 : aspect < 1.25 ? 14.2 : 12.8;
      this.cameraTargetPos.set(
        THREE.MathUtils.clamp(px * 0.82 + bankX, -11.5, 11.5),
        camHeight,
        THREE.MathUtils.clamp(pz * 0.78 + camBack, 4.5, 25.5)
      );
      this.cameraTargetLook.set(
        px * 0.72,
        0.45,
        pz * 0.72 - 1.25
      );
    } else {
      const distFromCenter = Math.hypot(penguinWx, penguinWy);
      const followLimit = distFromCenter > 275 ? 2.5 : 1.4;
      const followGain = distFromCenter > 275 ? 0.18 : 0.11;
      const followX = THREE.MathUtils.clamp(penguinWx * WORLD_SCALE * followGain, -followLimit, followLimit);
      const followZ = THREE.MathUtils.clamp(penguinWy * WORLD_SCALE * followGain, -followLimit, followLimit);
      const bankX = THREE.MathUtils.clamp(-mazeAngVel * 0.5, -1.2, 1.2);
      this.cameraTargetPos.set(followX + bankX, baseDist * 0.85, baseDist * 0.53 + followZ * 0.55);
      this.cameraTargetLook.set(followX * 0.45, -0.25, followZ * 0.45 + 0.35);
    }

    const lerpK = Math.min(1, dt * 5.5);
    this.camera.position.lerp(this.cameraTargetPos, lerpK);
    this.currentLook.lerp(this.cameraTargetLook, lerpK);

    if (Math.abs(this.camera.fov - targetFov) > 0.02) {
      this.camera.fov += (targetFov - this.camera.fov) * lerpK;
      this.camera.updateProjectionMatrix();
    }

    if (this.abyssSparkleCooldown > 0) {
      this.abyssSparkleCooldown = Math.max(0, this.abyssSparkleCooldown - dt);
    }

    let sx = 0;
    let sy = 0;
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const t = this.shakeTime / Math.max(0.08, this.shakeMaxDuration);
      const env = t * t;
      const mag = this.shakeIntensity * env;
      sx += (Math.sin(this.elapsed * 58) * 0.55 + (Math.random() - 0.5) * 0.7) * mag;
      sy += (Math.cos(this.elapsed * 49) * 0.55 + (Math.random() - 0.5) * 0.7) * mag;
      if (this.shakeTime <= 0) {
        this.shakeIntensity = 0;
      }
    }

    if (this.abyssDanger > 0.05 && !isTitle && !this.isEditorCamera && !this.isFishingMode) {
      const tremor = this.abyssDanger * this.abyssDanger * 0.14;
      sx += Math.sin(this.elapsed * 46) * tremor;
      sy += Math.cos(this.elapsed * 39) * tremor * 0.85;
    }

    this.camera.lookAt(this.currentLook.x + sx, this.currentLook.y + sy, this.currentLook.z);
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  private updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.maxAge) {
        this.shockwaveGroup.remove(sw.mesh);
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = sw.age / sw.maxAge;
      const easeOut = 1 - Math.pow(1 - t, 3);
      const scale = sw.startScale + (sw.endScale - sw.startScale) * easeOut;
      sw.mesh.scale.setScalar(scale);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (1 - t) * 0.85;
    }
  }

  private updateBurstParticles(dt: number, worldShiftZ: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particleGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 5.2 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt + worldShiftZ;
      p.mesh.rotation.x += dt * 4;
      p.mesh.rotation.y += dt * 5;
      const ratio = p.life / p.maxLife;
      p.mesh.scale.setScalar(p.baseScale * ratio);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = ratio * 0.9;
    }
  }

  private updateConfettiParticles(dt: number): void {
    const drag = Math.exp(-1.55 * dt);
    for (let i = this.confettiParticles.length - 1; i >= 0; i--) {
      const c = this.confettiParticles[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.confettiGroup.remove(c.mesh);
        (c.mesh.material as THREE.Material).dispose();
        this.confettiParticles.splice(i, 1);
        continue;
      }
      c.vx *= drag;
      c.vz *= drag;
      c.vy -= 4.2 * dt;
      // Realistic buoyant paper-confetti flutter sway
      const flutter = Math.sin(this.elapsed * 7.5 + c.swayPhase) * 0.65;
      c.mesh.position.x += (c.vx + flutter) * dt;
      c.mesh.position.y = Math.max(0.06, c.mesh.position.y + c.vy * dt);
      c.mesh.position.z += (c.vz + Math.cos(this.elapsed * 6.5 + c.swayPhase) * 0.55) * dt;
      if (c.mesh.position.y <= 0.065) {
        c.vx *= 0.7;
        c.vz *= 0.7;
        c.vy = 0;
      } else {
        c.mesh.rotation.x += c.rx * dt;
        c.mesh.rotation.y += c.ry * dt;
        c.mesh.rotation.z += c.rz * dt;
      }
      const ratio = c.life / c.maxLife;
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(0.96, ratio * 1.6);
    }
  }

  private computePixelRatio(quality: GraphicsQuality): number {
    const dpr = window.devicePixelRatio || 1;
    const coarse = isCoarsePointer();
    if (quality === 'ultra') {
      return coarse ? Math.min(Math.max(dpr, 1.5), 2.0) : Math.min(Math.max(dpr, 1.5), 2.5);
    }
    if (quality === 'high') {
      return Math.min(dpr, 2.0);
    }
    return Math.min(dpr, 1.25);
  }

  private computeShadowMapSize(quality: GraphicsQuality): number {
    const maxTex = this.renderer.capabilities.maxTextureSize || 2048;
    const coarse = isCoarsePointer();
    if (quality === 'ultra') {
      return coarse ? Math.min(2048, maxTex) : Math.min(4096, maxTex);
    }
    if (quality === 'high') {
      return Math.min(2048, maxTex);
    }
    return Math.min(1024, maxTex);
  }

  private syncBloomForQuality(): void {
    const scale =
      this.graphicsQuality === 'ultra' ? 1.18 : this.graphicsQuality === 'high' ? 1.0 : 0.78;
    this.bloomPass.strength = this.baseBloomStrength * scale;
    this.bloomPass.threshold =
      this.graphicsQuality === 'ultra' ? 0.86 : this.graphicsQuality === 'high' ? 0.89 : 0.92;
    this.bloomPass.radius =
      this.graphicsQuality === 'ultra' ? 0.46 : this.graphicsQuality === 'high' ? 0.44 : 0.42;
  }

  public getGraphicsQuality(): GraphicsQuality {
    return this.graphicsQuality;
  }

  public applyGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;

    // 1. Pixel ratio (supersampled on Ultra, balanced on Balanced)
    const pr = this.computePixelRatio(quality);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);

    // 2. Multisampling (MSAA) on EffectComposer HDR targets
    const maxSamples = Math.min(4, this.renderer.capabilities.maxSamples || 0);
    const targetSamples = quality === 'balanced' ? Math.min(2, maxSamples) : maxSamples;
    this.composerTarget.samples = targetSamples;
    if (this.composer.renderTarget1) this.composer.renderTarget1.samples = targetSamples;
    if (this.composer.renderTarget2) this.composer.renderTarget2.samples = targetSamples;

    // 3. Dynamic shadow map resolution (4096 Ultra / 2048 High / 1024 Balanced)
    const shadowSize = this.computeShadowMapSize(quality);
    if (
      this.keyLight.shadow.mapSize.x !== shadowSize ||
      this.keyLight.shadow.mapSize.y !== shadowSize
    ) {
      this.keyLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.keyLight.shadow.map) {
        this.keyLight.shadow.map.dispose();
        this.keyLight.shadow.map = null;
      }
      this.keyLight.shadow.needsUpdate = true;
    }
    this.keyLight.shadow.radius = quality === 'ultra' ? 1.6 : quality === 'high' ? 2.0 : 2.5;

    // 4. Anisotropic texture filtering across all PBR maps
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const aniso =
      quality === 'ultra'
        ? Math.min(16, maxAniso)
        : quality === 'high'
          ? Math.min(8, maxAniso)
          : Math.min(4, maxAniso);
    for (const tex of this.managedTextures) {
      if (tex.anisotropy !== aniso) {
        tex.anisotropy = aniso;
        tex.needsUpdate = true;
      }
    }

    // 5. Environment reflections, selective bloom & 3-layer snow density
    if (!this.isSnowboardMode) {
      this.scene.environmentIntensity =
        quality === 'ultra' ? 0.92 : quality === 'high' ? 0.78 : 0.65;
    }
    this.syncBloomForQuality();

    const frac = quality === 'ultra' ? 1.0 : quality === 'high' ? 0.72 : 0.45;
    this.frostTrail.setQualityMultiplier(frac);
    this.maxBurstParticles = quality === 'ultra' ? 220 : quality === 'high' ? 140 : 80;
    const snowFrac = quality === 'ultra' ? 1.0 : quality === 'high' ? 0.78 : 0.52;
    for (const pts of [this.snowNearPoints, this.snowMidPoints, this.snowFarPoints]) {
      if (!pts) continue;
      const total = pts.geometry.getAttribute('position').count;
      pts.geometry.setDrawRange(0, Math.floor(total * snowFrac));
    }

    this.resize();
  }

  /**
   * Pre-compiles shaders for pooled/initially-hidden VFX meshes (shield aura, speed aura,
   * burst particles, shockwave ring) so gameplay starts without mid-frame shader hitches.
   */
  public warmupShaders(): void {
    const prevShield = this.shieldAura.visible;
    const prevSpeed = this.speedAura.visible;
    const prevCollapse = this.blizzardCollapseGroup.visible;
    const prevHusky = this.huskyMountRig.visible;
    const prevFishing = this.fishingGroup.visible;
    this.shieldAura.visible = true;
    this.speedAura.visible = true;
    this.blizzardCollapseGroup.visible = true;
    this.huskyMountRig.visible = true;
    this.fishingGroup.visible = true;
    const prevTarget = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(this.composer.readBuffer);
      this.renderer.compile(this.scene, this.camera);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      this.shieldAura.visible = prevShield;
      this.speedAura.visible = prevSpeed;
      this.blizzardCollapseGroup.visible = prevCollapse;
      this.huskyMountRig.visible = prevHusky;
      this.fishingGroup.visible = prevFishing;
    }
  }

  public render(): void {
    if (this.contextLost) return;
    this.composer.render();
  }

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    const bloomScale =
      this.graphicsQuality === 'ultra' ? 1.0 : this.graphicsQuality === 'high' ? 0.75 : 0.5;
    this.bloomPass.setSize(
      Math.max(1, Math.floor(w * bloomScale)),
      Math.max(1, Math.floor(h * bloomScale))
    );
  }

  // =========================================================================
  // COZY 3D ICE FISHING HUB
  // =========================================================================

  private buildFishingHubEnvironment(): void {
    // 1. Snow-dusted circular glacier floe island with an outer crystalline rim
    const floeGeo = new THREE.CylinderGeometry(8.6, 9.6, 1.35, 36);
    const floeMesh = new THREE.Mesh(floeGeo, this.iceFloorMat);
    floeMesh.position.y = -0.68;
    floeMesh.receiveShadow = true;
    this.fishingGroup.add(floeMesh);

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xeaf8ff,
      map: this.hdTextures.snowAlbedo,
      normalMap: this.hdTextures.snowNormal,
      roughnessMap: this.hdTextures.snowRoughness,
      roughness: 0.72,
      metalness: 0.02,
    });

    // Soft snow banks around the perimeter of the floe
    const bankConfigs = [
      { x: -5.4, z: -4.2, sx: 2.6, sy: 0.85, sz: 2.1 },
      { x: 5.1, z: -4.6, sx: 2.9, sy: 0.95, sz: 2.3 },
      { x: -6.2, z: 1.8, sx: 2.1, sy: 0.65, sz: 2.4 },
      { x: 5.8, z: 2.2, sx: 2.2, sy: 0.72, sz: 2.0 },
      { x: 0.4, z: -6.1, sx: 3.6, sy: 1.1, sz: 2.0 },
    ];
    for (const b of bankConfigs) {
      const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), snowMat);
      mound.scale.set(b.sx, b.sy, b.sz);
      mound.position.set(b.x, 0.0, b.z);
      mound.receiveShadow = true;
      mound.castShadow = true;
      this.fishingGroup.add(mound);
    }

    // 2. Glowing circular Ice Fishing Hole in the center
    const holeRadius = 1.68;
    const rimMat = new THREE.MeshPhysicalMaterial({
      color: 0x8ef4ff,
      emissive: 0x1688b8,
      emissiveIntensity: 0.55,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 1.0,
    });
    const holeRim = new THREE.Mesh(new THREE.TorusGeometry(holeRadius + 0.14, 0.22, 14, 36), rimMat);
    holeRim.rotation.x = Math.PI / 2;
    holeRim.position.set(0, 0.06, -0.35);
    holeRim.receiveShadow = true;
    this.fishingGroup.add(holeRim);

    const waterMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uRippleAmp: { value: 0.35 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uRippleAmp;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float wave = sin(r * 16.0 - uTime * 3.8) * 0.5 + 0.5;
          float wave2 = cos(p.x * 8.0 + p.y * 6.0 + uTime * 2.2) * 0.5 + 0.5;
          vec3 deepCol = vec3(0.02, 0.22, 0.42);
          vec3 glowCol = vec3(0.14, 0.92, 0.96);
          vec3 auroraTint = vec3(0.22, 1.0, 0.78);
          float centerGlow = exp(-r * r * 2.4);
          vec3 col = mix(deepCol, glowCol, centerGlow * 0.65 + wave * 0.25 * uRippleAmp);
          col += auroraTint * wave2 * 0.18 * (1.0 - r * 0.5);
          float rimFoam = smoothstep(0.76, 0.98, r);
          col = mix(col, vec3(0.75, 0.98, 1.0), rimFoam * 0.55);
          gl_FragColor = vec4(col, 0.96);
        }
      `,
    });
    this.fishingWaterMat = waterMat;

    const waterDisc = new THREE.Mesh(new THREE.CircleGeometry(holeRadius, 36), waterMat);
    waterDisc.rotation.x = -Math.PI / 2;
    waterDisc.position.set(0, 0.04, -0.35);
    this.fishingGroup.add(waterDisc);

    // 3. Cozy Wooden Stool, Tackle Crate, Bucket & Warm Glowing Arctic Lantern
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c4f2b, roughness: 0.78, metalness: 0.05 });
    const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x4f3018, roughness: 0.82 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a3644, roughness: 0.4, metalness: 0.75 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd268 });

    // Wooden tackle crate beside the penguin
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.72, 0.82), woodMat);
    crate.position.set(-3.1, 0.36, 0.95);
    crate.rotation.y = 0.32;
    crate.castShadow = true;
    crate.receiveShadow = true;
    this.fishingGroup.add(crate);

    // Warm Arctic Lantern sitting on top of the crate
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(-3.05, 0.72, 0.95);
    const lBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 12), ironMat);
    lBase.position.y = 0.06;
    lanternGroup.add(lBase);
    const lGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.19, 0.42, 12),
      new THREE.MeshPhysicalMaterial({
        color: 0xffe49e,
        emissive: 0xffa832,
        emissiveIntensity: 1.55,
        roughness: 0.12,
        transparent: true,
        opacity: 0.88,
      })
    );
    lGlass.position.y = 0.32;
    lanternGroup.add(lGlass);
    const lCap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 12), ironMat);
    lCap.position.y = 0.62;
    lanternGroup.add(lCap);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), flameMat);
    flame.position.y = 0.32;
    lanternGroup.add(flame);
    this.fishingLanternFlame = flame;
    this.fishingGroup.add(lanternGroup);

    // Wooden fish bucket on the right side
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.36, 0.68, 16), darkWoodMat);
    bucket.position.set(2.55, 0.34, 0.85);
    bucket.castShadow = true;
    bucket.receiveShadow = true;
    this.fishingGroup.add(bucket);
    const bucketHoop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 8, 20), ironMat);
    bucketHoop.rotation.x = Math.PI / 2;
    bucketHoop.position.set(2.55, 0.48, 0.85);
    this.fishingGroup.add(bucketHoop);

    // Decorative glowing crystal spires framing the background aurora horizon
    const spireMat = new THREE.MeshPhysicalMaterial({
      color: 0x56dcff,
      emissive: 0x1680b8,
      emissiveIntensity: 0.42,
      roughness: 0.12,
      metalness: 0.1,
      clearcoat: 1.0,
      flatShading: true,
    });
    const spireSpots = [
      { x: -5.2, z: -4.4, h: 3.1, r: 0.65, tilt: 0.18 },
      { x: -4.1, z: -5.4, h: 2.1, r: 0.48, tilt: -0.14 },
      { x: 4.8, z: -4.8, h: 3.4, r: 0.72, tilt: -0.16 },
      { x: 6.0, z: -3.5, h: 2.2, r: 0.52, tilt: 0.2 },
    ];
    for (const sp of spireSpots) {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(sp.r, sp.h, 6), spireMat);
      spire.position.set(sp.x, sp.h * 0.45, sp.z);
      spire.rotation.z = sp.tilt;
      spire.castShadow = true;
      this.fishingGroup.add(spire);
    }

    // 4. Articulated 3D Fishing Rod & Tip (pivoted beside the penguin)
    const rodPivot = new THREE.Group();
    rodPivot.position.set(-1.35, 0.92, 1.35);
    const rodWoodMat = new THREE.MeshStandardMaterial({ color: 0xb87a3d, roughness: 0.48, metalness: 0.08 });
    const rodShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.052, 3.3, 10), rodWoodMat);
    rodShaft.position.set(0, 1.55, 0);
    rodShaft.castShadow = true;
    rodPivot.add(rodShaft);

    const reelMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 12), ironMat);
    reelMesh.rotation.z = Math.PI / 2;
    reelMesh.position.set(0.08, 0.48, 0.06);
    rodPivot.add(reelMesh);

    const rodTip = new THREE.Object3D();
    rodTip.position.set(0, 3.2, 0);
    rodPivot.add(rodTip);
    rodPivot.rotation.set(-0.78, 0.42, -0.18);
    this.fishingGroup.add(rodPivot);
    this.fishingRodPivot = rodPivot;
    this.fishingRodTip = rodTip;

    // 5. Floating Red & White Glowing Bobber
    const bobber = new THREE.Group();
    const bobTop = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0xff3b4e, emissive: 0xb81224, emissiveIntensity: 0.55, roughness: 0.2 })
    );
    const bobBot = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, Math.PI * 0.48, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x8ef4ff, emissiveIntensity: 0.35, roughness: 0.2 })
    );
    bobber.add(bobTop, bobBot);
    bobber.position.set(0, 0.08, -0.35);
    this.fishingGroup.add(bobber);
    this.fishingBobber = bobber;

    // 6. Dynamic Fishing Line connecting rod tip to bobber
    const linePositions = new Float32Array(6);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({ color: 0xdcf8ff, transparent: true, opacity: 0.82 });
    const line = new THREE.Line(lineGeo, lineMat);
    line.frustumCulled = false;
    this.fishingGroup.add(line);
    this.fishingLine = line;
    this.fishingLinePositions = linePositions;

    // 7. Celebratory 3D Leaping Fish model (tinted dynamically per caught species!)
    const fishGroup = new THREE.Group();
    const fishBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x26ffb8,
      emissive: 0x16a888,
      emissiveIntensity: 0.72,
      roughness: 0.14,
      metalness: 0.22,
      clearcoat: 1.0,
      iridescence: 0.85,
    });
    const fishAccentMat = new THREE.MeshStandardMaterial({
      color: 0xa86bff,
      emissive: 0x7240e8,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });
    const fBody = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), fishBodyMat);
    fBody.scale.set(1.55, 0.78, 0.56);
    fishGroup.add(fBody);
    const fTail = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.46, 4), fishAccentMat);
    fTail.rotation.z = Math.PI / 2;
    fTail.position.set(-0.62, 0, 0);
    fishGroup.add(fTail);
    const fDorsal = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.34, 4), fishAccentMat);
    fDorsal.position.set(0.0, 0.34, 0);
    fDorsal.rotation.z = 0.25;
    fishGroup.add(fDorsal);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0x06101c })
      );
      eye.position.set(0.36, 0.08, side * 0.15);
      fishGroup.add(eye);
    }
    fishGroup.visible = false;
    this.fishingGroup.add(fishGroup);
    this.fishingFishGroup = fishGroup;
    this.fishingFishBodyMat = fishBodyMat;
    this.fishingFishAccentMat = fishAccentMat;
  }

  public setFishingMode(enabled: boolean): void {
    this.isFishingMode = enabled;
    this.fishingGroup.visible = enabled;
    if (enabled) {
      this.isSnowboardMode = false;
      this.snowboardGroup.visible = false;
      this.mazeGroup.visible = false;
      this.mazeEnvExtras.visible = false;
      this.blizzardCollapseGroup.visible = false;
      this.shieldAura.visible = false;
      this.speedAura.visible = false;
      if (this.snowboardDeck) this.snowboardDeck.visible = false;
      this.frostTrail.clear();
      this.penguinRoot.visible = true;
      this.penguinRoot.position.set(-1.65, 0.05, 1.55);
      this.penguinRoot.scale.setScalar(1.12);
      this.penguinTilt.rotation.set(0, 0.68, 0);
      this.penguinShadow.visible = true;
      this.penguinShadow.position.set(-1.65, 0.03, 1.55);
      this.penguinLight.color.setHex(0xffc978);
      this.penguinLight.intensity = 1.65;
    } else {
      this.mazeGroup.visible = true;
      this.mazeEnvExtras.visible = true;
      this.penguinRoot.scale.setScalar(1.0);
      this.penguinLight.color.setHex(0x66e8ff);
      this.penguinLight.intensity = 0;
      if (this.fishingFishGroup) this.fishingFishGroup.visible = false;
    }
  }

  public updateFishingScene(dt: number, session: IceFishingSession): void {
    if (!this.isFishingMode) return;
    if (this.fishingWaterMat) {
      this.fishingWaterMat.uniforms.uTime.value = this.elapsed;
      const targetRipple = session.phase === 'reeling' ? 1.0 : session.phase === 'waiting' ? 0.55 : 0.3;
      this.fishingWaterMat.uniforms.uRippleAmp.value = targetRipple;
    }

    // Warm lantern flicker
    if (this.fishingLanternFlame) {
      const flick = 0.92 + Math.sin(this.elapsed * 9.5) * 0.08 + Math.cos(this.elapsed * 15) * 0.05;
      this.fishingLanternFlame.scale.setScalar(flick);
    }

    // Gentle penguin cozy idle sway / excited bounce when reeling or caught
    const isExcited = session.phase === 'reeling' || session.phase === 'caught';
    const bobY = isExcited
      ? Math.abs(Math.sin(this.elapsed * 8.5)) * 0.16
      : Math.sin(this.elapsed * 2.2) * 0.03;
    this.penguinRoot.position.set(-1.65, 0.05 + bobY, 1.55);
    this.penguinTilt.rotation.set(
      isExcited ? -0.12 : 0.04,
      0.68 + Math.sin(this.elapsed * 1.4) * 0.06,
      Math.sin(this.elapsed * (isExcited ? 8 : 1.8)) * (isExcited ? 0.1 : 0.03)
    );

    // Fishing rod animation
    if (this.fishingRodPivot) {
      let pitch = -0.78;
      if (session.phase === 'casting') {
        const t = session.castProgress;
        pitch = -0.35 - Math.sin(t * Math.PI) * 0.85;
      } else if (session.phase === 'reeling') {
        pitch = -0.58 + Math.sin(this.elapsed * 20) * 0.12;
      } else if (session.phase === 'caught') {
        pitch = -0.32;
      } else {
        pitch = -0.78 + Math.sin(this.elapsed * 1.6) * 0.03;
      }
      this.fishingRodPivot.rotation.set(pitch, 0.42, -0.18);
    }

    // Bobber position
    const holeX = 0.0;
    const holeZ = -0.35;
    if (this.fishingBobber && this.fishingRodTip) {
      this.fishingRodPivot?.updateMatrixWorld(true);
      this.fishingRodTip.getWorldPosition(this.fishingTipWorld);

      if (session.phase === 'ready') {
        this.fishingBobber.position.set(
          this.fishingTipWorld.x,
          Math.max(0.35, this.fishingTipWorld.y - 0.85),
          this.fishingTipWorld.z
        );
      } else if (session.phase === 'casting') {
        const t = session.castProgress;
        const x = THREE.MathUtils.lerp(this.fishingTipWorld.x, holeX, t);
        const z = THREE.MathUtils.lerp(this.fishingTipWorld.z, holeZ, t);
        const y = THREE.MathUtils.lerp(this.fishingTipWorld.y - 0.5, 0.08, t) + Math.sin(t * Math.PI) * 1.45;
        this.fishingBobber.position.set(x, y, z);
      } else if (session.phase === 'waiting' || session.phase === 'reeling') {
        const jitterX = session.phase === 'reeling' ? Math.sin(this.elapsed * 26) * 0.16 : Math.sin(this.elapsed * 2.1) * 0.04;
        const jitterZ = session.phase === 'reeling' ? Math.cos(this.elapsed * 22) * 0.14 : Math.cos(this.elapsed * 1.7) * 0.04;
        const y = 0.09 - session.bobberDepth * 0.28 + Math.sin(this.elapsed * 3.8) * 0.025;
        this.fishingBobber.position.set(holeX + jitterX, y, holeZ + jitterZ);
      } else if (session.phase === 'caught') {
        this.fishingBobber.position.set(holeX, 0.12, holeZ);
      }

      if (this.fishingLine && this.fishingLinePositions) {
        this.fishingLinePositions[0] = this.fishingTipWorld.x;
        this.fishingLinePositions[1] = this.fishingTipWorld.y;
        this.fishingLinePositions[2] = this.fishingTipWorld.z;
        this.fishingLinePositions[3] = this.fishingBobber.position.x;
        this.fishingLinePositions[4] = this.fishingBobber.position.y + 0.1;
        this.fishingLinePositions[5] = this.fishingBobber.position.z;
        (this.fishingLine.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      }
    }

    // Celebratory leaping 3D fish on catch
    if (this.fishingFishGroup && this.fishingFishBodyMat && this.fishingFishAccentMat) {
      if (session.phase === 'caught' && session.lastCatch) {
        const f = session.lastCatch.fish;
        this.fishingFishBodyMat.color.setHex(f.colorHex);
        this.fishingFishBodyMat.emissive.setHex(f.colorHex);
        this.fishingFishAccentMat.color.setHex(f.accentHex);
        this.fishingFishAccentMat.emissive.setHex(f.accentHex);
        this.fishingFishGroup.visible = true;
        const t = session.catchAnim;
        const arcY = 0.25 + Math.sin(Math.min(1, t * 1.2) * Math.PI * 0.65) * 2.1 + Math.sin(this.elapsed * 4.5) * 0.14;
        this.fishingFishGroup.position.set(holeX, arcY, holeZ);
        this.fishingFishGroup.rotation.y = this.elapsed * 2.4;
        this.fishingFishGroup.rotation.z = Math.sin(this.elapsed * 7.0) * 0.22;
      } else {
        this.fishingFishGroup.visible = false;
      }
    }

    // Advance background aurora, stars, snow & particles
    this.update(dt, 0, 0, 0, false);
  }

  public spawnFishingSplash(colorHex = 0x7ef8ff, count = 22): void {
    this.spawnBurst(0, 0.18, -0.35, count, colorHex);
    this.spawnShockwaveRing(0, -0.35, colorHex, 1.9, 0.45);
  }

  // =========================================================================
  // DEDICATED PHOTO MODE (FREE-ROAMING ORBIT CAMERA + FILTERS + PNG CAPTURE)
  // =========================================================================

  public enterPhotoMode(): void {
    if (this.photoModeActive) return;
    this.photoModeActive = true;
    this.savedCameraPos.copy(this.camera.position);
    this.savedCameraLook.copy(this.currentLook);
    this.savedCameraFov = this.camera.fov;

    // Frame the penguin & sky nicely as the starting Photo Mode angle
    const focus = this.penguinRoot.position.clone();
    focus.y += 0.9;
    this.orbitControls.target.copy(focus);
    if (!this.isFishingMode) {
      this.camera.position.set(focus.x + 5.8, Math.max(2.6, focus.y + 3.2), focus.z + 7.2);
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    }
    this.orbitControls.enabled = true;
    this.orbitControls.update();
    this.applyPhotoFilterVisuals();
  }

  public exitPhotoMode(): void {
    if (!this.photoModeActive) return;
    this.photoModeActive = false;
    this.orbitControls.enabled = false;
    this.camera.position.copy(this.savedCameraPos);
    this.currentLook.copy(this.savedCameraLook);
    this.camera.fov = this.savedCameraFov;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this.currentLook);
    this.canvas.style.filter = '';
    this.syncBloomForQuality();
  }

  public isPhotoMode(): boolean {
    return this.photoModeActive;
  }

  public resetPhotoCamera(): void {
    if (!this.photoModeActive) return;
    const focus = this.penguinRoot.position.clone();
    focus.y += 0.9;
    this.orbitControls.target.copy(focus);
    this.camera.position.set(focus.x + 5.4, Math.max(2.4, focus.y + 2.8), focus.z + 6.8);
    this.camera.fov = 44;
    this.camera.updateProjectionMatrix();
    this.orbitControls.update();
  }

  public zoomPhotoCamera(delta: number): void {
    if (!this.photoModeActive) return;
    const dir = new THREE.Vector3().subVectors(this.camera.position, this.orbitControls.target);
    const len = dir.length();
    const nextLen = THREE.MathUtils.clamp(len + delta, this.orbitControls.minDistance, this.orbitControls.maxDistance);
    dir.normalize().multiplyScalar(nextLen);
    this.camera.position.copy(this.orbitControls.target).add(dir);
    this.orbitControls.update();
  }

  public setPhotoFilter(filter: PhotoFilterId): void {
    this.photoFilter = filter;
    if (this.photoModeActive) {
      this.applyPhotoFilterVisuals();
    }
  }

  public getPhotoFilter(): PhotoFilterId {
    return this.photoFilter;
  }

  private getCssFilterString(filter: PhotoFilterId): string {
    switch (filter) {
      case 'aurora_glow':
        return 'saturate(1.48) contrast(1.08) brightness(1.08) hue-rotate(-6deg)';
      case 'crisp_frost':
        return 'contrast(1.18) saturate(1.15) brightness(1.06) hue-rotate(6deg)';
      case 'vintage_polaroid':
        return 'sepia(0.38) contrast(1.06) saturate(1.12) brightness(1.04)';
      case 'twilight_noir':
        return 'grayscale(0.82) contrast(1.32) brightness(0.96) hue-rotate(195deg)';
      default:
        return 'none';
    }
  }

  private applyPhotoFilterVisuals(): void {
    const css = this.getCssFilterString(this.photoFilter);
    this.canvas.style.filter = css === 'none' ? '' : css;
    if (this.photoFilter === 'aurora_glow') {
      this.bloomPass.strength = Math.min(0.75, this.baseBloomStrength * 1.48);
    } else {
      this.syncBloomForQuality();
    }
  }

  public updatePhotoMode(dt: number): void {
    if (!this.photoModeActive) return;
    // Keep gentle aurora curtains & stars shimmering while gameplay stays frozen
    this.elapsed += dt * 0.45;
    if (this.auroraMat) this.auroraMat.uniforms.uTime.value = this.elapsed;
    if (this.oceanMat) this.oceanMat.uniforms.uTime.value = this.elapsed;
    for (const rMat of this.auroraRibbonMats) {
      rMat.uniforms.uTime.value = this.elapsed;
    }
    if (this.starfieldMat) this.starfieldMat.uniforms.uTime.value = this.elapsed;
    if (this.fishingWaterMat && this.isFishingMode) {
      this.fishingWaterMat.uniforms.uTime.value = this.elapsed;
    }
    this.orbitControls.update();
  }

  /**
   * Renders a fresh clean frame and composites the active Photo Mode filter
   * onto a 2D offscreen canvas so the downloaded PNG matches the player's view.
   */
  public capturePhotoDataUrl(): string | null {
    if (this.contextLost) return null;
    this.render();
    try {
      const src = this.canvas;
      const w = src.width || 1280;
      const h = src.height || 720;
      const out = document.createElement('canvas');
      const isPolaroid = this.photoFilter === 'vintage_polaroid';
      const pad = isPolaroid ? Math.round(Math.min(w, h) * 0.045) : 0;
      const bottomPad = isPolaroid ? Math.round(Math.min(w, h) * 0.12) : 0;
      out.width = w + pad * 2;
      out.height = h + pad + bottomPad;
      const ctx = out.getContext('2d');
      if (!ctx) return src.toDataURL('image/png');

      if (isPolaroid) {
        ctx.fillStyle = '#f6f2e8';
        ctx.fillRect(0, 0, out.width, out.height);
      }
      ctx.save();
      const cssFilter = this.getCssFilterString(this.photoFilter);
      if (cssFilter !== 'none') {
        ctx.filter = cssFilter;
      }
      ctx.drawImage(src, pad, pad, w, h);
      ctx.restore();

      if (isPolaroid) {
        ctx.fillStyle = '#3b352d';
        ctx.font = `700 ${Math.max(18, Math.round(bottomPad * 0.36))}px VarelaRound, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('Frosty Labyrinth Slide • Aurora Skies', out.width / 2, h + pad + bottomPad * 0.62);
      }
      return out.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  public destroy(): void {
    window.removeEventListener('resize', this.onResizeBound);
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.orbitControls.dispose();
    this.frostTrail.dispose();
    this.shockwaveGeo.dispose();
    this.hdTextures.dispose();
    this.composerTarget.dispose();
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.renderer.dispose();
  }
}

export { PENGUIN_RADIUS };
