import { CustomMazeGrid, LevelDef, PowerUpType, RingDef, RingGap } from './types';

export const EDITOR_RING_RADII = [84, 156, 228] as const;
export const EDITOR_OUTER_RADIUS = 300;
export const EDITOR_LANE_RADII = [120, 192, 264] as const;
export const EDITOR_SECTORS = 12;
export const EDITOR_SECTOR_DEG = 360 / EDITOR_SECTORS; // 30 deg

export type EditorWallTarget =
  | { kind: 'ring'; ringIdx: number; segIdx: number }
  | { kind: 'radial'; laneIdx: number; spokeIdx: number };

export interface EditorCellTarget {
  laneIdx: number;
  sectorIdx: number;
}

export function createStarterCustomMaze(): CustomMazeGrid {
  // 3 inner rings x 12 segments: solid except 2-segment openings per ring
  const ringWalls: boolean[][] = [
    Array.from({ length: EDITOR_SECTORS }, (_, s) => s !== 0 && s !== 1), // Inner ring opening right
    Array.from({ length: EDITOR_SECTORS }, (_, s) => s !== 6 && s !== 7), // Mid ring opening left
    Array.from({ length: EDITOR_SECTORS }, (_, s) => s !== 3 && s !== 4), // Outer ring opening bottom
  ];

  const radialWalls: boolean[][] = Array.from({ length: 3 }, () =>
    Array.from({ length: EDITOR_SECTORS }, () => false)
  );
  // A couple of fun starter radial dividers
  radialWalls[2][7] = true;
  radialWalls[1][2] = true;
  radialWalls[0][10] = true;

  return {
    ringWalls,
    radialWalls,
    holes: [
      { lane: 2, sector: 5 },
      { lane: 1, sector: 11 },
    ],
    ramps: [
      { lane: 2, sector: 2 },
      { lane: 1, sector: 5 },
    ],
    spikes: [
      { lane: 0, sector: 4 },
    ],
    gems: [
      { lane: 2, sector: 1 },
      { lane: 1, sector: 4 },
      { lane: 0, sector: 8 },
    ],
    powerUps: [
      { lane: 2, sector: 11, type: 'speed' },
      { lane: 1, sector: 8, type: 'shield' },
    ],
    start: { lane: 2, sector: 9 }, // Top of outer lane (-90 deg area)
  };
}

export function createEmptyCustomMaze(): CustomMazeGrid {
  return {
    ringWalls: Array.from({ length: 3 }, () =>
      Array.from({ length: EDITOR_SECTORS }, () => false)
    ),
    radialWalls: Array.from({ length: 3 }, () =>
      Array.from({ length: EDITOR_SECTORS }, () => false)
    ),
    holes: [],
    ramps: [],
    spikes: [],
    gems: [],
    powerUps: [],
    start: { lane: 2, sector: 9 },
  };
}

export function cloneCustomMaze(grid: CustomMazeGrid): CustomMazeGrid {
  return {
    ringWalls: grid.ringWalls.map((row) => [...row]),
    radialWalls: grid.radialWalls.map((row) => [...row]),
    holes: grid.holes.map((h) => ({ ...h })),
    ramps: (grid.ramps ?? []).map((r) => ({ ...r })),
    spikes: (grid.spikes ?? []).map((s) => ({ ...s })),
    gems: grid.gems.map((g) => ({ ...g })),
    powerUps: grid.powerUps.map((p) => ({ ...p })),
    start: { ...grid.start },
  };
}

export function sanitizeCustomMaze(raw: unknown): CustomMazeGrid | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (!Array.isArray(obj.ringWalls) || obj.ringWalls.length !== 3) return null;
  if (!Array.isArray(obj.radialWalls) || obj.radialWalls.length !== 3) return null;

  const ringWalls: boolean[][] = [];
  for (let r = 0; r < 3; r++) {
    const row = obj.ringWalls[r];
    if (!Array.isArray(row) || row.length !== EDITOR_SECTORS) return null;
    ringWalls.push(row.map((v) => Boolean(v)));
  }

  const radialWalls: boolean[][] = [];
  for (let l = 0; l < 3; l++) {
    const row = obj.radialWalls[l];
    if (!Array.isArray(row) || row.length !== EDITOR_SECTORS) return null;
    radialWalls.push(row.map((v) => Boolean(v)));
  }

  const validCell = (item: unknown): { lane: number; sector: number } | null => {
    if (!item || typeof item !== 'object') return null;
    const rec = item as Record<string, unknown>;
    const lane = typeof rec.lane === 'number' && Number.isFinite(rec.lane) ? Math.floor(rec.lane) : -1;
    const sector = typeof rec.sector === 'number' && Number.isFinite(rec.sector) ? Math.floor(rec.sector) : -1;
    if (lane < 0 || lane > 2 || sector < 0 || sector >= EDITOR_SECTORS) return null;
    return { lane, sector };
  };

  const holes: { lane: number; sector: number }[] = [];
  if (Array.isArray(obj.holes)) {
    for (const h of obj.holes) {
      const c = validCell(h);
      if (c) holes.push(c);
    }
  }

  const ramps: { lane: number; sector: number }[] = [];
  if (Array.isArray(obj.ramps)) {
    for (const r of obj.ramps) {
      const c = validCell(r);
      if (c) ramps.push(c);
    }
  }

  const spikes: { lane: number; sector: number }[] = [];
  if (Array.isArray(obj.spikes)) {
    for (const s of obj.spikes) {
      const c = validCell(s);
      if (c) spikes.push(c);
    }
  }

  const gems: { lane: number; sector: number }[] = [];
  if (Array.isArray(obj.gems)) {
    for (const g of obj.gems) {
      const c = validCell(g);
      if (c) gems.push(c);
    }
  }

  const powerUps: { lane: number; sector: number; type: PowerUpType }[] = [];
  if (Array.isArray(obj.powerUps)) {
    for (const p of obj.powerUps) {
      const c = validCell(p);
      const rec = p as Record<string, unknown>;
      const type: PowerUpType = rec?.type === 'speed' ? 'speed' : 'shield';
      if (c) powerUps.push({ ...c, type });
    }
  }

  const start = validCell(obj.start) ?? { lane: 2, sector: 9 };

  return {
    ringWalls,
    radialWalls,
    holes,
    ramps,
    spikes,
    gems,
    powerUps,
    start,
  };
}

/**
 * Encodes a CustomMazeGrid into a compact, shareable FLS1-... code (URL-safe base64 JSON).
 */
export function encodeCustomMazeCode(grid: CustomMazeGrid): string {
  const packBits = (rows: boolean[][]): number[] =>
    rows.map((row) =>
      row.reduce((mask, val, idx) => (val ? mask | (1 << idx) : mask), 0)
    );
  const packCells = (cells: { lane: number; sector: number }[]): number[] =>
    cells.map((c) => c.lane * EDITOR_SECTORS + c.sector);

  const payload = {
    v: 1,
    rw: packBits(grid.ringWalls),
    sp: packBits(grid.radialWalls),
    h: packCells(grid.holes),
    rm: packCells(grid.ramps ?? []),
    sk: packCells(grid.spikes ?? []),
    g: packCells(grid.gems),
    pu: grid.powerUps.map((p) => [p.lane * EDITOR_SECTORS + p.sector, p.type === 'speed' ? 1 : 0]),
    st: grid.start.lane * EDITOR_SECTORS + grid.start.sector,
  };

  const json = JSON.stringify(payload);
  const b64 = btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `FLS1-${b64}`;
}

/**
 * Decodes a shared FLS1-... code (or raw JSON) back into a validated CustomMazeGrid.
 */
export function decodeCustomMazeCode(code: string): CustomMazeGrid | null {
  const trimmed = code.trim();
  if (!trimmed) return null;

  let jsonStr = trimmed;
  if (trimmed.startsWith('FLS1-')) {
    const rawB64 = trimmed.slice(5).replace(/-/g, '+').replace(/_/g, '/');
    const pad = rawB64.length % 4 === 0 ? '' : '='.repeat(4 - (rawB64.length % 4));
    try {
      jsonStr = atob(rawB64 + pad);
    } catch {
      return null;
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;

  // Support compact v1 share payload
  if (obj.v === 1 && Array.isArray(obj.rw) && Array.isArray(obj.sp)) {
    const unpackBits = (masks: unknown[]): boolean[][] | null => {
      if (masks.length !== 3) return null;
      return masks.map((m) => {
        const num = typeof m === 'number' && Number.isFinite(m) ? m : 0;
        return Array.from({ length: EDITOR_SECTORS }, (_, i) => Boolean(num & (1 << i)));
      });
    };
    const unpackCells = (arr: unknown): { lane: number; sector: number }[] => {
      if (!Array.isArray(arr)) return [];
      const out: { lane: number; sector: number }[] = [];
      for (const n of arr) {
        if (typeof n !== 'number' || !Number.isFinite(n)) continue;
        const idx = Math.floor(n);
        if (idx < 0 || idx >= 3 * EDITOR_SECTORS) continue;
        out.push({ lane: Math.floor(idx / EDITOR_SECTORS), sector: idx % EDITOR_SECTORS });
      }
      return out;
    };

    const ringWalls = unpackBits(obj.rw);
    const radialWalls = unpackBits(obj.sp);
    if (!ringWalls || !radialWalls) return null;

    const powerUps: { lane: number; sector: number; type: PowerUpType }[] = [];
    if (Array.isArray(obj.pu)) {
      for (const entry of obj.pu) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const idx = typeof entry[0] === 'number' ? Math.floor(entry[0]) : -1;
        if (idx < 0 || idx >= 3 * EDITOR_SECTORS) continue;
        powerUps.push({
          lane: Math.floor(idx / EDITOR_SECTORS),
          sector: idx % EDITOR_SECTORS,
          type: entry[1] === 1 ? 'speed' : 'shield',
        });
      }
    }

    const stIdx = typeof obj.st === 'number' && Number.isFinite(obj.st) ? Math.floor(obj.st) : 2 * EDITOR_SECTORS + 9;
    const start =
      stIdx >= 0 && stIdx < 3 * EDITOR_SECTORS
        ? { lane: Math.floor(stIdx / EDITOR_SECTORS), sector: stIdx % EDITOR_SECTORS }
        : { lane: 2, sector: 9 };

    return sanitizeCustomMaze({
      ringWalls,
      radialWalls,
      holes: unpackCells(obj.h),
      ramps: unpackCells(obj.rm),
      spikes: unpackCells(obj.sk),
      gems: unpackCells(obj.g),
      powerUps,
      start,
    });
  }

  // Fallback: direct CustomMazeGrid JSON
  return sanitizeCustomMaze(parsed);
}

export function cellCenterDeg(sector: number): number {
  return sector * EDITOR_SECTOR_DEG + EDITOR_SECTOR_DEG * 0.5;
}

export function cellCenterXY(lane: number, sector: number): { x: number; y: number } {
  const r = EDITOR_LANE_RADII[lane] ?? EDITOR_LANE_RADII[2];
  const rad = (cellCenterDeg(sector) * Math.PI) / 180;
  return { x: Math.cos(rad) * r, y: Math.sin(rad) * r };
}

/**
 * Compiles an editable polar CustomMazeGrid into a playable LevelDef.
 */
export function compileCustomMazeToLevelDef(grid: CustomMazeGrid): LevelDef {
  const rings: RingDef[] = [];

  for (let rIdx = 0; rIdx < EDITOR_RING_RADII.length; rIdx++) {
    const segs = grid.ringWalls[rIdx];
    const hasAnySolid = segs.some(Boolean);
    if (!hasAnySolid) {
      // Completely open ring: omit wall entirely
      continue;
    }

    const gaps: RingGap[] = [];
    for (let s = 0; s < EDITOR_SECTORS; s++) {
      if (!segs[s]) {
        gaps.push({
          centerDeg: cellCenterDeg(s),
          widthDeg: EDITOR_SECTOR_DEG + 0.5,
        });
      }
    }

    rings.push({
      radius: EDITOR_RING_RADII[rIdx],
      gaps,
    });
  }

  // Outer boundary wall is always solid
  rings.push({ radius: EDITOR_OUTER_RADIUS, gaps: [] });

  const radials: LevelDef['radials'] = [];
  const laneBounds: [number, number][] = [
    [EDITOR_RING_RADII[0], EDITOR_RING_RADII[1]],
    [EDITOR_RING_RADII[1], EDITOR_RING_RADII[2]],
    [EDITOR_RING_RADII[2], EDITOR_OUTER_RADIUS],
  ];
  for (let lIdx = 0; lIdx < 3; lIdx++) {
    const [rInner, rOuter] = laneBounds[lIdx];
    for (let sp = 0; sp < EDITOR_SECTORS; sp++) {
      if (grid.radialWalls[lIdx][sp]) {
        radials.push({
          angleDeg: sp * EDITOR_SECTOR_DEG,
          rInner,
          rOuter,
        });
      }
    }
  }

  return {
    id: 0,
    name: 'Custom Maze',
    subtitle: 'Your own handcrafted rotating ice labyrinth',
    initialAngleDeg: 0,
    rings,
    radials,
    start: {
      radius: EDITOR_LANE_RADII[grid.start.lane] ?? 264,
      angleDeg: cellCenterDeg(grid.start.sector),
    },
    portal: { radius: 0, angleDeg: 0 },
    holes: grid.holes.map((h) => ({
      radius: EDITOR_LANE_RADII[h.lane] ?? 192,
      angleDeg: cellCenterDeg(h.sector),
      holeRadius: 18,
    })),
    ramps: (grid.ramps ?? []).map((r) => ({
      radius: EDITOR_LANE_RADII[r.lane] ?? 192,
      angleDeg: cellCenterDeg(r.sector),
      boostPower: 1.0,
    })),
    spikes: (grid.spikes ?? []).map((s) => ({
      radius: EDITOR_LANE_RADII[s.lane] ?? 192,
      angleDeg: cellCenterDeg(s.sector),
      moveArcDeg: 11,
      speed: 2.0,
    })),
    gems: grid.gems.map((g) => ({
      radius: EDITOR_LANE_RADII[g.lane] ?? 192,
      angleDeg: cellCenterDeg(g.sector),
    })),
    powerUps: grid.powerUps.map((p) => ({
      radius: EDITOR_LANE_RADII[p.lane] ?? 192,
      angleDeg: cellCenterDeg(p.sector),
      type: p.type,
    })),
  };
}

function normAngleDeg(deg: number): number {
  let d = deg % 360;
  if (d < 0) d += 360;
  return d;
}

/**
 * Picks the closest toggleable ring arc segment or radial spoke in maze-local coordinates.
 */
export function pickEditorWallTarget(lx: number, ly: number): EditorWallTarget | null {
  const r = Math.hypot(lx, ly);
  if (r < 54 || r > EDITOR_OUTER_RADIUS + 14) return null;

  const deg = normAngleDeg((Math.atan2(ly, lx) * 180) / Math.PI);

  // Measure distance to nearest editable ring arc
  let bestRingIdx = -1;
  let bestRingDist = Infinity;
  for (let i = 0; i < EDITOR_RING_RADII.length; i++) {
    const d = Math.abs(r - EDITOR_RING_RADII[i]);
    if (d < bestRingDist) {
      bestRingDist = d;
      bestRingIdx = i;
    }
  }

  // Measure distance to nearest radial spoke (only valid between r=84 and r=300)
  let bestLaneIdx = -1;
  let bestSpokeIdx = -1;
  let bestSpokeDist = Infinity;
  if (r >= EDITOR_RING_RADII[0] - 8 && r <= EDITOR_OUTER_RADIUS + 8) {
    if (r < EDITOR_RING_RADII[1]) bestLaneIdx = 0;
    else if (r < EDITOR_RING_RADII[2]) bestLaneIdx = 1;
    else bestLaneIdx = 2;

    bestSpokeIdx = Math.round(deg / EDITOR_SECTOR_DEG) % EDITOR_SECTORS;
    const spokeDeg = bestSpokeIdx * EDITOR_SECTOR_DEG;
    let angDiff = Math.abs(deg - spokeDeg);
    if (angDiff > 180) angDiff = 360 - angDiff;
    bestSpokeDist = r * ((angDiff * Math.PI) / 180);
  }

  const RING_THRESHOLD = 22;
  const SPOKE_THRESHOLD = 22;

  if (bestRingDist <= RING_THRESHOLD && bestRingDist <= bestSpokeDist) {
    const segIdx = Math.floor(deg / EDITOR_SECTOR_DEG) % EDITOR_SECTORS;
    return { kind: 'ring', ringIdx: bestRingIdx, segIdx };
  }
  if (bestLaneIdx !== -1 && bestSpokeDist <= SPOKE_THRESHOLD) {
    return { kind: 'radial', laneIdx: bestLaneIdx, spokeIdx: bestSpokeIdx };
  }

  // Fallback to whichever is closer if still reasonably near
  if (bestRingDist < 34 && bestRingDist <= bestSpokeDist) {
    const segIdx = Math.floor(deg / EDITOR_SECTOR_DEG) % EDITOR_SECTORS;
    return { kind: 'ring', ringIdx: bestRingIdx, segIdx };
  }
  if (bestLaneIdx !== -1 && bestSpokeDist < 34) {
    return { kind: 'radial', laneIdx: bestLaneIdx, spokeIdx: bestSpokeIdx };
  }
  return null;
}

/**
 * Picks the lane cell (lane 0..2, sector 0..11) in maze-local coordinates.
 */
export function pickEditorCellTarget(lx: number, ly: number): EditorCellTarget | null {
  const r = Math.hypot(lx, ly);
  if (r < EDITOR_RING_RADII[0] || r > EDITOR_OUTER_RADIUS) return null;

  let laneIdx = 0;
  if (r < EDITOR_RING_RADII[1]) laneIdx = 0;
  else if (r < EDITOR_RING_RADII[2]) laneIdx = 1;
  else laneIdx = 2;

  const deg = normAngleDeg((Math.atan2(ly, lx) * 180) / Math.PI);
  const sectorIdx = Math.floor(deg / EDITOR_SECTOR_DEG) % EDITOR_SECTORS;
  return { laneIdx, sectorIdx };
}
