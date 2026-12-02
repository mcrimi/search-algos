import { BIOME, CELL_STATE } from './grid.js';
import { fbm2D, hash2D } from './noise.js';

const BIOME_RGB = {
  [BIOME.ROAD]: [198, 170, 124],
  [BIOME.MEADOW]: [96, 134, 70],
  [BIOME.HILLS]: [148, 132, 88],
  [BIOME.FOREST]: [47, 88, 56],
  [BIOME.SWAMP]: [42, 74, 70],
  [BIOME.MOUNTAIN]: [66, 70, 80],
};

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Smooth perceptual heatmap color (teal -> gold -> ember) for normalized t in [0, 1].
 */
function heatmapColor(t, alpha = 0.44) {
  const c = clamp(t, 0, 1);
  let r, g, b;
  if (c < 0.5) {
    const u = c * 2;
    r = Math.round(lerp(42, 238, u));
    g = Math.round(lerp(205, 186, u));
    b = Math.round(lerp(184, 74, u));
  } else {
    const u = (c - 0.5) * 2;
    r = Math.round(lerp(238, 226, u));
    g = Math.round(lerp(186, 74, u));
    b = Math.round(lerp(74, 62, u));
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Thermal color ramp for Annealed Best-First Search:
 *   T = 1.0 (Hot / Explore)  -> blazing ember orange (#ff6e3f)
 *   T = 0.5 (Warm / A*)      -> radiant brass gold   (#f8d26b)
 *   T = 0.0 (Cold / Exploit) -> crisp ice cyan       (#4be8ff)
 */
export function thermalRGB(T) {
  const c = clamp(T, 0, 1);
  let r, g, b;
  if (c >= 0.5) {
    const u = (c - 0.5) * 2;
    r = Math.round(lerp(248, 255, u));
    g = Math.round(lerp(210, 110, u));
    b = Math.round(lerp(107, 63, u));
  } else {
    const u = c * 2;
    r = Math.round(lerp(75, 248, u));
    g = Math.round(lerp(232, 210, u));
    b = Math.round(lerp(255, 107, u));
  }
  return [r, g, b];
}

/**
 * Opponent Neuromodulator color ramp:
 *   5-HT brake dominant (da < ser)  -> violet-indigo (#9f85ff)
 *   Balanced DA / 5-HT (da ~ ser)   -> brass gold    (#f8d26b)
 *   DA vigor dominant   (da > ser)  -> emerald-mint  (#58e3a1)
 */
export function neuromodRGB(da, ser) {
  const balance = clamp((da - ser + 0.7) / 1.4, 0, 1);
  let r, g, b;
  if (balance >= 0.5) {
    const u = (balance - 0.5) * 2;
    r = Math.round(lerp(248, 88, u));
    g = Math.round(lerp(210, 227, u));
    b = Math.round(lerp(107, 161, u));
  } else {
    const u = balance * 2;
    r = Math.round(lerp(159, 248, u));
    g = Math.round(lerp(133, 210, u));
    b = Math.round(lerp(255, 107, u));
  }
  return [r, g, b];
}

export class TerrainRenderer {
  constructor(canvas, { sharedTerrainSource = null, maxTileSize = 32, maxViewportFrac = 0.65 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.sharedTerrainSource = sharedTerrainSource;
    this.maxTileSize = maxTileSize;
    this.maxViewportFrac = maxViewportFrac;

    this.terrainCache = sharedTerrainSource ? null : document.createElement('canvas');
    this.terrainCtx = this.terrainCache ? this.terrainCache.getContext('2d') : null;

    this.fogCanvas = document.createElement('canvas');
    this.fogCtx = this.fogCanvas.getContext('2d');

    this.tileSize = 28;
    this.dpr = window.devicePixelRatio || 1;
    this.grid = null;
    this._terrainDirty = true;

    // Animated visual scout coordinates for smooth motion between adjacent steps
    this._scoutPos = null;
    this._scoutPosB = null;
    this._scoutAngle = 0;
    this._scoutAngleB = Math.PI;
    this._pulse = 0;
  }

  setGrid(grid) {
    this.grid = grid;
    this._terrainDirty = true;
    this._scoutPos = null;
    this._scoutPosB = null;
    this.resize();
  }

  markTerrainDirty() {
    this._terrainDirty = true;
  }

  ensureTerrainBuilt() {
    if (!this.grid) return;
    if (this.sharedTerrainSource) {
      this.sharedTerrainSource.ensureTerrainBuilt();
      this._terrainDirty = false;
      return;
    }
    if (this._terrainDirty) {
      this._rebuildTerrainCache();
    }
  }

  getTerrainBitmap() {
    if (this.sharedTerrainSource) {
      return this.sharedTerrainSource.getTerrainBitmap();
    }
    this.ensureTerrainBuilt();
    return this.terrainCache;
  }

  resize() {
    if (!this.grid) return;
    const parent = this.canvas.parentElement;
    const availW = parent ? Math.max(180, parent.clientWidth - 10) : 896;
    const tileW = Math.max(7, Math.floor(availW / this.grid.cols));
    const maxTileH = Math.max(7, Math.floor((window.innerHeight * this.maxViewportFrac) / this.grid.rows));
    this.tileSize = Math.min(this.maxTileSize, tileW, maxTileH);

    const cssW = this.grid.cols * this.tileSize;
    const cssH = this.grid.rows * this.tileSize;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.tileSize <= 13 ? 1.5 : 2);

    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);

    if (this.terrainCache) {
      this.terrainCache.width = this.canvas.width;
      this.terrainCache.height = this.canvas.height;
    }

    // Soft fog buffer scaled cleanly to card size
    const fogScale = this.tileSize <= 14 ? 5 : 8;
    this.fogCanvas.width = this.grid.cols * fogScale;
    this.fogCanvas.height = this.grid.rows * fogScale;

    this._terrainDirty = true;
  }

  /**
   * Convert pointer client coordinates to grid tile { x, y, idx } or null.
   */
  clientToTile(clientX, clientY) {
    if (!this.grid) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const rx = (clientX - rect.left) / rect.width;
    const ry = (clientY - rect.top) / rect.height;
    const x = Math.floor(rx * this.grid.cols);
    const y = Math.floor(ry * this.grid.rows);
    if (!this.grid.inBounds(x, y)) return null;
    return { x, y, idx: this.grid.index(x, y) };
  }

  /**
   * Builds the high-DPI continuous-feeling procedural Warcraft/AoE terrain cache.
   */
  _rebuildTerrainCache() {
    if (!this.grid) return;
    const { grid, tileSize, dpr } = this;
    const { cols, rows, cells, seed } = grid;
    const ctx = this.terrainCtx;
    const cssW = cols * tileSize;
    const cssH = rows * tileSize;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Continuous organic ground raster via bilinearly blended biome colors + fractal noise
    const sampleScale = 6;
    const sw = cols * sampleScale;
    const sh = rows * sampleScale;
    const small = document.createElement('canvas');
    small.width = sw;
    small.height = sh;
    const sctx = small.getContext('2d');
    const img = sctx.createImageData(sw, sh);
    const data = img.data;

    for (let py = 0; py < sh; py++) {
      const gy = (py + 0.5) / sampleScale - 0.5;
      const y0 = clamp(Math.floor(gy), 0, rows - 1);
      const y1 = clamp(y0 + 1, 0, rows - 1);
      const fy = clamp(gy - y0, 0, 1);

      for (let px = 0; px < sw; px++) {
        const gx = (px + 0.5) / sampleScale - 0.5;
        const x0 = clamp(Math.floor(gx), 0, cols - 1);
        const x1 = clamp(x0 + 1, 0, cols - 1);
        const fx = clamp(gx - x0, 0, 1);

        // Organic wobble for biome edges (keeps mountain silhouettes crisp!)
        const wobbleX = (fbm2D(gx * 0.65, gy * 0.65, seed + 17, 2) - 0.5) * 0.42;
        const wobbleY = (fbm2D(gx * 0.65 + 9.2, gy * 0.65 + 4.1, seed + 31, 2) - 0.5) * 0.42;
        const wx = clamp(fx + wobbleX, 0, 1);
        const wy = clamp(fy + wobbleY, 0, 1);

        const c00 = BIOME_RGB[cells[y0 * cols + x0]];
        const c10 = BIOME_RGB[cells[y0 * cols + x1]];
        const c01 = BIOME_RGB[cells[y1 * cols + x0]];
        const c11 = BIOME_RGB[cells[y1 * cols + x1]];

        const w00 = (1 - wx) * (1 - wy);
        const w10 = wx * (1 - wy);
        const w01 = (1 - wx) * wy;
        const w11 = wx * wy;

        // Subtle continuous elevation shading + contour bands
        const elev = fbm2D(gx * 0.28, gy * 0.28, seed + 71, 3);
        const micro = (fbm2D(gx * 1.4, gy * 1.4, seed + 113, 2) - 0.5) * 18;
        const contour = Math.abs(((elev * 7) % 1) - 0.5) < 0.035 ? -10 : 0;
        const shade = (elev - 0.5) * 24 + micro + contour;

        let r = c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11 + shade;
        let g = c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11 + shade;
        let b = c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11 + shade * 0.85;

        // Crisp mountain wall anchoring so impassable boundaries stay unmistakable
        const centerBiome = cells[Math.floor(py / sampleScale) * cols + Math.floor(px / sampleScale)];
        if (centerBiome === BIOME.MOUNTAIN) {
          const ridge = fbm2D(gx * 0.9, gy * 0.9, seed + 211, 3);
          const slope = (fbm2D(gx * 0.9 + 0.3, gy * 0.9 + 0.3, seed + 211, 2) - ridge) * 110;
          r = 56 + ridge * 38 + slope;
          g = 60 + ridge * 36 + slope;
          b = 70 + ridge * 36 + slope;
        } else if (centerBiome === BIOME.SWAMP) {
          const pool = fbm2D(gx * 1.1, gy * 1.1, seed + 313, 2);
          if (pool > 0.56) {
            r = lerp(r, 25, 0.55);
            g = lerp(g, 58, 0.55);
            b = lerp(b, 60, 0.55);
          }
        }

        const off = (py * sw + px) * 4;
        data[off] = clamp(Math.round(r), 0, 255);
        data[off + 1] = clamp(Math.round(g), 0, 255);
        data[off + 2] = clamp(Math.round(b), 0, 255);
        data[off + 3] = 255;
      }
    }
    sctx.putImageData(img, 0, 0);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, cssW, cssH);

    // 2. Smooth connected Trade Roads (Warcraft / AoE style dirt-cobble ribbons)
    this._drawRoads(ctx, grid, tileSize);

    // 3. Biome micro-details: swamp ripples, hill contours, pine trees, mountain ridges
    this._drawBiomeDetails(ctx, grid, tileSize);

    // Subtle cartographer edge vignette on the terrain itself
    const vig = ctx.createRadialGradient(
      cssW * 0.5,
      cssH * 0.5,
      Math.min(cssW, cssH) * 0.32,
      cssW * 0.5,
      cssH * 0.5,
      Math.max(cssW, cssH) * 0.72,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(5,8,12,0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, cssW, cssH);

    ctx.restore();
    this._terrainDirty = false;
  }

  _drawRoads(ctx, grid, ts) {
    const { cols, rows, cells } = grid;
    const isRoad = (x, y) => x >= 0 && x < cols && y >= 0 && y < rows && cells[y * cols + x] === BIOME.ROAD;

    // Collect clean road segments and smooth diagonal staircase bends (no hollow truss triangles!)
    const segments = [];
    const triangles = [];
    const isolated = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        if (!isRoad(x, y)) continue;
        const cx = (x + 0.5) * ts;
        const cy = (y + 0.5) * ts;
        let hasLink = false;

        // Orthogonal links (right & down)
        if (isRoad(x + 1, y)) {
          segments.push([cx, cy, cx + ts, cy]);
          hasLink = true;
        }
        if (isRoad(x, y + 1)) {
          segments.push([cx, cy, cx, cy + ts]);
          hasLink = true;
        }

        // Smooth 2x2 L-corners & purely diagonal links
        const r = isRoad(x + 1, y);
        const d = isRoad(x, y + 1);
        const rd = isRoad(x + 1, y + 1);
        const ld = isRoad(x - 1, y + 1);
        const l = isRoad(x - 1, y);

        if (rd && cells[y * cols + (x + 1)] !== BIOME.MOUNTAIN && cells[(y + 1) * cols + x] !== BIOME.MOUNTAIN) {
          if (r || d) {
            // Fill smooth corner triangle so staircase roads become wide organic diagonal avenues
            const midX = r ? cx + ts : cx;
            const midY = r ? cy : cy + ts;
            triangles.push([cx, cy, midX, midY, cx + ts, cy + ts]);
          } else {
            segments.push([cx, cy, cx + ts, cy + ts]);
          }
          hasLink = true;
        }
        if (ld && cells[y * cols + (x - 1)] !== BIOME.MOUNTAIN && cells[(y + 1) * cols + x] !== BIOME.MOUNTAIN) {
          if (l || d) {
            const midX = l ? cx - ts : cx;
            const midY = l ? cy : cy + ts;
            triangles.push([cx, cy, midX, midY, cx - ts, cy + ts]);
          } else {
            segments.push([cx, cy, cx - ts, cy + ts]);
          }
          hasLink = true;
        }

        if (!hasLink && !l && !isRoad(x, y - 1)) {
          isolated.push([cx, cy]);
        }
      }
    }

    const paintLayer = (width, color, fillTriangles = true) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (fillTriangles) {
        for (let i = 0; i < triangles.length; i++) {
          const [x1, y1, x2, y2, x3, y3] = triangles[i];
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x3, y3);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.beginPath();
      for (let i = 0; i < segments.length; i++) {
        const [x1, y1, x2, y2] = segments[i];
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();

      for (let i = 0; i < isolated.length; i++) {
        ctx.beginPath();
        ctx.arc(isolated[i][0], isolated[i][1], width * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    paintLayer(ts * 0.62, 'rgba(78, 62, 40, 0.6)', true);
    paintLayer(ts * 0.46, '#c7ab7c', true);
    paintLayer(ts * 0.24, 'rgba(232, 214, 176, 0.5)', true);
  }

  _drawBiomeDetails(ctx, grid, ts) {
    const { cols, rows, cells, seed } = grid;

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const biome = cells[y * cols + x];
        const cx = (x + 0.5) * ts;
        const cy = (y + 0.5) * ts;
        const r1 = hash2D(x, y, seed + 401);
        const r2 = hash2D(x, y, seed + 503);
        const r3 = hash2D(x, y, seed + 919);

        if (biome === BIOME.FOREST) {
          // 3-4 organic top-down pine canopies with subtle drop shadows
          const treeCount = r3 > 0.45 ? 4 : 3;
          for (let t = 0; t < treeCount; t++) {
            const ox = (hash2D(x * 5 + t, y, seed + 601) - 0.5) * ts * 0.78;
            const oy = (hash2D(x, y * 5 + t, seed + 701) - 0.5) * ts * 0.78;
            const tr = ts * (0.19 + hash2D(x + t * 2, y + t, seed + 809) * 0.13);

            ctx.fillStyle = 'rgba(8, 20, 12, 0.36)';
            ctx.beginPath();
            ctx.arc(cx + ox + 1.5, cy + oy + 2.0, tr, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = t % 2 === 0 ? '#244b30' : '#2d5c39';
            ctx.beginPath();
            ctx.arc(cx + ox, cy + oy, tr, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = 'rgba(130, 182, 112, 0.34)';
            ctx.beginPath();
            ctx.arc(cx + ox - tr * 0.25, cy + oy - tr * 0.25, tr * 0.46, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (biome === BIOME.SWAMP) {
          // Irregular scattered bog pools (not one uniform dot per tile)
          if (r3 > 0.34) {
            const ox = (r1 - 0.5) * ts * 0.55;
            const oy = (r2 - 0.5) * ts * 0.55;
            const rx = ts * (0.22 + r3 * 0.24);
            const ry = ts * (0.12 + r1 * 0.14);
            ctx.fillStyle = 'rgba(18, 42, 45, 0.54)';
            ctx.beginPath();
            ctx.ellipse(cx + ox, cy + oy, rx, ry, (r2 - 0.5) * 1.1, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = 'rgba(116, 178, 166, 0.25)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.ellipse(cx + ox, cy + oy, rx * 0.78, ry * 0.7, (r2 - 0.5) * 1.1, 0.15, Math.PI - 0.15);
            ctx.stroke();
          }
        } else if (biome === BIOME.HILLS) {
          if (r3 > 0.38) {
            const ox = (r1 - 0.5) * ts * 0.3;
            const oy = (r2 - 0.5) * ts * 0.3;
            ctx.strokeStyle = 'rgba(222, 206, 158, 0.24)';
            ctx.lineWidth = 1.15;
            ctx.beginPath();
            ctx.arc(cx + ox, cy + oy + ts * 0.15, ts * (0.24 + r1 * 0.16), Math.PI * 1.15, Math.PI * 1.85);
            ctx.stroke();
          }
        } else if (biome === BIOME.MOUNTAIN) {
          // Layered organic alpine peaks varying in height, width, and overlap
          const peaks = r3 > 0.52 ? 2 : 1;
          for (let p = 0; p < peaks; p++) {
            const pr1 = hash2D(x * 3 + p, y, seed + 419);
            const pr2 = hash2D(x, y * 3 + p, seed + 521);
            const px = cx + (pr1 - 0.5) * ts * 0.45;
            const py = cy - ts * (0.22 + pr2 * 0.28);
            const halfW = ts * (0.42 + pr1 * 0.22);
            const baseY = cy + ts * (0.34 + (p * 0.08));

            ctx.fillStyle = '#2a2e38';
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + halfW, baseY);
            ctx.lineTo(px + ts * 0.04, baseY + ts * 0.05);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = p === 0 ? '#5b6270' : '#4b515e';
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px + ts * 0.04, baseY + ts * 0.05);
            ctx.lineTo(px - halfW, baseY);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(210, 219, 234, 0.36)';
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - halfW * 0.34, py + (baseY - py) * 0.34);
            ctx.lineTo(px + halfW * 0.16, py + (baseY - py) * 0.28);
            ctx.closePath();
            ctx.fill();
          }
        }
      }
    }
  }

  /**
   * Renders one complete frame of the world, fog of war, explorer, overlays, and path.
   */
  render({
    replayer,
    result,
    fogOfWar = true,
    showGrid = false,
    showGoalPin = false,
    heatmap = 'off',
    usesHeuristic = false,
    hoveredIdx = -1,
    dt = 0.016,
  }) {
    if (!this.grid) return;
    const terrainBitmap = this.getTerrainBitmap();

    this._pulse += dt * 3.2;

    const { ctx, grid, tileSize: ts, dpr } = this;
    const { cols, rows } = grid;
    const cssW = cols * ts;
    const cssH = rows * ts;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Base procedural terrain (shared bitmap in multi-racer arena!)
    ctx.drawImage(terrainBitmap, 0, 0, cssW, cssH);

    // 2. Optional subtle tile grid lines
    if (showGrid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let x = 1; x < cols; x++) {
        ctx.moveTo(x * ts, 0);
        ctx.lineTo(x * ts, cssH);
      }
      for (let y = 1; y < rows; y++) {
        ctx.moveTo(0, y * ts);
        ctx.lineTo(cssW, y * ts);
      }
      ctx.stroke();
    }

    const cellState = replayer ? replayer.cellState : null;
    const activeCell = replayer ? replayer.activeCell : grid.start;
    const activeCellB = replayer ? replayer.activeCellB : -1;
    const activePath = replayer ? replayer.activePath : null;
    const atFinalStep = Boolean(
      replayer && result && result.found && replayer.currentStep >= replayer.totalSteps - 1,
    );

    // 3. Optional f / g / h heatmap overlay on discovered tiles
    if (replayer && heatmap !== 'off') {
      this._drawHeatmap(ctx, grid, replayer, heatmap, ts);
    }

    // 4. Subtle Frontier & Explored accents beneath fog (keeps terrain readable!)
    const m = replayer ? replayer.metrics : null;
    const accentRGB =
      m && typeof m.temperature === 'number'
        ? thermalRGB(m.temperature)
        : m && typeof m.da === 'number' && typeof m.ser === 'number'
          ? neuromodRGB(m.da, m.ser)
          : null;

    if (cellState) {
      this._drawFrontierHighlights(ctx, grid, cellState, ts, accentRGB);
    }

    // 5. Warcraft / AoE Soft Fog of War layer!
    if (fogOfWar) {
      this._drawFogOfWar(ctx, grid, cellState, activeCell, activeCellB, cssW, cssH, atFinalStep, result);
    }

    // 6. Active recursion branch ribbon (for DFS / DLS / IDS / IDA* / RBFS)
    if (activePath && activePath.length > 1 && !atFinalStep) {
      this._drawSmoothPath(ctx, grid, activePath, ts, {
        color: 'rgba(246, 198, 92, 0.85)',
        glow: 'rgba(246, 198, 92, 0.35)',
        width: Math.max(2, ts * 0.12),
        dashed: true,
      });
    }

    // 7. Final discovered solution route!
    if (atFinalStep && result.path && result.path.length > 1) {
      this._drawSmoothPath(ctx, grid, result.path, ts, {
        color: '#f8d26b',
        glow: 'rgba(248, 210, 107, 0.55)',
        width: Math.max(3, ts * 0.17),
        dashed: false,
      });
    }

    // 8. Camp (Start) & Citadel (Goal) markers
    this._drawCampMarker(ctx, grid, ts);
    const goalRevealed =
      !fogOfWar ||
      showGoalPin ||
      atFinalStep ||
      (cellState && cellState[grid.goal] !== CELL_STATE.UNEXPLORED);
    this._drawCitadelMarker(ctx, grid, ts, {
      revealed: goalRevealed,
      beaconHint: usesHeuristic && fogOfWar && !goalRevealed,
      celebrating: atFinalStep,
    });

    // 9. Animated Explorer Scout(s)
    if (activeCell >= 0) {
      this._drawExplorer(ctx, grid, activeCell, ts, {
        isSecondary: false,
        usesHeuristic,
        targetIdx: grid.goal,
        accentRGB,
      });
    }
    if (activeCellB >= 0) {
      this._drawExplorer(ctx, grid, activeCellB, ts, {
        isSecondary: true,
        usesHeuristic: false,
        targetIdx: grid.start,
        accentRGB: null,
      });
    }

    // 10. Hovered tile inspection reticle
    if (hoveredIdx >= 0 && hoveredIdx < grid.size) {
      const { x, y } = grid.coords(hoveredIdx);
      ctx.strokeStyle = 'rgba(245, 211, 128, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(x * ts + 1, y * ts + 1, ts - 2, ts - 2);
    }

    ctx.restore();
  }

  _drawHeatmap(ctx, grid, replayer, mode, ts) {
    const arr = mode === 'g' ? replayer.cellG : mode === 'h' ? replayer.cellH : replayer.cellF;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < grid.size; i++) {
      const st = replayer.cellState[i];
      if (st === CELL_STATE.UNEXPLORED) continue;
      const v = arr[i];
      if (!Number.isFinite(v)) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const span = max > min ? max - min : 1;
    const { cols } = grid;

    for (let i = 0; i < grid.size; i++) {
      const st = replayer.cellState[i];
      if (st === CELL_STATE.UNEXPLORED) continue;
      const v = arr[i];
      if (!Number.isFinite(v)) continue;
      const t = (v - min) / span;
      const x = i % cols;
      const y = (i - x) / cols;
      ctx.fillStyle = heatmapColor(t, 0.42);
      ctx.fillRect(x * ts, y * ts, ts, ts);
    }
  }

  _drawFrontierHighlights(ctx, grid, cellState, ts, accentRGB = null) {
    const { cols } = grid;
    const pulseAlpha = 0.58 + Math.sin(this._pulse) * 0.18;
    const thermal = accentRGB;

    for (let i = 0; i < grid.size; i++) {
      const st = cellState[i];
      if (st !== CELL_STATE.FRONTIER && st !== CELL_STATE.FRONTIER_B) continue;
      const x = i % cols;
      const y = (i - x) / cols;
      const cx = (x + 0.5) * ts;
      const cy = (y + 0.5) * ts;

      const isB = st === CELL_STATE.FRONTIER_B;
      // Soft glowing scout flare on active frontier tiles
      const grad = ctx.createRadialGradient(cx, cy, ts * 0.08, cx, cy, ts * 0.62);
      if (isB) {
        grad.addColorStop(0, `rgba(244, 114, 134, ${pulseAlpha * 0.72})`);
        grad.addColorStop(1, 'rgba(244, 114, 134, 0)');
      } else if (thermal) {
        grad.addColorStop(0, `rgba(${thermal[0]}, ${thermal[1]}, ${thermal[2]}, ${pulseAlpha * 0.72})`);
        grad.addColorStop(1, `rgba(${thermal[0]}, ${thermal[1]}, ${thermal[2]}, 0)`);
      } else {
        grad.addColorStop(0, `rgba(64, 224, 200, ${pulseAlpha * 0.68})`);
        grad.addColorStop(1, 'rgba(64, 224, 200, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.62, 0, Math.PI * 2);
      ctx.fill();

      // Crisp inner frontier pip
      ctx.fillStyle = isB
        ? 'rgba(255, 168, 180, 0.92)'
        : thermal
          ? `rgba(${Math.min(255, thermal[0] + 40)}, ${Math.min(255, thermal[1] + 40)}, ${Math.min(255, thermal[2] + 40)}, 0.94)`
          : 'rgba(130, 248, 228, 0.92)';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, ts * 0.11), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Renders Warcraft / Age of Empires style soft-feathered Fog of War:
   *  - UNEXPLORED: pitch obsidian black (0.985 opacity)
   *  - FORGOTTEN  : deep twilight veil (0.80 opacity - memory reclaimed!)
   *  - EXPLORED   : classic RTS shroud (0.44 opacity - remembered terrain)
   *  - FRONTIER   : clear warm visibility (0.0 opacity - active in memory)
   *  - EXPLORER   : radiant lantern clearing around current scout position
   */
  _drawFogOfWar(ctx, grid, cellState, activeCell, activeCellB, cssW, cssH, atFinalStep, result) {
    const fctx = this.fogCtx;
    const fw = this.fogCanvas.width;
    const fh = this.fogCanvas.height;
    const scale = fw / grid.cols; // 8px per tile

    fctx.save();
    fctx.globalCompositeOperation = 'source-over';
    fctx.clearRect(0, 0, fw, fh);
    fctx.fillStyle = 'rgba(5, 7, 11, 0.985)';
    fctx.fillRect(0, 0, fw, fh);

    const punch = (gx, gy, radiusTiles, strength) => {
      const cx = (gx + 0.5) * scale;
      const cy = (gy + 0.5) * scale;
      const r = radiusTiles * scale;
      const g = fctx.createRadialGradient(cx, cy, r * 0.28, cx, cy, r);
      g.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
      g.addColorStop(0.65, `rgba(0, 0, 0, ${strength * 0.72})`);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      fctx.fillStyle = g;
      fctx.beginPath();
      fctx.arc(cx, cy, r, 0, Math.PI * 2);
      fctx.fill();
    };

    fctx.globalCompositeOperation = 'destination-out';

    // Always softly reveal Camp at start
    const sc = grid.coords(grid.start);
    punch(sc.x, sc.y, 1.55, 0.92);

    if (cellState) {
      const { cols } = grid;
      // Pass 1: Forgotten tiles (deep dark veil - barely visible silhouette)
      for (let i = 0; i < grid.size; i++) {
        if (cellState[i] !== CELL_STATE.FORGOTTEN) continue;
        punch(i % cols, (i - (i % cols)) / cols, 1.15, 0.24);
      }
      // Pass 2: Explored tiles (classic RTS grey-shroud)
      for (let i = 0; i < grid.size; i++) {
        const st = cellState[i];
        if (st !== CELL_STATE.EXPLORED && st !== CELL_STATE.EXPLORED_B) continue;
        punch(i % cols, (i - (i % cols)) / cols, 1.32, 0.56);
      }
      // Pass 3: Frontier tiles (brightly lit open set!)
      for (let i = 0; i < grid.size; i++) {
        const st = cellState[i];
        if (st !== CELL_STATE.FRONTIER && st !== CELL_STATE.FRONTIER_B) continue;
        punch(i % cols, (i - (i % cols)) / cols, 1.48, 0.96);
      }
    }

    // Pass 4: Lantern halos around live explorers
    if (activeCell >= 0) {
      const a = grid.coords(activeCell);
      punch(a.x, a.y, 2.2, 1.0);
    }
    if (activeCellB >= 0) {
      const b = grid.coords(activeCellB);
      punch(b.x, b.y, 2.2, 1.0);
    }

    // Pass 5: When solution is complete, illuminate the entire golden path cleanly
    if (atFinalStep && result && result.path) {
      for (let i = 0; i < result.path.length; i++) {
        const p = grid.coords(result.path[i]);
        punch(p.x, p.y, 1.85, 0.95);
      }
    }

    fctx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, 0, 0, cssW, cssH);
    ctx.restore();
  }

  _drawSmoothPath(ctx, grid, path, ts, { color, glow, width, dashed }) {
    if (path.length < 2) return;
    const pts = path.map((idx) => {
      const { x, y } = grid.coords(idx);
      return { x: (x + 0.5) * ts, y: (y + 0.5) * ts };
    });

    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) * 0.5;
          const my = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
      }
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer glow
    ctx.strokeStyle = glow;
    ctx.lineWidth = width * 2.5;
    trace();
    ctx.stroke();

    // Core route stroke
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dashed) {
      ctx.setLineDash([ts * 0.25, ts * 0.18]);
      ctx.lineDashOffset = -this._pulse * 4;
    }
    trace();
    ctx.stroke();
    ctx.restore();
  }

  _drawCampMarker(ctx, grid, ts) {
    const { x, y } = grid.coords(grid.start);
    const cx = (x + 0.5) * ts;
    const cy = (y + 0.5) * ts;
    const r = ts * 0.38;

    ctx.save();
    // Warm campfire halo
    const g = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, ts * 0.85);
    g.addColorStop(0, 'rgba(248, 198, 92, 0.45)');
    g.addColorStop(1, 'rgba(248, 198, 92, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, ts * 0.85, 0, Math.PI * 2);
    ctx.fill();

    // Shield medallion
    ctx.fillStyle = '#1b2430';
    ctx.strokeStyle = '#e7b854';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f8d780';
    ctx.font = `700 ${Math.max(10, Math.round(ts * 0.42))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('S', cx, cy + 0.5);
    ctx.restore();
  }

  _drawCitadelMarker(ctx, grid, ts, { revealed, beaconHint, celebrating }) {
    const { x, y } = grid.coords(grid.goal);
    const cx = (x + 0.5) * ts;
    const cy = (y + 0.5) * ts;

    if (!revealed && !beaconHint) return;

    ctx.save();
    if (beaconHint && !revealed) {
      // Informed search compass beacon faintly pulsing through dark fog
      const pulse = 0.55 + Math.sin(this._pulse * 1.4) * 0.35;
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.95);
      g.addColorStop(0, `rgba(248, 206, 102, ${0.55 * pulse})`);
      g.addColorStop(0.5, `rgba(248, 206, 102, ${0.18 * pulse})`);
      g.addColorStop(1, 'rgba(248, 206, 102, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.95, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(248, 206, 102, ${0.6 * pulse})`;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const r = ts * 0.41;
    const glowR = celebrating ? ts * (1.2 + Math.sin(this._pulse * 2) * 0.2) : ts * 0.95;
    const g = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, glowR);
    g.addColorStop(0, celebrating ? 'rgba(255, 224, 128, 0.78)' : 'rgba(245, 114, 122, 0.5)');
    g.addColorStop(1, 'rgba(245, 114, 122, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Diamond Citadel crest
    ctx.fillStyle = celebrating ? '#342411' : '#2a161c';
    ctx.strokeStyle = celebrating ? '#ffe082' : '#f2727d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 1.15);
    ctx.lineTo(cx + r * 1.05, cy);
    ctx.lineTo(cx, cy + r * 1.15);
    ctx.lineTo(cx - r * 1.05, cy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = celebrating ? '#ffea9f' : '#ffb4bc';
    ctx.font = `700 ${Math.max(10, Math.round(ts * 0.4))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('G', cx, cy + 0.5);
    ctx.restore();
  }

  _drawExplorer(ctx, grid, cellIdx, ts, { isSecondary, usesHeuristic, targetIdx, accentRGB = null }) {
    const { x, y } = grid.coords(cellIdx);
    const tx = (x + 0.5) * ts;
    const ty = (y + 0.5) * ts;

    let pos = isSecondary ? this._scoutPosB : this._scoutPos;
    if (!pos) {
      pos = { x: tx, y: ty };
    } else {
      const dx = tx - pos.x;
      const dy = ty - pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist > ts * 4) {
        // Long jump (e.g. best-first popping a distant frontier branch): snap smoothly
        pos.x = tx;
        pos.y = ty;
      } else {
        pos.x += dx * 0.45;
        pos.y += dy * 0.45;
      }
      if (dist > 0.5) {
        const ang = Math.atan2(dy, dx);
        if (isSecondary) this._scoutAngleB = ang;
        else this._scoutAngle = ang;
      }
    }

    if (isSecondary) this._scoutPosB = pos;
    else this._scoutPos = pos;

    const cx = pos.x;
    const cy = pos.y;
    const r = ts * 0.34;

    let primaryColor = isSecondary ? '#f47286' : '#f8d068';
    let glowColor = isSecondary ? 'rgba(244, 114, 134, 0.52)' : 'rgba(255, 208, 96, 0.58)';
    if (!isSecondary && accentRGB) {
      const [tr, tg, tb] = accentRGB;
      primaryColor = `rgb(${tr}, ${tg}, ${tb})`;
      glowColor = `rgba(${tr}, ${tg}, ${tb}, 0.65)`;
    }

    ctx.save();
    // Warm torchlight aura
    const aura = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, ts * 1.15);
    aura.addColorStop(0, glowColor);
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, ts * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // Informed heuristic compass needle pointing toward the Citadel
    if (usesHeuristic && targetIdx >= 0) {
      const tc = grid.coords(targetIdx);
      const bearing = Math.atan2((tc.y + 0.5) * ts - cy, (tc.x + 0.5) * ts - cx);
      const needleR = ts * 0.62;
      ctx.strokeStyle = 'rgba(248, 210, 107, 0.5)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(cx, cy, needleR, 0, Math.PI * 2);
      ctx.stroke();

      const nx = cx + Math.cos(bearing) * (needleR + 4);
      const ny = cy + Math.sin(bearing) * (needleR + 4);
      ctx.fillStyle = '#f8d26b';
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(cx + Math.cos(bearing + 0.35) * (needleR - 2), cy + Math.sin(bearing + 0.35) * (needleR - 2));
      ctx.lineTo(cx + Math.cos(bearing - 0.35) * (needleR - 2), cy + Math.sin(bearing - 0.35) * (needleR - 2));
      ctx.closePath();
      ctx.fill();
    }

    // Scout body (crisp glowing lantern token)
    ctx.fillStyle = '#121821';
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Directional scout chevron
    const angle = isSecondary ? this._scoutAngleB : this._scoutAngle;
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = primaryColor;
    ctx.beginPath();
    ctx.moveTo(r * 0.62, 0);
    ctx.lineTo(-r * 0.42, -r * 0.46);
    ctx.lineTo(-r * 0.16, 0);
    ctx.lineTo(-r * 0.42, r * 0.46);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }
}
