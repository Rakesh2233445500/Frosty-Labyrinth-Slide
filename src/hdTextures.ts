import * as THREE from 'three';

export interface HDProceduralTextures {
  snowAlbedo: THREE.CanvasTexture;
  snowNormal: THREE.CanvasTexture;
  snowRoughness: THREE.CanvasTexture;
  crystalNormal: THREE.CanvasTexture;
  crystalRoughness: THREE.CanvasTexture;
  iceSparkleRoughness: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Generates crisp, seamless high-definition procedural PBR textures
 * (albedo, tangent-space normal, and roughness maps) for snow, crystalline
 * ice spikes, and glittering glacier surfaces.
 */
export function createHDProceduralTextures(anisotropy: number): HDProceduralTextures {
  // 1. Crisp glittering snow albedo + normal + roughness (512x512 seamless tiled)
  const snowSize = 512;
  const snowAlbedoCanvas = document.createElement('canvas');
  snowAlbedoCanvas.width = snowSize;
  snowAlbedoCanvas.height = snowSize;
  const saCtx = snowAlbedoCanvas.getContext('2d')!;

  const snowNormalCanvas = document.createElement('canvas');
  snowNormalCanvas.width = snowSize;
  snowNormalCanvas.height = snowSize;
  const snCtx = snowNormalCanvas.getContext('2d')!;

  const snowRoughCanvas = document.createElement('canvas');
  snowRoughCanvas.width = snowSize;
  snowRoughCanvas.height = snowSize;
  const srCtx = snowRoughCanvas.getContext('2d')!;

  const saImg = saCtx.createImageData(snowSize, snowSize);
  const snImg = snCtx.createImageData(snowSize, snowSize);
  const srImg = srCtx.createImageData(snowSize, snowSize);

  // Precompute seamless multi-octave height field for wind-swept snow drifts + fine grain
  const heightField = new Float32Array(snowSize * snowSize);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < snowSize; y++) {
    const v = (y / snowSize) * twoPi;
    for (let x = 0; x < snowSize; x++) {
      const u = (x / snowSize) * twoPi;
      const drift1 = Math.sin(u * 2 + Math.sin(v * 2) * 0.8) * 0.38;
      const drift2 = Math.cos(v * 3 - u * 1 + Math.cos(u * 3) * 0.5) * 0.24;
      const ripple = Math.sin(u * 7 + v * 5) * 0.12;
      const grain = (hash2(x, y) - 0.5) * 0.22;
      heightField[y * snowSize + x] = 0.5 + drift1 * 0.25 + drift2 * 0.18 + ripple * 0.1 + grain;
    }
  }

  for (let y = 0; y < snowSize; y++) {
    const ym = (y - 1 + snowSize) % snowSize;
    const yp = (y + 1) % snowSize;
    for (let x = 0; x < snowSize; x++) {
      const xm = (x - 1 + snowSize) % snowSize;
      const xp = (x + 1) % snowSize;
      const idx = y * snowSize + x;
      const p4 = idx * 4;

      const hC = heightField[idx];
      const dX = (heightField[y * snowSize + xp] - heightField[y * snowSize + xm]) * 2.4;
      const dY = (heightField[yp * snowSize + x] - heightField[ym * snowSize + x]) * 2.4;

      // Tangent-space normal
      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      snImg.data[p4] = Math.round((nx * 0.5 + 0.5) * 255);
      snImg.data[p4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      snImg.data[p4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      snImg.data[p4 + 3] = 255;

      // Crisp glittering snow flecks
      const sparkle = hash2(x * 1.7 + 13, y * 1.7 + 29) > 0.968 ? 1 : 0;
      const shade = Math.max(0, Math.min(1, 0.86 + (hC - 0.5) * 0.26));
      saImg.data[p4] = Math.min(255, Math.round(shade * 234 + sparkle * 22));
      saImg.data[p4 + 1] = Math.min(255, Math.round(shade * 246 + sparkle * 10));
      saImg.data[p4 + 2] = Math.min(255, Math.round(shade * 255));
      saImg.data[p4 + 3] = 255;

      // Roughness: mostly matte snow (0.48) with razor-sharp specular sparkle glints (0.06)
      const roughVal = sparkle ? 18 : Math.round((0.42 + (1 - shade) * 0.28) * 255);
      srImg.data[p4] = roughVal;
      srImg.data[p4 + 1] = roughVal;
      srImg.data[p4 + 2] = roughVal;
      srImg.data[p4 + 3] = 255;
    }
  }
  saCtx.putImageData(saImg, 0, 0);
  snCtx.putImageData(snImg, 0, 0);
  srCtx.putImageData(srImg, 0, 0);

  // 2. Faceted Crystal Normal & Roughness (512x512 crisp Voronoi/prismatic facets for spikes & spires)
  const crysSize = 512;
  const crysNormCanvas = document.createElement('canvas');
  crysNormCanvas.width = crysSize;
  crysNormCanvas.height = crysSize;
  const cnCtx = crysNormCanvas.getContext('2d')!;

  const crysRoughCanvas = document.createElement('canvas');
  crysRoughCanvas.width = crysSize;
  crysRoughCanvas.height = crysSize;
  const crCtx = crysRoughCanvas.getContext('2d')!;

  // Base neutral normal
  cnCtx.fillStyle = 'rgb(128, 128, 255)';
  cnCtx.fillRect(0, 0, crysSize, crysSize);
  crCtx.fillStyle = 'rgb(34, 34, 34)';
  crCtx.fillRect(0, 0, crysSize, crysSize);

  // Draw crisp crystalline fracture facets & diagonal prism planes
  for (let i = 0; i < 95; i++) {
    const cx = hash2(i, 1.3) * crysSize;
    const cy = hash2(i, 4.7) * crysSize;
    const rad = 26 + hash2(i, 9.1) * 72;
    const sides = 3 + Math.floor(hash2(i, 12.4) * 3);
    const rot = hash2(i, 17.8) * twoPi;

    const tiltX = (hash2(i, 21.1) - 0.5) * 0.85;
    const tiltY = (hash2(i, 25.6) - 0.5) * 0.85;
    const nz = Math.sqrt(Math.max(0.2, 1 - tiltX * tiltX - tiltY * tiltY));
    const nr = Math.round((tiltX * 0.5 + 0.5) * 255);
    const ng = Math.round((tiltY * 0.5 + 0.5) * 255);
    const nb = Math.round((nz * 0.5 + 0.5) * 255);

    const drawPoly = (ctx: CanvasRenderingContext2D, ox: number, oy: number) => {
      ctx.beginPath();
      for (let s = 0; s < sides; s++) {
        const a = rot + (s / sides) * twoPi;
        const px = cx + ox + Math.cos(a) * rad;
        const py = cy + oy + Math.sin(a) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    cnCtx.fillStyle = `rgb(${nr},${ng},${nb})`;
    cnCtx.strokeStyle = 'rgb(185, 215, 255)';
    cnCtx.lineWidth = 1.5;

    const rv = 18 + Math.floor(hash2(i, 31.2) * 42);
    crCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    crCtx.strokeStyle = 'rgb(120, 120, 120)';
    crCtx.lineWidth = 1.5;

    for (const ox of [-crysSize, 0, crysSize]) {
      for (const oy of [-crysSize, 0, crysSize]) {
        drawPoly(cnCtx, ox, oy);
        drawPoly(crCtx, ox, oy);
      }
    }
  }

  // 3. Skate-carved Ice Sparkle Roughness Map (512x512 with fine curved skate grooves & specular glint)
  const iceRoughCanvas = document.createElement('canvas');
  iceRoughCanvas.width = 512;
  iceRoughCanvas.height = 512;
  const irCtx = iceRoughCanvas.getContext('2d')!;
  irCtx.fillStyle = 'rgb(38, 38, 38)';
  irCtx.fillRect(0, 0, 512, 512);

  // Subtle frost patches
  for (let i = 0; i < 60; i++) {
    const x = hash2(i, 2.2) * 512;
    const y = hash2(i, 6.8) * 512;
    const r = 18 + hash2(i, 8.4) * 52;
    const g = irCtx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(95, 95, 95, 0.35)');
    g.addColorStop(1, 'rgba(38, 38, 38, 0)');
    irCtx.fillStyle = g;
    irCtx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Fine skate-blade micro-scratches
  irCtx.lineWidth = 1;
  for (let i = 0; i < 140; i++) {
    const x0 = hash2(i, 41.2) * 512;
    const y0 = hash2(i, 44.7) * 512;
    const ang = hash2(i, 49.1) * twoPi;
    const len = 22 + hash2(i, 53.5) * 68;
    irCtx.strokeStyle = i % 3 === 0 ? 'rgba(130, 130, 130, 0.32)' : 'rgba(18, 18, 18, 0.35)';
    irCtx.beginPath();
    irCtx.moveTo(x0, y0);
    irCtx.lineTo(x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len);
    irCtx.stroke();
  }

  const configureTex = (
    canvas: HTMLCanvasElement,
    srgb: boolean,
    repeatX: number,
    repeatY: number
  ): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = anisotropy;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };

  const snowAlbedo = configureTex(snowAlbedoCanvas, true, 4, 28);
  const snowNormal = configureTex(snowNormalCanvas, false, 4, 28);
  const snowRoughness = configureTex(snowRoughCanvas, false, 4, 28);
  const crystalNormal = configureTex(crysNormCanvas, false, 2, 2);
  const crystalRoughness = configureTex(crysRoughCanvas, false, 2, 2);
  const iceSparkleRoughness = configureTex(iceRoughCanvas, false, 3, 3);

  return {
    snowAlbedo,
    snowNormal,
    snowRoughness,
    crystalNormal,
    crystalRoughness,
    iceSparkleRoughness,
    dispose: () => {
      snowAlbedo.dispose();
      snowNormal.dispose();
      snowRoughness.dispose();
      crystalNormal.dispose();
      crystalRoughness.dispose();
      iceSparkleRoughness.dispose();
    },
  };
}
