export const GRID_COLS = 32;
export const GRID_ROWS = 22;

export const BIOME = {
  ROAD: 0,
  MEADOW: 1,
  HILLS: 2,
  FOREST: 3,
  SWAMP: 4,
  MOUNTAIN: 5,
};

export const BIOME_INFO = {
  [BIOME.ROAD]: {
    id: 'road',
    name: 'Trade Road',
    cost: 1.0,
    passable: true,
    color: '#c9b086',
    swatch: '#c8ab7a',
    short: '1.0',
  },
  [BIOME.MEADOW]: {
    id: 'meadow',
    name: 'Meadow',
    cost: 1.5,
    passable: true,
    color: '#6b8e4e',
    swatch: '#6f9250',
    short: '1.5',
  },
  [BIOME.HILLS]: {
    id: 'hills',
    name: 'Rough Hills',
    cost: 2.3,
    passable: true,
    color: '#9c8b5e',
    swatch: '#a18f61',
    short: '2.3',
  },
  [BIOME.FOREST]: {
    id: 'forest',
    name: 'Dense Forest',
    cost: 3.2,
    passable: true,
    color: '#355c3c',
    swatch: '#325a3a',
    short: '3.2',
  },
  [BIOME.SWAMP]: {
    id: 'swamp',
    name: 'Deep Swamp',
    cost: 5.5,
    passable: true,
    color: '#344c49',
    swatch: '#2d534f',
    short: '5.5',
  },
  [BIOME.MOUNTAIN]: {
    id: 'mountain',
    name: 'Mountain Cliff',
    cost: Infinity,
    passable: false,
    color: '#3b3e47',
    swatch: '#4c515c',
    short: 'INF',
  },
};

export const CELL_STATE = {
  UNEXPLORED: 0,
  FRONTIER: 1,
  EXPLORED: 2,
  FORGOTTEN: 3,
  FRONTIER_B: 4,
  EXPLORED_B: 5,
};

export const SQRT2 = Math.SQRT2;

// Ordered deterministically: East, South, West, North, then diagonals
const DIRS_4 = [
  [1, 0, 1],
  [0, 1, 1],
  [-1, 0, 1],
  [0, -1, 1],
];

const DIRS_8 = [
  [1, 0, 1],
  [0, 1, 1],
  [-1, 0, 1],
  [0, -1, 1],
  [1, 1, SQRT2],
  [-1, 1, SQRT2],
  [-1, -1, SQRT2],
  [1, -1, SQRT2],
];

export class SearchGrid {
  constructor({ cols = GRID_COLS, rows = GRID_ROWS, cells, start, goal, seed = 42, treeLike = false }) {
    this.cols = cols;
    this.rows = rows;
    this.size = cols * rows;
    this.cells = cells ? new Uint8Array(cells) : new Uint8Array(this.size).fill(BIOME.MEADOW);
    this.start = start ?? this.index(3, Math.floor(rows / 2));
    this.goal = goal ?? this.index(cols - 4, Math.floor(rows / 2));
    this.seed = seed;
    this.treeLike = treeLike;
    this._minCost = null;
  }

  clone() {
    return new SearchGrid({
      cols: this.cols,
      rows: this.rows,
      cells: new Uint8Array(this.cells),
      start: this.start,
      goal: this.goal,
      seed: this.seed,
      treeLike: this.treeLike,
    });
  }

  index(x, y) {
    return y * this.cols + x;
  }

  coords(idx) {
    return { x: idx % this.cols, y: Math.floor(idx / this.cols) };
  }

  inBounds(x, y) {
    return x >= 0 && x < this.cols && y >= 0 && y < this.rows;
  }

  isPassable(idx) {
    return this.cells[idx] !== BIOME.MOUNTAIN;
  }

  terrainCost(idx) {
    return BIOME_INFO[this.cells[idx]].cost;
  }

  setCell(x, y, biome) {
    if (!this.inBounds(x, y)) return;
    const idx = this.index(x, y);
    if ((idx === this.start || idx === this.goal) && biome === BIOME.MOUNTAIN) return;
    this.cells[idx] = biome;
    this._minCost = null;
  }

  setStart(x, y) {
    if (!this.inBounds(x, y)) return false;
    const idx = this.index(x, y);
    if (idx === this.goal || !this.isPassable(idx)) return false;
    this.start = idx;
    return true;
  }

  setGoal(x, y) {
    if (!this.inBounds(x, y)) return false;
    const idx = this.index(x, y);
    if (idx === this.start || !this.isPassable(idx)) return false;
    this.goal = idx;
    return true;
  }

  minPassableCost() {
    if (this._minCost !== null) return this._minCost;
    let min = Infinity;
    for (let i = 0; i < this.size; i++) {
      const c = BIOME_INFO[this.cells[i]].cost;
      if (c < min) min = c;
    }
    this._minCost = Number.isFinite(min) ? min : 1.0;
    return this._minCost;
  }

  /**
   * Returns passable neighbors [{ idx, stepCost }].
   * In 8-way mode, diagonal moves do not cut across impassable corners.
   */
  neighbors(idx, allowDiagonal = true) {
    const x = idx % this.cols;
    const y = (idx - x) / this.cols;
    const dirs = allowDiagonal ? DIRS_8 : DIRS_4;
    const out = [];

    for (let i = 0; i < dirs.length; i++) {
      const dx = dirs[i][0];
      const dy = dirs[i][1];
      const dist = dirs[i][2];
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= this.cols || ny < 0 || ny >= this.rows) continue;
      const nIdx = ny * this.cols + nx;
      const biome = this.cells[nIdx];
      if (biome === BIOME.MOUNTAIN) continue;

      if (dx !== 0 && dy !== 0) {
        // Prevent squeezing past mountain cliff corners
        const orth1 = this.cells[y * this.cols + nx];
        const orth2 = this.cells[ny * this.cols + x];
        if (orth1 === BIOME.MOUNTAIN || orth2 === BIOME.MOUNTAIN) continue;
      }

      out.push({
        idx: nIdx,
        stepCost: dist * BIOME_INFO[biome].cost,
      });
    }
    return out;
  }

  /**
   * Compute edge cost between two adjacent tiles.
   */
  edgeCost(fromIdx, toIdx) {
    const x1 = fromIdx % this.cols;
    const y1 = (fromIdx - x1) / this.cols;
    const x2 = toIdx % this.cols;
    const y2 = (toIdx - x2) / this.cols;
    const dist = x1 !== x2 && y1 !== y2 ? SQRT2 : 1;
    return dist * BIOME_INFO[this.cells[toIdx]].cost;
  }
}

export const HEURISTICS = {
  octile: {
    id: 'octile',
    label: 'Octile (tight 8-way)',
    compute(grid, aIdx, bIdx) {
      const ax = aIdx % grid.cols;
      const ay = (aIdx - ax) / grid.cols;
      const bx = bIdx % grid.cols;
      const by = (bIdx - bx) / grid.cols;
      const dx = Math.abs(ax - bx);
      const dy = Math.abs(ay - by);
      const dist = Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
      return dist * grid.minPassableCost();
    },
    isAdmissible(allowDiagonal) {
      // Octile <= Euclidean <= Manhattan, always admissible for 4-way and 8-way
      return true;
    },
  },
  euclidean: {
    id: 'euclidean',
    label: 'Euclidean (straight-line)',
    compute(grid, aIdx, bIdx) {
      const ax = aIdx % grid.cols;
      const ay = (aIdx - ax) / grid.cols;
      const bx = bIdx % grid.cols;
      const by = (bIdx - bx) / grid.cols;
      return Math.hypot(ax - bx, ay - by) * grid.minPassableCost();
    },
    isAdmissible() {
      return true;
    },
  },
  manhattan: {
    id: 'manhattan',
    label: 'Manhattan (L1)',
    compute(grid, aIdx, bIdx) {
      const ax = aIdx % grid.cols;
      const ay = (aIdx - ax) / grid.cols;
      const bx = bIdx % grid.cols;
      const by = (bIdx - bx) / grid.cols;
      return (Math.abs(ax - bx) + Math.abs(ay - by)) * grid.minPassableCost();
    },
    isAdmissible(allowDiagonal) {
      return !allowDiagonal;
    },
  },
  zero: {
    id: 'zero',
    label: 'Zero (h = 0, uninformed)',
    compute() {
      return 0;
    },
    isAdmissible() {
      return true;
    },
  },
};

export function computeHeuristic(grid, heuristicId, fromIdx, toIdx = grid.goal) {
  const h = HEURISTICS[heuristicId] || HEURISTICS.octile;
  return h.compute(grid, fromIdx, toIdx);
}

export function reconstructPath(parentMap, goalIdx) {
  const path = [];
  let cur = goalIdx;
  const seen = new Set();
  while (cur !== undefined && cur !== -1 && !seen.has(cur)) {
    seen.add(cur);
    path.push(cur);
    cur = parentMap.get(cur);
  }
  path.reverse();
  return path;
}

export function computePathCost(grid, path) {
  if (!path || path.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += grid.edgeCost(path[i - 1], path[i]);
  }
  return total;
}
