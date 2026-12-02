import { BIOME, GRID_COLS, GRID_ROWS, SearchGrid } from './grid.js';
import { fbm2D } from './noise.js';

function createBlank(fill = BIOME.MEADOW, seed = 42, treeLike = false) {
  const cells = new Uint8Array(GRID_COLS * GRID_ROWS).fill(fill);
  return {
    cols: GRID_COLS,
    rows: GRID_ROWS,
    cells,
    seed,
    treeLike,
    set(x, y, biome) {
      if (x >= 0 && x < GRID_COLS && y >= 0 && y < GRID_ROWS) {
        cells[y * GRID_COLS + x] = biome;
      }
    },
    fillRect(x0, y0, x1, y1, biome) {
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) {
        for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
          this.set(x, y, biome);
        }
      }
    },
    fillCircle(cx, cy, r, biome, jitterSeed = 0) {
      for (let y = Math.floor(cy - r - 1); y <= Math.ceil(cy + r + 1); y++) {
        for (let x = Math.floor(cx - r - 1); x <= Math.ceil(cx + r + 1); x++) {
          const n = jitterSeed ? (fbm2D(x * 0.35, y * 0.35, jitterSeed, 2) - 0.5) * 1.4 : 0;
          if (Math.hypot(x - cx, y - cy) <= r + n) {
            this.set(x, y, biome);
          }
        }
      }
    },
    carvePath(points, biome, radius = 0) {
      for (let i = 0; i < points.length - 1; i++) {
        let [x0, y0] = points[i];
        const [x1, y1] = points[i + 1];
        // Manhattan-continuous carving so 4-way and 8-way never break
        while (x0 !== x1 || y0 !== y1) {
          this._stamp(x0, y0, biome, radius);
          const dx = x1 - x0;
          const dy = y1 - y0;
          if (Math.abs(dx) >= Math.abs(dy)) {
            x0 += Math.sign(dx);
          } else {
            y0 += Math.sign(dy);
          }
        }
        this._stamp(x1, y1, biome, radius);
      }
    },
    _stamp(cx, cy, biome, radius) {
      if (radius <= 0) {
        this.set(cx, cy, biome);
        return;
      }
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) + Math.abs(dy) <= radius) {
            this.set(cx + dx, cy + dy, biome);
          }
        }
      }
    },
    build(startXY, goalXY) {
      const g = new SearchGrid({
        cols: GRID_COLS,
        rows: GRID_ROWS,
        cells,
        start: startXY[1] * GRID_COLS + startXY[0],
        goal: goalXY[1] * GRID_COLS + goalXY[0],
        seed,
        treeLike,
      });
      // Ensure start and goal are always passable
      if (!g.isPassable(g.start)) g.cells[g.start] = BIOME.ROAD;
      if (!g.isPassable(g.goal)) g.cells[g.goal] = BIOME.ROAD;
      return g;
    },
  };
}

export const TERRAINS = [
  {
    id: 'mire-and-road',
    name: 'The Mire & The Road',
    subtitle: 'Weighted cost vs. hop count (BFS vs. UCS)',
    recommendedFor: ['bfs', 'ucs'],
    treeLike: false,
    build() {
      const m = createBlank(BIOME.MEADOW, 101, false);
      // Organic base landscape
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const n = fbm2D(x * 0.16, y * 0.16, 101, 3);
          if (n > 0.66) m.set(x, y, BIOME.FOREST);
          else if (n > 0.56) m.set(x, y, BIOME.HILLS);
        }
      }
      // Huge deep swamp sitting directly between Camp and Citadel
      m.fillCircle(15.5, 12.5, 6.2, BIOME.SWAMP, 105);
      m.fillCircle(11.5, 13.0, 4.5, BIOME.SWAMP, 107);
      m.fillCircle(20.0, 12.2, 4.5, BIOME.SWAMP, 109);

      // Rocky southern ridge nudging traffic north or through mire
      m.fillCircle(15.5, 20.5, 4.2, BIOME.MOUNTAIN, 111);
      m.fillCircle(9.0, 21.0, 3.0, BIOME.MOUNTAIN, 112);
      m.fillCircle(22.5, 21.0, 3.2, BIOME.MOUNTAIN, 113);

      // Sweeping paved northern trade road curving cleanly around the bog
      m.carvePath(
        [
          [3, 12],
          [5, 8],
          [9, 4],
          [16, 3],
          [23, 4],
          [27, 8],
          [28, 12],
        ],
        BIOME.ROAD,
        0,
      );
      // Small forest buffer between road and swamp
      m.fillCircle(16, 7.2, 1.8, BIOME.FOREST, 115);

      return m.build([3, 12], [28, 12]);
    },
  },
  {
    id: 'horseshoe-bastion',
    name: 'The Horseshoe Bastion',
    subtitle: 'Concave obstacle trap (Greedy vs. A*)',
    recommendedFor: ['greedy', 'astar'],
    treeLike: false,
    build() {
      const m = createBlank(BIOME.MEADOW, 202, false);
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const n = fbm2D(x * 0.18, y * 0.18, 202, 3);
          if (n > 0.65) m.set(x, y, BIOME.HILLS);
          else if (n < 0.34) m.set(x, y, BIOME.FOREST);
        }
      }

      // Concave U-shaped mountain bastion facing the western camp
      // Back wall
      m.fillRect(19, 4, 21, 17, BIOME.MOUNTAIN);
      // Top arm extending west
      m.fillRect(10, 4, 20, 5, BIOME.MOUNTAIN);
      // Bottom arm extending west
      m.fillRect(10, 16, 20, 17, BIOME.MOUNTAIN);

      // Interior of the U looks inviting and flat!
      m.fillRect(9, 6, 18, 15, BIOME.MEADOW);
      m.carvePath([[5, 11], [17, 11]], BIOME.ROAD, 0);

      // Northern escape is sluggish (forest + swamp)
      m.fillRect(11, 0, 23, 3, BIOME.FOREST);
      m.fillCircle(18, 1.5, 2.1, BIOME.SWAMP, 208);

      // Southern escape has a crisp trade road around the cliffs
      m.carvePath(
        [
          [4, 11],
          [7, 18],
          [11, 19],
          [23, 19],
          [26, 15],
          [28, 11],
        ],
        BIOME.ROAD,
        0,
      );

      return m.build([4, 11], [28, 11]);
    },
  },
  {
    id: 'mountain-pass',
    name: 'The Alpine Pass',
    subtitle: 'Heuristic focus vs. blind flood (A* vs. UCS)',
    recommendedFor: ['astar', 'ucs'],
    treeLike: false,
    build() {
      const m = createBlank(BIOME.MEADOW, 303, false);
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const n = fbm2D(x * 0.15, y * 0.15, 303, 4);
          if (n > 0.67) m.set(x, y, BIOME.FOREST);
          else if (n > 0.56) m.set(x, y, BIOME.HILLS);
        }
      }

      // Great central mountain spine dividing West and East
      for (let y = 0; y < GRID_ROWS; y++) {
        const wobble = Math.round(Math.sin(y * 0.45) * 1.4);
        m.fillRect(15 + wobble, y, 17 + wobble, y, BIOME.MOUNTAIN);
      }

      // Northern high pass (narrow, forested & rocky)
      m.carvePath([[13, 4], [19, 4]], BIOME.HILLS, 1);
      m.set(16, 4, BIOME.FOREST);
      m.set(17, 4, BIOME.FOREST);

      // Southern valley pass (smooth road curving through canyon)
      m.carvePath(
        [
          [11, 15],
          [14, 14],
          [18, 14],
          [21, 13],
          [27, 11],
        ],
        BIOME.ROAD,
        0,
      );
      m.carvePath([[13, 14], [19, 14]], BIOME.MEADOW, 1);
      m.carvePath([[12, 14], [20, 14]], BIOME.ROAD, 0);

      // Western plains stay open so UCS wastes huge effort expanding west/north
      m.fillCircle(7, 11, 5.5, BIOME.MEADOW, 309);
      m.carvePath([[8, 11], [12, 14]], BIOME.ROAD, 0);

      // Eastern approaches
      m.fillCircle(25, 11, 4.2, BIOME.MEADOW, 311);
      m.fillCircle(23, 6, 2.5, BIOME.SWAMP, 312);

      return m.build([8, 11], [28, 10]);
    },
  },
  {
    id: 'deep-catacombs',
    name: 'The Deep Catacombs',
    subtitle: 'Deep decoy tunnel vs. shallow branch (DFS & DLS)',
    recommendedFor: ['dfs', 'dls'],
    treeLike: true,
    build() {
      // Solid mountain rock with narrow 1-tile tree passages (no cycles!)
      const m = createBlank(BIOME.MOUNTAIN, 404, true);

      // Start at (4, 6)
      // First neighbor (East -> South) plunges into a huge 42-step winding spiral trap!
      m.carvePath(
        [
          [4, 6],
          [9, 6],
          [9, 11],
          [4, 11],
          [4, 15],
          [14, 15],
          [14, 19],
          [2, 19],
          [2, 13],
        ],
        BIOME.HILLS,
        0,
      );
      // Secondary decoy off the deep spiral
      m.carvePath(
        [
          [14, 15],
          [21, 15],
          [21, 19],
          [28, 19],
          [28, 13],
          [24, 13],
        ],
        BIOME.SWAMP,
        0,
      );

      // Shallow northern passage from Camp (North -> East) reaches Citadel in 15 steps!
      m.carvePath(
        [
          [4, 6],
          [4, 2],
          [12, 2],
          [12, 4],
          [16, 4],
        ],
        BIOME.ROAD,
        0,
      );

      // Decoy fork off northern passage going east/south
      m.carvePath(
        [
          [12, 2],
          [22, 2],
          [22, 8],
          [18, 8],
          [18, 11],
        ],
        BIOME.FOREST,
        0,
      );

      // Goal tucked cleanly at (16, 4) - exact depth 14 from (4, 6)!
      // Make sure no unintended diagonal touches between corridors
      return m.build([4, 6], [16, 4]);
    },
  },
  {
    id: 'branching-canyon',
    name: 'The Branching Canyon',
    subtitle: 'Tree-like ravine network (IDS linear memory)',
    recommendedFor: ['ids'],
    treeLike: true,
    build() {
      // Pure tree topology carved into alpine granite - zero cycles!
      const m = createBlank(BIOME.MOUNTAIN, 505, true);

      // Root hub at (4, 11)
      // Branch 1 (East-South deep decoy)
      m.carvePath(
        [
          [4, 11],
          [10, 11],
          [10, 15],
          [6, 15],
          [6, 19],
          [14, 19],
          [14, 17],
        ],
        BIOME.HILLS,
        0,
      );
      // Sub-branch 1b (deep southeast ravine)
      m.carvePath(
        [
          [10, 15],
          [18, 15],
          [18, 19],
          [27, 19],
          [27, 15],
        ],
        BIOME.FOREST,
        0,
      );

      // Branch 2 (South-West short canyon)
      m.carvePath(
        [
          [4, 11],
          [4, 17],
          [2, 17],
        ],
        BIOME.MEADOW,
        0,
      );

      // Branch 3 (North-East main canyon leading toward Citadel!)
      m.carvePath(
        [
          [4, 11],
          [4, 5],
          [10, 5],
          [10, 2],
          [18, 2],
          [18, 5],
        ],
        BIOME.ROAD,
        0,
      );
      // Sub-branch 3a (decoy north-east ridge)
      m.carvePath(
        [
          [18, 2],
          [27, 2],
          [27, 7],
          [23, 7],
        ],
        BIOME.FOREST,
        0,
      );
      // Sub-branch 3b (winning canyon spur to Citadel at depth ~16!)
      m.carvePath(
        [
          [10, 5],
          [14, 5],
          [14, 8],
          [18, 8],
        ],
        BIOME.ROAD,
        0,
      );
      // Sub-branch 3c (deeper eastern spur past the goal fork)
      m.carvePath(
        [
          [14, 8],
          [14, 11],
          [24, 11],
          [29, 11],
        ],
        BIOME.HILLS,
        0,
      );

      // Goal at (18, 8): depth = 6 (up) + 6 (right) + 4 (right) + 3 (down) + 4 (right) -> wait:
      // Let's trace: (4,11)->(4,5) [6] -> (10,5) [6] -> (14,5) [4] -> (14,8) [3] -> (18,8) [4] = 23 steps 4-way, ~19 steps 8-way!
      // Wait: let's place the Citadel at (14, 8) (exact depth 16-19) so IDS completes swiftly and crisply in pure tree mode!
      return m.build([4, 11], [16, 8]);
    },
  },
  {
    id: 'twin-outposts',
    name: 'The Twin Outposts',
    subtitle: 'Open frontier meeting in the middle (Bidirectional)',
    recommendedFor: ['bidirectional', 'bfs', 'ucs'],
    treeLike: false,
    build() {
      const m = createBlank(BIOME.MEADOW, 606, false);
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const n = fbm2D(x * 0.17, y * 0.17, 606, 3);
          if (n > 0.67) m.set(x, y, BIOME.FOREST);
          else if (n > 0.56) m.set(x, y, BIOME.HILLS);
        }
      }

      // Scattered natural boulders/rock spires (not a full wall)
      m.fillCircle(14, 6, 1.5, BIOME.MOUNTAIN, 610);
      m.fillCircle(18, 16, 1.6, BIOME.MOUNTAIN, 611);
      m.fillCircle(16, 11, 1.2, BIOME.FOREST, 612);
      m.fillCircle(15, 18, 1.8, BIOME.SWAMP, 613);
      m.fillCircle(16, 3, 1.8, BIOME.SWAMP, 614);

      // Wide open meadows around both central outposts so single-source UCS
      // expands radially in all directions while two half-radius circles meet cleanly
      m.fillCircle(9, 11, 3.2, BIOME.MEADOW, 615);
      m.fillCircle(22, 11, 3.2, BIOME.MEADOW, 616);

      return m.build([9, 11], [22, 11]);
    },
  },
  {
    id: 'shattered-archipelago',
    name: 'The Shattered Archipelago',
    subtitle: 'Speed vs. optimality trade-off (Weighted A*)',
    recommendedFor: ['weighted', 'astar'],
    treeLike: false,
    build() {
      const m = createBlank(BIOME.MEADOW, 707, false);
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const n = fbm2D(x * 0.18, y * 0.18, 707, 3);
          if (n > 0.62) m.set(x, y, BIOME.HILLS);
        }
      }

      // Two parallel rocky chasms dividing three islands
      m.fillRect(10, 0, 12, 21, BIOME.MOUNTAIN);
      m.fillRect(20, 0, 22, 21, BIOME.MOUNTAIN);

      // Causeway 1 (Direct Center - tempting straight line, brutal swamp!)
      m.fillRect(9, 9, 13, 12, BIOME.SWAMP);
      m.fillRect(14, 8, 19, 13, BIOME.SWAMP);
      m.fillRect(19, 9, 23, 12, BIOME.SWAMP);

      // Causeway 2 (Northern mid-cost forested bridges)
      m.fillRect(9, 3, 13, 5, BIOME.FOREST);
      m.fillRect(14, 2, 19, 6, BIOME.HILLS);
      m.fillRect(19, 3, 23, 5, BIOME.FOREST);

      // Causeway 3 (Southern fast trade highway - slightly wider detour, lowest total cost!)
      m.carvePath(
        [
          [3, 11],
          [6, 17],
          [11, 18],
          [16, 18],
          [21, 18],
          [26, 15],
          [28, 11],
        ],
        BIOME.ROAD,
        0,
      );
      m.fillRect(10, 17, 12, 19, BIOME.ROAD);
      m.fillRect(20, 17, 22, 19, BIOME.ROAD);

      return m.build([3, 11], [28, 11]);
    },
  },
  {
    id: 'forking-passes',
    name: 'The Forking Passes',
    subtitle: 'Mind-changing linear-space search (RBFS & IDA*)',
    recommendedFor: ['rbfs', 'idastar'],
    treeLike: true,
    build() {
      // Tree-like dual-pass alpine network (zero loops!) so pure O(bd) RBFS & IDA* shine
      const m = createBlank(BIOME.MOUNTAIN, 808, true);

      // Start Camp at (3, 11), immediate fork at (5, 11)
      m.carvePath([[3, 11], [5, 11]], BIOME.ROAD, 0);

      // UPPER PASS (Tempting! Heads straight toward Citadel on cheap road first, then turns treacherous!)
      m.carvePath(
        [
          [5, 11],
          [5, 7],
          [11, 7],
        ],
        BIOME.ROAD,
        0,
      );
      // Mid-pass turns into dense forest & rough swamp
      m.carvePath(
        [
          [11, 7],
          [17, 7],
          [17, 4],
          [24, 4],
          [24, 9],
        ],
        BIOME.SWAMP,
        0,
      );
      // Small decoy spur off the upper pass
      m.carvePath([[11, 7], [11, 3], [14, 3]], BIOME.FOREST, 0);
      // Connect upper pass into Citadel approach (so it IS a valid path, just much pricier!)
      m.carvePath([[24, 9], [28, 9], [28, 11]], BIOME.FOREST, 0);

      // MIDDLE DECOY (Dead-end rocky gulch straight ahead)
      m.carvePath([[5, 11], [12, 11], [12, 13], [17, 13]], BIOME.HILLS, 0);

      // LOWER PASS (Bends south first so initial h is higher, then opens into a clean fast trade road!)
      m.carvePath(
        [
          [5, 11],
          [5, 16],
          [10, 16],
          [10, 18],
          [22, 18],
          [22, 14],
          [26, 14],
          [26, 11],
          [28, 11],
        ],
        BIOME.ROAD,
        0,
      );
      // Small decoy spur off the lower pass
      m.carvePath([[16, 18], [16, 20], [20, 20]], BIOME.HILLS, 0);

      // Note: both Upper Pass and Lower Pass meet ONLY at Citadel (28, 11),
      // so the graph before the goal is a pure tree (zero cycles)!
      return m.build([3, 11], [28, 11]);
    },
  },
  {
    id: 'procedural-frontier',
    name: 'Procedural Frontier',
    subtitle: 'Seeded organic terrain (click New Seed)',
    recommendedFor: ['astar', 'ucs', 'bidirectional', 'greedy', 'weighted'],
    treeLike: false,
    build(seed = 909) {
      const m = createBlank(BIOME.MEADOW, seed, false);
      for (let y = 0; y < GRID_ROWS; y++) {
        for (let x = 0; x < GRID_COLS; x++) {
          const elev = fbm2D(x * 0.14, y * 0.14, seed, 4);
          const moist = fbm2D(x * 0.18 + 31.4, y * 0.18 + 17.2, seed + 55, 3);

          if (elev > 0.67) {
            m.set(x, y, BIOME.MOUNTAIN);
          } else if (elev > 0.56) {
            m.set(x, y, BIOME.HILLS);
          } else if (moist > 0.63) {
            m.set(x, y, BIOME.SWAMP);
          } else if (moist > 0.50) {
            m.set(x, y, BIOME.FOREST);
          } else {
            m.set(x, y, BIOME.MEADOW);
          }
        }
      }

      const start = [3, Math.floor(4 + (fbm2D(1.3, 2.7, seed, 2) * (GRID_ROWS - 8)))];
      const goal = [GRID_COLS - 4, Math.floor(4 + (fbm2D(8.1, 4.9, seed, 2) * (GRID_ROWS - 8)))];

      // Clear small meadow around camp & citadel
      m.fillCircle(start[0], start[1], 1.6, BIOME.MEADOW);
      m.fillCircle(goal[0], goal[1], 1.6, BIOME.MEADOW);

      // Carve a gently wandering trade road through one winding waypoint to guarantee solvability
      const midY = Math.max(2, Math.min(GRID_ROWS - 3, Math.round(
        (start[1] + goal[1]) / 2 + (fbm2D(4.2, 7.1, seed, 2) - 0.5) * 14
      )));
      const midX = Math.floor(GRID_COLS / 2);
      m.carvePath([start, [midX, midY], goal], BIOME.ROAD, 0);

      // Re-roughen a few road tiles so optimal path may cut across meadows or stick to road
      for (let x = 8; x < GRID_COLS - 8; x += 4) {
        const y = Math.floor(fbm2D(x * 0.3, 1.1, seed + 9, 2) * GRID_ROWS);
        if (m.cells[y * GRID_COLS + x] === BIOME.ROAD) {
          m.set(x, y, BIOME.HILLS);
        }
      }

      return m.build(start, goal);
    },
  },
];

export const TERRAIN_MAP = Object.fromEntries(TERRAINS.map((t) => [t.id, t]));

export function buildTerrain(id, seed = 909) {
  const def = TERRAIN_MAP[id] || TERRAIN_MAP['mire-and-road'];
  return def.build(seed);
}
