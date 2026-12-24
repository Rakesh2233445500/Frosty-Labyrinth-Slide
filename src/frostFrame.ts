/**
 * Dynamic Frost & Ice-Crystal Framing Overlay.
 * Renders procedural crystalline rime borders and faceted corner ice-crystal clusters
 * around menu screens (and subtle HUD edge frost during gameplay).
 * Reacts to pointer hover, clicks, and taps by smoothly melting nearby frost/crystals
 * and gently refreezing when the player is idle.
 */

interface MeltSpot {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  heat: number; // 0..1
  decayRate: number;
}

interface MeltDroplet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
}

interface CrystalSpike {
  /** Normalized position along edge (0..1) */
  t: number;
  /** Edge: 0=top, 1=right, 2=bottom, 3=left */
  edge: 0 | 1 | 2 | 3;
  /** Base length in CSS pixels */
  length: number;
  /** Base half-width in CSS pixels */
  halfWidth: number;
  /** Angle offset from inward normal in radians */
  angleOffset: number;
  /** Shimmer phase */
  phase: number;
  /** Whether this is a larger corner cluster crystal */
  isCorner: boolean;
  /** Current live melt amount 0 (frozen) .. 1 (melted) */
  melt: number;
}

export class FrostFrameController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private dpr = 1;

  private mode: 'menu' | 'hud' | 'hidden' = 'menu';
  private targetIntensity = 1.0;
  private currentIntensity = 1.0;
  private windBoost = 0;

  private pointerX = -9999;
  private pointerY = -9999;
  private pointerActive = false;
  private lastInteractAt = 0;

  private readonly meltSpots: MeltSpot[] = [];
  private readonly droplets: MeltDroplet[] = [];
  private spikes: CrystalSpike[] = [];

  private rafId: number | null = null;
  private lastFrameTime = 0;
  private elapsed = 0;
  private destroyed = false;

  private readonly onResizeBound: () => void;
  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerLeaveBound: () => void;

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'frost-frame-canvas';
    this.canvas.className = 'frost-frame-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    parent.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D context for FrostFrameController');
    }
    this.ctx = ctx;

    this.onResizeBound = () => this.resize();
    this.onPointerMoveBound = (e: PointerEvent) => this.handlePointerMove(e);
    this.onPointerDownBound = (e: PointerEvent) => this.handlePointerDown(e);
    this.onPointerLeaveBound = () => {
      this.pointerActive = false;
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    window.addEventListener('pointerdown', this.onPointerDownBound, { passive: true });
    document.addEventListener('pointerleave', this.onPointerLeaveBound);

    this.resize();
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  public setMode(mode: 'menu' | 'hud' | 'hidden'): void {
    this.mode = mode;
    this.targetIntensity = mode === 'menu' ? 1.0 : mode === 'hud' ? 0.32 : 0.0;
    this.canvas.style.display = mode === 'hidden' ? 'none' : 'block';
  }

  /**
   * Optional environmental frost boost (e.g. during howling Frozen Canyon wind gusts).
   */
  public setWindBoost(amount01: number): void {
    this.windBoost = Math.max(0, Math.min(1, amount01));
  }

  /**
   * Triggers a warm melt ripple at a specific screen coordinate (e.g. button click or tap).
   */
  public triggerMeltBurst(x: number, y: number, strength = 1.0): void {
    this.lastInteractAt = performance.now();
    const maxR = (130 + strength * 75) * (Math.min(this.width, this.height) < 560 ? 0.78 : 1);
    this.meltSpots.push({
      x,
      y,
      radius: maxR * 0.35,
      maxRadius: maxR,
      heat: Math.min(1.0, 0.78 + strength * 0.22),
      decayRate: 0.42,
    });
    if (this.meltSpots.length > 14) {
      this.meltSpots.shift();
    }

    // Spawn a few delicate melt-sparkle droplets
    const count = Math.min(8, Math.round(4 + strength * 4));
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 16 + Math.random() * 44;
      this.droplets.push({
        x: x + (Math.random() - 0.5) * 24,
        y: y + (Math.random() - 0.5) * 24,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd + 18,
        size: 1.8 + Math.random() * 2.4,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
      });
    }
    if (this.droplets.length > 48) {
      this.droplets.splice(0, this.droplets.length - 48);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    this.pointerActive = true;
    this.lastInteractAt = performance.now();

    // Update CSS custom properties on root for subtle panel crystal sheen/melt reaction
    document.documentElement.style.setProperty('--frost-px', `${e.clientX}px`);
    document.documentElement.style.setProperty('--frost-py', `${e.clientY}px`);

    // Leave gentle trailing warmth when sweeping over interactive UI elements or near edges
    const target = e.target as HTMLElement | null;
    const isInteractive = Boolean(
      target &&
        target.closest(
          'button, .frost-panel, .title-hero, .canyon-level-card, .wardrobe-card, .level-cell'
        )
    );
    const nearEdge =
      e.clientX < 110 ||
      e.clientX > this.width - 110 ||
      e.clientY < 110 ||
      e.clientY > this.height - 110;

    if (isInteractive || nearEdge) {
      const last = this.meltSpots[this.meltSpots.length - 1];
      const movedFar = !last || Math.hypot(last.x - e.clientX, last.y - e.clientY) > 36;
      if (movedFar) {
        this.meltSpots.push({
          x: e.clientX,
          y: e.clientY,
          radius: 44,
          maxRadius: isInteractive ? 135 : 115,
          heat: isInteractive ? 0.72 : 0.58,
          decayRate: 0.58,
        });
        if (this.meltSpots.length > 14) {
          this.meltSpots.shift();
        }
      }
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    this.pointerX = e.clientX;
    this.pointerY = e.clientY;
    this.pointerActive = true;
    this.triggerMeltBurst(e.clientX, e.clientY, 1.0);
  }

  private resize(): void {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.rebuildCrystalLayout();
  }

  private rebuildCrystalLayout(): void {
    const spikes: CrystalSpike[] = [];
    const compact = Math.min(this.width, this.height) < 560;
    const scale = compact ? 0.66 : 1.0;

    // Deterministic pseudo-random helper so crystal silhouette stays clean across resizes
    let seed = 13379;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Corner fan clusters (4 corners, 5 crystals each)
    const addCornerFan = (edge: 0 | 1 | 2 | 3, tCenter: number, dirSign: number) => {
      for (let i = 0; i < 5; i++) {
        const frac = i / 4;
        const t = Math.max(0.005, Math.min(0.995, tCenter + dirSign * (0.01 + frac * 0.085)));
        const len = (52 - frac * 22 + rand() * 14) * scale;
        const hw = (11 - frac * 3.5 + rand() * 2.5) * scale;
        spikes.push({
          t,
          edge,
          length: len,
          halfWidth: hw,
          angleOffset: (rand() - 0.5) * 0.52 - dirSign * (0.18 - frac * 0.14),
          phase: rand() * Math.PI * 2,
          isCorner: true,
          melt: 0,
        });
      }
    };

    // Top-left, top-right, bottom-left, bottom-right fans
    addCornerFan(0, 0.0, 1);
    addCornerFan(0, 1.0, -1);
    addCornerFan(2, 0.0, 1);
    addCornerFan(2, 1.0, -1);
    addCornerFan(3, 0.0, 1);
    addCornerFan(3, 1.0, -1);
    addCornerFan(1, 0.0, 1);
    addCornerFan(1, 1.0, -1);

    // Subtle mid-edge crystals along top/bottom/left/right
    const edgeCounts: [0 | 1 | 2 | 3, number][] = [
      [0, compact ? 8 : 14],
      [2, compact ? 8 : 14],
      [1, compact ? 6 : 10],
      [3, compact ? 6 : 10],
    ];

    for (const [edge, count] of edgeCounts) {
      for (let i = 0; i < count; i++) {
        const t = 0.12 + ((i + 0.5) / count) * 0.76 + (rand() - 0.5) * 0.03;
        spikes.push({
          t: Math.max(0.08, Math.min(0.92, t)),
          edge,
          length: (18 + rand() * 22) * scale,
          halfWidth: (5.5 + rand() * 4.5) * scale,
          angleOffset: (rand() - 0.5) * 0.45,
          phase: rand() * Math.PI * 2,
          isCorner: false,
          melt: 0,
        });
      }
    }

    this.spikes = spikes;
  }

  private getSpikeAnchor(sp: CrystalSpike): { x: number; y: number; nx: number; ny: number } {
    if (sp.edge === 0) {
      return { x: sp.t * this.width, y: 0, nx: 0, ny: 1 };
    }
    if (sp.edge === 1) {
      return { x: this.width, y: sp.t * this.height, nx: -1, ny: 0 };
    }
    if (sp.edge === 2) {
      return { x: sp.t * this.width, y: this.height, nx: 0, ny: -1 };
    }
    return { x: 0, y: sp.t * this.height, nx: 1, ny: 0 };
  }

  private computeHeatAt(x: number, y: number): number {
    let heat = 0;
    const idleSec = (performance.now() - this.lastInteractAt) / 1000;
    const pointerIdleFade = idleSec > 1.8 ? Math.max(0, 1 - (idleSec - 1.8) * 0.6) : 1;

    if (this.pointerActive && pointerIdleFade > 0.01) {
      const dist = Math.hypot(x - this.pointerX, y - this.pointerY);
      const r = 165;
      if (dist < r) {
        const k = 1 - dist / r;
        heat = Math.max(heat, k * k * 0.88 * pointerIdleFade);
      }
    }

    for (let i = 0; i < this.meltSpots.length; i++) {
      const m = this.meltSpots[i];
      const dist = Math.hypot(x - m.x, y - m.y);
      if (dist < m.radius) {
        const k = 1 - dist / m.radius;
        heat = Math.max(heat, k * k * m.heat);
      }
    }
    return Math.min(1, heat);
  }

  private tick(now: number): void {
    if (this.destroyed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.elapsed += dt;

    // Smoothly approach target mode intensity + wind gust frost boost
    const desired =
      this.mode === 'hidden'
        ? 0
        : Math.min(1.0, this.targetIntensity + (this.mode === 'hud' ? this.windBoost * 0.36 : 0));
    this.currentIntensity += (desired - this.currentIntensity) * Math.min(1, dt * 4.5);

    // Update melt spots (expand slightly then gently cool/refreeze)
    for (let i = this.meltSpots.length - 1; i >= 0; i--) {
      const m = this.meltSpots[i];
      m.radius += (m.maxRadius - m.radius) * Math.min(1, dt * 6.0);
      m.heat -= m.decayRate * dt;
      if (m.heat <= 0.01) {
        this.meltSpots.splice(i, 1);
      }
    }

    // Update melt droplets
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += dt;
      if (d.life >= d.maxLife) {
        this.droplets.splice(i, 1);
        continue;
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 42 * dt;
    }

    if (this.currentIntensity > 0.01 && this.mode !== 'hidden') {
      this.render(dt);
    } else if (this.mode !== 'hidden') {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.ctx.clearRect(0, 0, this.width, this.height);
    }

    this.rafId = requestAnimationFrame((t) => this.tick(t));
  }

  private render(dt: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const inten = this.currentIntensity;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const compact = Math.min(w, h) < 560;
    const borderDepth = (compact ? 28 : 48) * (0.55 + inten * 0.45);

    // 1. Soft translucent frost-rime vignette along the 4 edges
    const rimeAlpha = (0.14 + inten * 0.22) * (0.92 + Math.sin(this.elapsed * 1.4) * 0.08);

    // Top rime strip
    const topGrad = ctx.createLinearGradient(0, 0, 0, borderDepth);
    topGrad.addColorStop(0, `rgba(170, 244, 255, ${rimeAlpha.toFixed(3)})`);
    topGrad.addColorStop(0.45, `rgba(92, 206, 255, ${(rimeAlpha * 0.36).toFixed(3)})`);
    topGrad.addColorStop(1, 'rgba(92, 206, 255, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, borderDepth);

    // Bottom rime strip
    const botGrad = ctx.createLinearGradient(0, h, 0, h - borderDepth);
    botGrad.addColorStop(0, `rgba(170, 244, 255, ${rimeAlpha.toFixed(3)})`);
    botGrad.addColorStop(0.45, `rgba(92, 206, 255, ${(rimeAlpha * 0.36).toFixed(3)})`);
    botGrad.addColorStop(1, 'rgba(92, 206, 255, 0)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, h - borderDepth, w, borderDepth);

    // Left rime strip
    const leftGrad = ctx.createLinearGradient(0, 0, borderDepth, 0);
    leftGrad.addColorStop(0, `rgba(170, 244, 255, ${(rimeAlpha * 0.88).toFixed(3)})`);
    leftGrad.addColorStop(0.5, `rgba(92, 206, 255, ${(rimeAlpha * 0.28).toFixed(3)})`);
    leftGrad.addColorStop(1, 'rgba(92, 206, 255, 0)');
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, borderDepth, h);

    // Right rime strip
    const rightGrad = ctx.createLinearGradient(w, 0, w - borderDepth, 0);
    rightGrad.addColorStop(0, `rgba(170, 244, 255, ${(rimeAlpha * 0.88).toFixed(3)})`);
    rightGrad.addColorStop(0.5, `rgba(92, 206, 255, ${(rimeAlpha * 0.28).toFixed(3)})`);
    rightGrad.addColorStop(1, 'rgba(92, 206, 255, 0)');
    ctx.fillStyle = rightGrad;
    ctx.fillRect(w - borderDepth, 0, borderDepth, h);

    // 2. Corner frosted blooms (radial crystalline glow in all 4 corners)
    const cornerR = (compact ? 95 : 175) * (0.65 + inten * 0.35);
    const corners: [number, number][] = [
      [0, 0],
      [w, 0],
      [0, h],
      [w, h],
    ];
    for (const [cx, cy] of corners) {
      const heat = this.computeHeatAt(cx, cy);
      const localAlpha = rimeAlpha * 1.15 * (1 - heat * 0.72);
      if (localAlpha <= 0.01) continue;
      const cg = ctx.createRadialGradient(cx, cy, 4, cx, cy, cornerR * (1 - heat * 0.32));
      cg.addColorStop(0, `rgba(218, 252, 255, ${Math.min(0.46, localAlpha).toFixed(3)})`);
      cg.addColorStop(0.45, `rgba(110, 224, 255, ${(localAlpha * 0.42).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(110, 224, 255, 0)');
      ctx.fillStyle = cg;
      ctx.fillRect(cx - cornerR, cy - cornerR, cornerR * 2, cornerR * 2);
    }

    // 3. Faceted ice crystal spikes along edges & corners (melt & retract smoothly near interaction!)
    for (let i = 0; i < this.spikes.length; i++) {
      const sp = this.spikes[i];
      // In HUD mode, show only corner crystals so gameplay edges remain ultra-clean
      if (this.mode === 'hud' && !sp.isCorner && this.windBoost < 0.15) {
        continue;
      }

      const anchor = this.getSpikeAnchor(sp);
      const targetMelt = this.computeHeatAt(anchor.x, anchor.y);
      // Melt quickly on hover/click, refreeze gently when idle
      const rate = targetMelt > sp.melt ? 8.5 : 1.55;
      sp.melt += (targetMelt - sp.melt) * Math.min(1, dt * rate);

      const frozenFactor = Math.max(0.12, 1 - sp.melt * 0.85);
      const modeScale = this.mode === 'hud' ? 0.58 + this.windBoost * 0.35 : 1.0;
      const len = sp.length * frozenFactor * modeScale * (0.45 + inten * 0.55);
      const hw = sp.halfWidth * (0.45 + frozenFactor * 0.55) * modeScale;
      if (len < 4) continue;

      const baseAngle = Math.atan2(anchor.ny, anchor.nx) + sp.angleOffset;
      const shimmer = 0.72 + Math.sin(this.elapsed * 2.4 + sp.phase) * 0.28;
      const alpha = (sp.isCorner ? 0.44 : 0.26) * inten * frozenFactor * shimmer;
      if (alpha < 0.02) continue;

      ctx.save();
      ctx.translate(anchor.x, anchor.y);
      ctx.rotate(baseAngle);

      // Left facet (bright icy highlight)
      ctx.beginPath();
      ctx.moveTo(0, -hw);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fillStyle = `rgba(214, 252, 255, ${(alpha * 0.95).toFixed(3)})`;
      ctx.fill();

      // Right facet (deeper glacial cyan)
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, hw);
      ctx.closePath();
      ctx.fillStyle = `rgba(76, 198, 255, ${(alpha * 0.75).toFixed(3)})`;
      ctx.fill();

      // Crisp specular crystal edge outline
      ctx.beginPath();
      ctx.moveTo(0, -hw);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, hw);
      ctx.strokeStyle = `rgba(235, 255, 255, ${(alpha * 1.15).toFixed(3)})`;
      ctx.lineWidth = 1.0;
      ctx.stroke();

      ctx.restore();
    }

    // 4. Carve subtle warm-melt halo at active melt spots using destination-out for genuine thawing feel
    if (this.meltSpots.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < this.meltSpots.length; i++) {
        const m = this.meltSpots[i];
        const g = ctx.createRadialGradient(m.x, m.y, 2, m.x, m.y, m.radius);
        g.addColorStop(0, `rgba(0, 0, 0, ${(m.heat * 0.78).toFixed(3)})`);
        g.addColorStop(0.6, `rgba(0, 0, 0, ${(m.heat * 0.35).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 5. Render delicate shimmering melt-sparkle droplets
    if (this.droplets.length > 0) {
      ctx.save();
      for (let i = 0; i < this.droplets.length; i++) {
        const d = this.droplets[i];
        const life01 = 1 - d.life / d.maxLife;
        ctx.fillStyle = `rgba(210, 252, 255, ${(life01 * 0.75).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size * (0.4 + life01 * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerdown', this.onPointerDownBound);
    document.removeEventListener('pointerleave', this.onPointerLeaveBound);
    this.canvas.remove();
  }
}
