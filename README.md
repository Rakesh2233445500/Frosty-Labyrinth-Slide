<div align="center">

<img src="assets/readme-banner.svg" alt="Frosty Labyrinth Slide — 3D Arctic Labyrinth" width="100%" />

<br />
<br />

<a href="https://rakesh2233445500.github.io/Frosty-Labyrinth-Slide/">
  <img src="https://img.shields.io/badge/▶_PLAY_LIVE-GitHub_Pages-5CE8FF?style=for-the-badge&labelColor=061a36" alt="Play Live on GitHub Pages" />
</a>
<img src="https://img.shields.io/badge/YouTube_Playables-SDK_v1_Ready-FF0000?style=for-the-badge&logo=youtube&logoColor=white&labelColor=0a2342" alt="YouTube Playables SDK v1 Ready" />
<img src="https://img.shields.io/badge/Three.js-0.186.1-82fbff?style=for-the-badge&logo=threedotjs&logoColor=82fbff&labelColor=061a36" alt="Three.js 0.186.1" />
<img src="https://img.shields.io/badge/TypeScript-Self_Hosted_ESM-48ffd8?style=for-the-badge&logo=typescript&logoColor=48ffd8&labelColor=061a36" alt="TypeScript Self-Hosted ESM" />

<br />

*Rotate crystalline glacial mazes, guide your penguin to the aurora portal, pull off aerial ice-ramp tricks, ride a husky companion, and race the avalanche across handcrafted and procedural arctic worlds.*

</div>

---

## Live Demo

- **Play in Browser (GitHub Pages):** [https://rakesh2233445500.github.io/Frosty-Labyrinth-Slide/](https://rakesh2233445500.github.io/Frosty-Labyrinth-Slide/)
- **YouTube Playables Ready:** Root `index.html` with `https://www.youtube.com/game_api/v1` loaded first and self-hosted `dist/bundle.js` (Three.js + post-processing bundled locally, zero external CDN dependencies).

---

## Highlights & Game Modes

| Mode | Description |
| :--- | :--- |
| **55-Level Campaign** | Progress through 55 rotating glacial labyrinths featuring moving crystal spikes, abyss holes, ice launch ramps, power-ups, and hidden secret caves. |
| **Frozen Canyon Chapter** | Master deep chasms, rotating & oscillating narrow ice bridges, pushable glacial barriers, wind gust zones, and the **Frost Elemental Boss** encounter. |
| **Aurora Prism Cavern** | Dedicated secret bonus ice cave level featuring crystal switch gates, rhythmic timed barriers, rare gems, and the unlockable *Aurora Prism Crown*. |
| **Time Trial** | Race all 55 levels against the clock to earn Gold, Silver, and Bronze medals with personal-best split comparisons. |
| **Ice Slide Time Attack** | Fast-paced multi-stage survival gauntlet where the fading crystal timer extends as you shatter time checkpoints and clear stages. |
| **Endless Blizzard** | Outrun collapsing arctic rings in an infinite procedural survival run — press `H` to mount your **Husky Companion** and smash breakable ice blocks! |
| **Daily Puzzle** | Fresh deterministic labyrinth generated from today's date with streak tracking and daily best-time records. |
| **Snowboard Descent Bonus** | High-speed avalanche-chase bonus stage (triggered every 5 campaign levels or anytime from the menu) with dynamic weather (*Clear Alpine*, *Twilight Sunset*, *Blinding Blizzard*), carving, jumps, and combo tricks. |
| **Cozy Ice Fishing Hub** | Relaxing casting & reeling minigame that awards gems and unlocks exclusive cosmetic relics for the Wardrobe. |
| **3D Custom Level Editor** | Paint walls, abyss holes, ramps, traps, and gems right in 3D, test immediately, and share/import custom maze codes. |
| **Penguin Wardrobe & Photo Mode** | Equip unlockable hats, animated scarves, and sparkle trails — then freeze the action in Photo Mode with free-roam orbit camera, sky/day-night switching, filters, and PNG capture. |

---

## Visual Showcase

<div align="center">
  <table>
    <tr>
      <td align="center" width="16.6%"><img src="assets/sprites/penguin.png" alt="Penguin" width="84" /><br /><sub><b>Penguin Hero</b></sub></td>
      <td align="center" width="16.6%"><img src="assets/sprites/crystal_gem.png" alt="Crystal Gem" width="84" /><br /><sub><b>Crystal Gems</b></sub></td>
      <td align="center" width="16.6%"><img src="assets/sprites/portal.png" alt="Portal" width="84" /><br /><sub><b>Exit Portal</b></sub></td>
      <td align="center" width="16.6%"><img src="assets/sprites/powerup_shield.png" alt="Shield Powerup" width="84" /><br /><sub><b>Ice Shield</b></sub></td>
      <td align="center" width="16.6%"><img src="assets/sprites/powerup_speed.png" alt="Speed Powerup" width="84" /><br /><sub><b>Speed Boost</b></sub></td>
      <td align="center" width="16.6%"><img src="assets/sprites/ice_crystal_decor.png" alt="Ice Crystal" width="84" /><br /><sub><b>Glacial Decor</b></sub></td>
    </tr>
  </table>
</div>

---

## Controls

| Action | Desktop | Touch / Mobile |
| :--- | :--- | :--- |
| **Rotate Maze / Steer** | `A` / `D` or `←` / `→` or mouse drag | On-screen hold buttons or touch drag |
| **Jump / Aerial Trick** | `Space` / `W` / `↑` | On-screen Jump button |
| **Mount / Dismount Husky** | `H` | HUD Husky toggle button |
| **Victory Emotes** | `1` Slide · `2` Flip · `3` Squawk | Emote bar buttons |
| **Restart Run** | `R` | HUD Restart button |
| **Gamepad Support** | Left stick / D-pad & `A` button | — |

---

## YouTube Playables SDK v1 Integration

Full integration lives in [`src/ytPlayables.ts`](src/ytPlayables.ts) with official type definitions in [`src/ytgame.d.ts`](src/ytgame.d.ts):

- **Boot & Lifecycle:** `ytgame.game.firstFrameReady()` fires immediately after the initial 3D frame renders; `ytgame.game.gameReady()` fires once save hydration completes (never while loading).
- **Audio & Pause/Resume:** Initializes from `ytgame.system.isAudioEnabled()`, obeys `onAudioEnabledChange()`, and suspends/resumes both Web Audio (`AudioContext` + adaptive soundtrack) and BGM `<audio>` elements on `onPause()` / `onResume()`. `visibilitychange` respects active system/ad pause state.
- **Cloud Save:** Forks on `ytgame.IN_PLAYABLES_ENV` — uses debounced `ytgame.game.saveData()` with UTF-16 well-formedness validation, a 3 MiB safety check, and immediate flushing on `onPause` / run completion. Falls back seamlessly to `localStorage` outside Playables.
- **Locale & Health:** Fetches `ytgame.system.getLanguage()` in memory only (never saved to cloud save, never calls `navigator.language`). Rate-limited `ytgame.health.logError()` / `logWarning()` wired to global `error` and `unhandledrejection` handlers.
- **High Scores:** Centralized `updateBestScore()` submits integer high scores via `ytgame.engagement.sendScore()` aligned with the in-game best-score display.
- **Ads (Playables Environment):**
  - Interstitial ads via `ytgame.ads.requestInterstitialAd()` at natural end-screen transitions (cooldown-limited with audio/simulation pause hooks and graceful fallbacks).
  - Optional rewarded ads via `ytgame.ads.requestRewardedAd()` with static, user-data-free reward IDs:
    - `frosty-wardrobe-50-gems` — `+50` Gems in the Penguin Wardrobe
    - `frosty-level-bonus-30-gems` — `+30` Bonus Gems on run/level completion

---

## Project Architecture

```text
Frosty-Labyrinth-Slide/
├── index.html                  # Root entry; loads YouTube Playables SDK before dist/bundle.js
├── .nojekyll                   # Clean static hosting on GitHub Pages
├── dist/
│   └── bundle.js               # Self-hosted minified ESM bundle (Three.js 0.186.1 inlined)
├── assets/
│   ├── audio/                  # Arctic & snowboard BGM + WAV SFX
│   ├── backgrounds/            # Ice cavern backdrop
│   ├── fonts/                  # Local LilitaOne & VarelaRound fonts (OFL)
│   ├── models/                 # GLB 3D models (penguin, husky, frost elemental, gems, power-ups)
│   ├── sprites/                # Crisp UI & gallery sprites
│   ├── textures/               # PBR ice wall & floor diffuse/normal/roughness maps
│   └── readme-banner.svg       # Custom aurora banner for this README
├── src/
│   ├── main.ts                 # Game loop, modes, SDK lifecycle, ads & score wiring
│   ├── scene3d.ts              # Three.js renderer, post-processing, lighting & 3D worlds
│   ├── audio.ts                # Web Audio wind/echo synth, aurora chimes & BGM engine
│   ├── adaptiveMusic.ts        # Dynamic procedural D-Dorian adaptive soundtrack
│   ├── physics.ts              # Sliding maze physics, ramps, gates & collisions
│   ├── levels.ts               # 55 campaign levels, Aurora Prism Cavern & Frozen Canyon
│   ├── snowboard.ts            # Avalanche-chase bonus descent engine
│   ├── endlessBlizzard.ts      # Infinite collapsing-ring survival mode
│   ├── iceFishing.ts           # Cozy Ice Fishing minigame
│   ├── customLevel.ts          # 3D maze editor & share-code codec
│   ├── dailyPuzzle.ts          # Deterministic daily labyrinth & streaks
│   ├── dayNight.ts             # Dawn -> Day -> Twilight -> Aurora Night cycle
│   ├── wardrobe.ts             # Cosmetic hats, scarves & trails catalog
│   ├── ui.ts                   # Frosted glass HUD, modals & Playables ad controls
│   ├── platform.ts             # Cloud save (YouTube Playables) & local fallback
│   ├── ytPlayables.ts          # Guarded YouTube Playables SDK v1 wrapper
│   └── ytgame.d.ts             # Official YouTube Playables TypeScript definitions
├── scripts/
│   └── build_models.py         # Blender/Python 3D model generator
└── LICENSES.txt                # Third-party asset & font licenses
```

---

## Tech Stack & Build Notes

- **Rendering:** Three.js `0.186.1` with `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass`, optimized 1024×1024 PBR glacial textures (all under 512 KiB each), GLTF models, and dynamic Aurora Borealis shaders.
- **Audio:** Pure Web Audio API synthesis (pink-noise wind whoosh, dual-tap icy cavern echoes, aurora wind-chimes, adaptive 4-bar soundtrack) + looping MP3 music and decoded WAV SFX.
- **CSP-Safe & Fast-Loading:** Zero external CDNs, zero external font requests, zero `eval` — initial bundle is ~381 KiB (well under YouTube Playables' 30 MiB hard limit) and reaches `gameReady()` under 5 seconds.
- **Bundling:** Built with `esbuild` (`--bundle --format=esm --target=es2020 --minify`) directly to `dist/bundle.js`.

---

<div align="center">

<sub>Made for crisp sliding on ice &amp; smooth hosting on GitHub Pages and YouTube Playables.</sub>

</div>
