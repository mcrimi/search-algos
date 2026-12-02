import { CELL_STATE, computeHeuristic, computePathCost, reconstructPath } from '../grid.js';
import { mulberry32 } from '../noise.js';
import { SearchTraceRecorder } from './trace.js';

const EPS = 1e-9;

/**
 * Cooling schedule curve mapping normalized resource usage p in [0, 1]
 * to normalized temperature factor c(p) in [0, 1] (1 = hot/explore, 0 = cold/exploit).
 */
export function coolingCurve(p, schedule = 'cosine') {
  const u = Math.max(0, Math.min(1, p));
  switch (schedule) {
    case 'linear':
      return 1 - u;
    case 'exponential': {
      const k = 4.0;
      const eMin = Math.exp(-k);
      return (Math.exp(-k * u) - eMin) / (1 - eMin);
    }
    case 'cosine':
    default:
      return 0.5 * (1 + Math.cos(Math.PI * u));
  }
}

export function classifyRegime(T, exploreBasis = 'ucs') {
  const baseLabel = exploreBasis === 'bfs' ? 'BFS' : 'UCS';
  if (T >= 0.85) return `Hot - ${baseLabel} Explore`;
  if (T >= 0.62) return `Warm - ${baseLabel} -> A*`;
  if (T >= 0.42) return 'Balanced - A*';
  if (T >= 0.14) return `Cool - W-A* (${((1 - T) / Math.max(T, 0.01)).toFixed(1)}x)`;
  return 'Frozen - Greedy';
}

/**
 * Annealed Best-First Search.
 * Unifies the compatible Best-First family (BFS / UCS -> A* -> Weighted A* -> Greedy)
 * under a live cooling temperature T in [minTemp, 1.0]:
 *
 *   f_T(n) = T * exploreTerm(n) + (1 - T) * h(n)
 *
 * where exploreTerm(n) is either g(n) (UCS basis) or depth(n) * minCost (BFS basis).
 *
 * Cooling can be driven by:
 *   - 'time'   : search step budget (nodes expanded / timeBudget)
 *   - 'memory' : live RAM pressure (reached.size / memoryBudget)
 *   - 'hybrid' : max(time pressure, memory pressure)
 *
 * When thermalNoise > 0, high-temperature steps sample from the frontier via a
 * seeded Boltzmann/softmax distribution P(n) ~ exp(-(f_T(n) - f_min) / tau),
 * crystallizing smoothly into deterministic exploitation as T cools.
 */
export function runAnnealedBestFirst(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  direction = 'cool',     // 'cool' (Explore -> Exploit) | 'heat' (Exploit -> Explore, Pohl/ARA*-style)
  driver = 'time',        // 'time' | 'memory' | 'hybrid'
  schedule = 'cosine',    // 'cosine' | 'exponential' | 'linear'
  exploreBasis = 'ucs',   // 'ucs' | 'bfs'
  timeBudget = 160,
  memoryBudget = 200,
  minTemp = 0.0,          // Cool floor: 0.0 = Greedy, 0.5 = A*
  maxTemp = 0.5,          // Heat ceiling: 0.5 = A* (Pohl/ARA*), 1.0 = UCS/BFS
  thermalNoise = 0.0,     // 0.0 = deterministic morph, > 0 = Boltzmann SA sampling
  noiseSeed = 42,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;
  const minCost = grid.minPassableCost();
  const rng = mulberry32(noiseSeed);
  const algorithmId = direction === 'heat' ? 'annealed-heat' : 'annealed';

  const evalH = (idx) => computeHeuristic(grid, heuristic, idx, goal);
  const exploreTerm = (g, depth) => (exploreBasis === 'bfs' ? depth * minCost : g);

  const computeTemp = (expandedCount, reachedCount) => {
    const pm = Math.min(1, Math.max(0, reachedCount - 1) / Math.max(1, memoryBudget - 1));
    const pt = Math.min(1, expandedCount / Math.max(1, timeBudget));
    let p = 0;
    if (driver === 'time') {
      p = pt;
    } else if (driver === 'memory') {
      p = pm;
    } else {
      p = Math.max(pt, pm);
    }
    const c = coolingCurve(p, schedule);
    // Cool: 1.0 -> minTemp as p: 0 -> 1
    // Heat: 0.0 -> maxTemp as p: 0 -> 1 (Pohl / ARA*-style tightening toward exploration/optimality)
    const T = direction === 'heat'
      ? maxTemp * (1 - c)
      : minTemp + (1 - minTemp) * c;
    return { T, p };
  };

  // Active frontier map: cellIdx -> { idx, g, h, depth, seq }
  // Keeping active frontier in a Map lets us re-evaluate every live frontier node
  // under the exact current temperature T with zero stale priorities.
  const frontier = new Map();
  const bestG = new Map();
  const parentMap = new Map();

  let seq = 0;
  let expanded = 0;
  let generated = 1;
  let found = false;

  const h0 = evalH(start);
  bestG.set(start, 0);
  parentMap.set(start, -1);

  const initState = computeTemp(0, 1);
  const f0 = initState.T * 0 + (1 - initState.T) * h0;

  if (start === goal) {
    recorder.setTile(start, CELL_STATE.EXPLORED, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });
    recorder.recordStep({
      activeCell: start,
      expanded: 0,
      generated: 1,
      frontierSize: 0,
      reachedSize: 1,
      currentMemory: 1,
      currentCost: 0,
      temperature: initState.T,
      effectiveWeight: initState.T > 1e-4 ? (1 - initState.T) / initState.T : Infinity,
      regimeLabel: classifyRegime(initState.T, exploreBasis),
      resourceProgress: initState.p,
      statusText: 'Goal reached at camp',
    });
    return {
      algorithmId,
      found: true,
      cutoff: false,
      stepLimitHit: false,
      computeTimeMs: performance.now() - t0,
      path: [start],
      pathCost: 0,
      pathSteps: 0,
      nodesExpanded: 0,
      nodesGenerated: 1,
      peakMemory: recorder.peakMemory,
      finalTemperature: initState.T,
      trace: recorder.buildTrace(),
    };
  }

  frontier.set(start, { idx: start, g: 0, h: h0, depth: 0, seq: seq++ });
  recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: h0, f: f0, depth: 0, parent: -1 });
  recorder.recordStep({
    activeCell: start,
    expanded: 0,
    generated: 1,
    frontierSize: 1,
    reachedSize: 1,
    currentMemory: 1,
    currentCost: 0,
    temperature: initState.T,
    effectiveWeight: initState.T > 1e-4 ? (1 - initState.T) / initState.T : Infinity,
    regimeLabel: classifyRegime(initState.T, exploreBasis),
    resourceProgress: initState.p,
    statusText: direction === 'heat'
      ? `Cold start (T = ${initState.T.toFixed(2)}) - greedy exploitation`
      : `Hot start (T = ${initState.T.toFixed(2)}) - broad exploration`,
  });

  let finalT = initState.T;

  while (frontier.size > 0) {
    const { T, p } = computeTemp(expanded, bestG.size);
    finalT = T;
    const effW = T > 1e-4 ? (1 - T) / T : Infinity;
    const regime = classifyRegime(T, exploreBasis);

    // Score every live frontier node at current temperature T
    let chosen = null;
    let chosenF = Infinity;

    if (thermalNoise > 1e-4 && T > 0.02 && frontier.size > 1) {
      const candidates = [];
      let minF = Infinity;
      for (const node of frontier.values()) {
        const fVal = T * exploreTerm(node.g, node.depth) + (1 - T) * node.h;
        candidates.push({ node, fVal });
        if (fVal < minF) minF = fVal;
      }

      // Boltzmann temperature scale tau shrinks to 0 as T cools -> deterministic freeze
      const tau = Math.max(0.05, thermalNoise * T * 2.5);
      let weightSum = 0;
      const weights = new Float64Array(candidates.length);
      for (let i = 0; i < candidates.length; i++) {
        const delta = candidates[i].fVal - minF;
        const w = Math.exp(-Math.min(40, delta / tau));
        weights[i] = w;
        weightSum += w;
      }

      let pick = rng() * weightSum;
      let chosenIdx = candidates.length - 1;
      for (let i = 0; i < candidates.length; i++) {
        pick -= weights[i];
        if (pick <= 0) {
          chosenIdx = i;
          break;
        }
      }
      chosen = candidates[chosenIdx].node;
      chosenF = candidates[chosenIdx].fVal;
    } else {
      for (const node of frontier.values()) {
        const fVal = T * exploreTerm(node.g, node.depth) + (1 - T) * node.h;
        if (
          chosen === null ||
          fVal < chosenF - EPS ||
          (Math.abs(fVal - chosenF) <= EPS &&
            (node.h < chosen.h - EPS || (Math.abs(node.h - chosen.h) <= EPS && node.seq < chosen.seq)))
        ) {
          chosen = node;
          chosenF = fVal;
        }
      }
    }

    frontier.delete(chosen.idx);
    expanded++;

    recorder.setTile(chosen.idx, CELL_STATE.EXPLORED, {
      g: chosen.g,
      h: chosen.h,
      f: chosenF,
      depth: chosen.depth,
      parent: parentMap.get(chosen.idx),
    });

    if (chosen.idx === goal) {
      found = true;
      recorder.recordStep({
        activeCell: chosen.idx,
        expanded,
        generated,
        frontierSize: frontier.size,
        reachedSize: bestG.size,
        currentMemory: bestG.size,
        currentCost: chosen.g,
        temperature: T,
        effectiveWeight: effW,
        regimeLabel: regime,
        resourceProgress: p,
        statusText: `Citadel reached at T = ${T.toFixed(2)}! Cost ${chosen.g.toFixed(1)}`,
      });
      break;
    }

    const nbrs = grid.neighbors(chosen.idx, allowDiagonal);
    for (let i = 0; i < nbrs.length; i++) {
      const { idx: nIdx, stepCost } = nbrs[i];
      const newG = chosen.g + stepCost;
      const prevG = bestG.get(nIdx);
      if (prevG !== undefined && newG >= prevG - EPS) continue;

      bestG.set(nIdx, newG);
      parentMap.set(nIdx, chosen.idx);
      const nh = evalH(nIdx);
      const newDepth = chosen.depth + 1;
      const nf = T * exploreTerm(newG, newDepth) + (1 - T) * nh;

      frontier.set(nIdx, { idx: nIdx, g: newG, h: nh, depth: newDepth, seq: seq++ });
      generated++;

      recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
        g: newG,
        h: nh,
        f: nf,
        depth: newDepth,
        parent: chosen.idx,
      });
    }

    recorder.recordStep({
      activeCell: chosen.idx,
      expanded,
      generated,
      frontierSize: frontier.size,
      reachedSize: bestG.size,
      currentMemory: bestG.size,
      currentCost: chosen.g,
      temperature: T,
      effectiveWeight: effW,
      regimeLabel: regime,
      resourceProgress: p,
      statusText: `T = ${T.toFixed(2)} (${regime}) | g ${chosen.g.toFixed(1)}, h ${chosen.h.toFixed(1)}`,
    });
  }

  const path = found ? reconstructPath(parentMap, goal) : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: -1,
      expanded,
      generated,
      frontierSize: 0,
      reachedSize: bestG.size,
      currentMemory: bestG.size,
      currentCost: 0,
      temperature: finalT,
      effectiveWeight: finalT > 1e-4 ? (1 - finalT) / finalT : Infinity,
      regimeLabel: classifyRegime(finalT, exploreBasis),
      resourceProgress: 1,
      statusText: 'No path exists to the Citadel',
    });
  }

  return {
    algorithmId,
    found,
    cutoff: false,
    stepLimitHit: false,
    computeTimeMs: performance.now() - t0,
    path,
    pathCost,
    pathSteps: found ? path.length - 1 : 0,
    nodesExpanded: expanded,
    nodesGenerated: generated,
    peakMemory: recorder.peakMemory,
    finalTemperature: finalT,
    trace: recorder.buildTrace(),
  };
}

/**
 * Runs a fast parameter sweep across budgets for either Time or Memory cooling
 * so the Annealing Lab can plot the exact Cost vs. Resource Pareto frontier.
 */
export function runBudgetSweep(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  direction = 'cool',
  driver = 'time',
  schedule = 'cosine',
  exploreBasis = 'ucs',
  minTemp = 0.0,
  maxTemp = 0.5,
  thermalNoise = 0.0,
  noiseSeed = 42,
} = {}) {
  const budgets = driver === 'memory'
    ? [30, 55, 80, 110, 140, 175, 210, 250, 300, 360, 430, 520]
    : [15, 30, 50, 75, 105, 140, 180, 230, 290, 360, 440, 540];

  return budgets.map((budget) => {
    const res = runAnnealedBestFirst(grid, {
      allowDiagonal,
      heuristic,
      direction,
      driver: driver === 'hybrid' ? 'time' : driver,
      schedule,
      exploreBasis,
      timeBudget: budget,
      memoryBudget: budget,
      minTemp,
      maxTemp,
      thermalNoise,
      noiseSeed,
    });
    return {
      budget,
      found: res.found,
      pathCost: res.pathCost,
      nodesExpanded: res.nodesExpanded,
      peakMemory: res.peakMemory,
      finalTemperature: res.finalTemperature,
    };
  });
}
