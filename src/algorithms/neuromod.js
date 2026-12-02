import { CELL_STATE, computeHeuristic, computePathCost, reconstructPath } from '../grid.js';
import { mulberry32 } from '../noise.js';
import { SearchTraceRecorder } from './trace.js';

const EPS = 1e-9;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Counts the normalized fraction of pitch-black UNEXPLORED tiles inside a radius-2
 * lantern patch around cellIdx. This is the scout's Active Inference epistemic value
 * (expected information gain from visiting cellIdx under fog of war).
 */
function localInfoGain(grid, cellState, cellIdx) {
  const cols = grid.cols;
  const rows = grid.rows;
  const cx = cellIdx % cols;
  const cy = (cellIdx - cx) / cols;
  let unseen = 0;
  let total = 0;

  for (let dy = -2; dy <= 2; dy++) {
    const ny = cy + dy;
    if (ny < 0 || ny >= rows) continue;
    for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy > 5) continue;
      const nx = cx + dx;
      if (nx < 0 || nx >= cols) continue;
      total++;
      if (cellState[ny * cols + nx] === CELL_STATE.UNEXPLORED) {
        unseen++;
      }
    }
  }
  return total > 0 ? unseen / total : 0;
}

export function classifyNeuromodState(da, ser) {
  const diff = da - ser;
  if (diff >= 0.35) return 'DA Surge - Vigor Sprint';
  if (diff >= 0.12) return 'DA Lead - Focused Exploit';
  if (diff <= -0.32) return '5-HT Brake - Broad Caution';
  if (diff <= -0.10) return '5-HT Lead - Patient Detour';
  return 'Balanced DA / 5-HT (A*)';
}

/**
 * Closed-Loop Opponent Dopamine (DA) / Serotonin (5-HT) + Active Inference Search.
 *
 * Unlike open-loop annealing schedules driven by a fixed clock or RAM cap,
 * this controller adapts directly to terrain prediction errors:
 *
 *   delta_t = (h(parent) - h(node)) - stepCost
 *
 * - Smooth, cheap progress along roads toward the Citadel (delta ~ 0, new best h):
 *     DA rises (accelerator / policy precision) and 5-HT drops (releases brake)
 *     -> tighter exploitation along h(n).
 * - Costly terrain shocks (swamps, dense forest -> large negative delta) or
 *   stagnation against concave barriers (no improvement in best-seen h):
 *     5-HT spikes (brake + uncertainty signal: Cardozo Pinto et al. 2024;
 *     Grossman et al. 2022) and DA dips
 *     -> shifts weight onto cumulative cost g(n) (patience / Doya 2002) and
 *     boosts directed epistemic fog-clearing (Friston / Active Inference).
 *
 * Frontier node objective (Expected Free Energy analog):
 *   G(n) = w_g(DA, 5HT) * g(n) + w_h(DA, 5HT) * h(n) - lambda_epi * InfoGain(n)
 */
export function runNeuromodSearch(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  baselineDA = 0.65,      // Tonic dopamine tone (exploitation vigor / precision)
  baseline5HT = 0.45,     // Tonic serotonin tone (patience / cost-aversion brake)
  reactivity = 0.90,      // Gain of closed-loop opponent response to prediction errors
  epistemicWeight = 0.30, // Active Inference directed fog-clearing pull (0 = off)
  stochasticNoise = 0.0,  // Optional low-DA precision noise (0 = deterministic)
  noiseSeed = 42,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;
  const rng = mulberry32(noiseSeed);

  const evalH = (idx) => computeHeuristic(grid, heuristic, idx, goal);

  let da = clamp(baselineDA, 0.05, 0.98);
  let ser = clamp(baseline5HT, 0.05, 0.98);

  const weightsFromMods = (curDA, curSer) => {
    // 5-HT governs patience weight on cumulative cost g(n);
    // DA governs exploitation pull on remaining distance h(n).
    const gDrive = 0.08 + 1.55 * curSer;
    const hDrive = 0.08 + 1.55 * curDA;
    const wG = gDrive / (gDrive + hDrive);
    const wH = 1 - wG;
    const effW = wG > 1e-4 ? wH / wG : Infinity;
    return { wG, wH, effW };
  };

  const frontier = new Map();
  const bestG = new Map();
  const parentMap = new Map();
  const lastStepCost = new Map([[start, 0]]);
  const lastParentH = new Map();

  let seq = 0;
  let expanded = 0;
  let generated = 1;
  let found = false;

  const h0 = evalH(start);
  let bestHSeen = h0;
  let stallCount = 0;

  bestG.set(start, 0);
  parentMap.set(start, -1);
  lastParentH.set(start, h0);

  const initW = weightsFromMods(da, ser);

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
      effectiveWeight: initW.effW,
      regimeLabel: classifyNeuromodState(da, ser),
      da,
      ser,
      delta: 0,
      epistemicGain: 0,
      statusText: 'Goal reached at camp',
    });
    return {
      algorithmId: 'neuromod',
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
      finalDA: da,
      final5HT: ser,
      trace: recorder.buildTrace(),
    };
  }

  frontier.set(start, { idx: start, g: 0, h: h0, depth: 0, seq: seq++ });
  recorder.setTile(start, CELL_STATE.FRONTIER, {
    g: 0,
    h: h0,
    f: initW.wH * h0,
    depth: 0,
    parent: -1,
  });
  recorder.recordStep({
    activeCell: start,
    expanded: 0,
    generated: 1,
    frontierSize: 1,
    reachedSize: 1,
    currentMemory: 1,
    currentCost: 0,
    effectiveWeight: initW.effW,
    regimeLabel: classifyNeuromodState(da, ser),
    da,
    ser,
    delta: 0,
    epistemicGain: 0,
    statusText: `Baseline DA ${da.toFixed(2)} / 5-HT ${ser.toFixed(2)} - departing camp`,
  });

  while (frontier.size > 0) {
    const { wG, wH, effW } = weightsFromMods(da, ser);
    // Epistemic pull rises when serotonin signals uncertainty/stagnation
    const epiScale = epistemicWeight > 0 ? epistemicWeight * (0.35 + 1.4 * ser) * 5.0 : 0;

    let chosen = null;
    let chosenScore = Infinity;
    let chosenInfo = 0;

    if (stochasticNoise > 1e-4 && frontier.size > 1) {
      // Lower DA = lower policy precision (broader softmax sampling)
      const invPrecision = Math.max(0.05, stochasticNoise * (1.15 - da) * 2.2);
      const candidates = [];
      let minScore = Infinity;
      for (const node of frontier.values()) {
        const info = epiScale > 0 ? localInfoGain(grid, recorder.cellState, node.idx) : 0;
        const score = wG * node.g + wH * node.h - epiScale * info;
        candidates.push({ node, score, info });
        if (score < minScore) minScore = score;
      }
      let sumW = 0;
      const ws = new Float64Array(candidates.length);
      for (let i = 0; i < candidates.length; i++) {
        const w = Math.exp(-Math.min(40, (candidates[i].score - minScore) / invPrecision));
        ws[i] = w;
        sumW += w;
      }
      let pick = rng() * sumW;
      let idxPick = candidates.length - 1;
      for (let i = 0; i < candidates.length; i++) {
        pick -= ws[i];
        if (pick <= 0) {
          idxPick = i;
          break;
        }
      }
      chosen = candidates[idxPick].node;
      chosenScore = candidates[idxPick].score;
      chosenInfo = candidates[idxPick].info;
    } else {
      for (const node of frontier.values()) {
        const info = epiScale > 0 ? localInfoGain(grid, recorder.cellState, node.idx) : 0;
        const score = wG * node.g + wH * node.h - epiScale * info;
        if (
          chosen === null ||
          score < chosenScore - EPS ||
          (Math.abs(score - chosenScore) <= EPS &&
            (node.h < chosen.h - EPS || (Math.abs(node.h - chosen.h) <= EPS && node.seq < chosen.seq)))
        ) {
          chosen = node;
          chosenScore = score;
          chosenInfo = info;
        }
      }
    }

    frontier.delete(chosen.idx);
    expanded++;

    // --- Closed-Loop Prediction-Error & Opponent DA / 5-HT Update ---
    const pH = lastParentH.get(chosen.idx) ?? chosen.h;
    const sCost = lastStepCost.get(chosen.idx) ?? 0;
    const progress = pH - chosen.h;
    // delta = (expected h reduction) - (actual terrain step cost)
    // Smooth trade road -> delta ~ 0; Swamp -> delta ~ -4.5; Wall detour -> delta < -1.5
    const delta = expanded === 1 ? 0 : progress - sCost;

    let madeNewBest = false;
    if (chosen.h < bestHSeen - 0.15) {
      bestHSeen = chosen.h;
      stallCount = 0;
      madeNewBest = true;
    } else if (expanded > 1) {
      stallCount++;
    }

    if (expanded > 1 && reactivity > 0) {
      // Negative cost surprise (forest, swamp, detours) + stagnation against concave cliffs.
      // Normal roads (1.0) and meadows (1.5 -> delta ~ -0.5) stay below the aversive threshold.
      const costShock = clamp((-delta - 0.65) / 3.4, 0, 1.25);
      const stallShock = clamp(stallCount / 16, 0, 0.85);
      const totalSurprise = clamp(costShock + 0.65 * stallShock, 0, 1.35);

      // Smooth forward progress boosts DA (accelerator) and relaxes 5-HT (brake)
      const smoothProgress = madeNewBest && costShock < 0.2 ? (1 - costShock * 3.0) : 0;

      const relax = 0.10;
      // Opponent push-pull centered around tonic baselines (DA vigor vs 5-HT patience)
      const daTarget = clamp(
        baselineDA + reactivity * (0.30 * smoothProgress - 0.34 * totalSurprise),
        0.04,
        0.98,
      );
      const serTarget = clamp(
        baseline5HT + reactivity * (0.38 * totalSurprise - 0.24 * smoothProgress),
        0.04,
        0.98,
      );

      const rate = 0.28;
      da = clamp(da + rate * (daTarget - da) + relax * (baselineDA - da), 0.04, 0.98);
      ser = clamp(ser + rate * (serTarget - ser) + relax * (baseline5HT - ser), 0.04, 0.98);
    }

    const updatedW = weightsFromMods(da, ser);
    const regime = classifyNeuromodState(da, ser);

    recorder.setTile(chosen.idx, CELL_STATE.EXPLORED, {
      g: chosen.g,
      h: chosen.h,
      f: chosenScore,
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
        effectiveWeight: updatedW.effW,
        regimeLabel: regime,
        da,
        ser,
        delta,
        epistemicGain: chosenInfo,
        statusText: `Citadel reached! Cost ${chosen.g.toFixed(1)} (DA ${da.toFixed(2)} / 5-HT ${ser.toFixed(2)})`,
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
      lastStepCost.set(nIdx, stepCost);
      lastParentH.set(nIdx, chosen.h);

      const nh = evalH(nIdx);
      const newDepth = chosen.depth + 1;
      const nf = updatedW.wG * newG + updatedW.wH * nh;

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

    const eventTag =
      delta < -2.0
        ? `Cost shock (${delta.toFixed(1)}) -> 5-HT brake`
        : stallCount >= 6
          ? `Wall stall (${stallCount}) -> 5-HT explore`
          : madeNewBest
            ? `Progress -> DA ${da.toFixed(2)} / 5-HT ${ser.toFixed(2)}`
            : `${regime} (DA ${da.toFixed(2)} / 5-HT ${ser.toFixed(2)})`;

    recorder.recordStep({
      activeCell: chosen.idx,
      expanded,
      generated,
      frontierSize: frontier.size,
      reachedSize: bestG.size,
      currentMemory: bestG.size,
      currentCost: chosen.g,
      effectiveWeight: updatedW.effW,
      regimeLabel: regime,
      da,
      ser,
      delta,
      epistemicGain: chosenInfo,
      statusText: eventTag,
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
      effectiveWeight: weightsFromMods(da, ser).effW,
      regimeLabel: classifyNeuromodState(da, ser),
      da,
      ser,
      delta: 0,
      epistemicGain: 0,
      statusText: 'No path exists to the Citadel',
    });
  }

  return {
    algorithmId: 'neuromod',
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
    finalDA: da,
    final5HT: ser,
    trace: recorder.buildTrace(),
  };
}

/**
 * Runs a 6x6 baseline perturbation sweep across (Baseline DA x Baseline 5-HT)
 * to map the Impulsive / Balanced / Over-Cautious phase space on the current terrain.
 */
export function runNeuromodPhaseMap(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  reactivity = 0.90,
  epistemicWeight = 0.30,
  stochasticNoise = 0.0,
  noiseSeed = 42,
} = {}) {
  const levels = [0.12, 0.28, 0.45, 0.62, 0.78, 0.94];
  const cells = [];
  for (let yi = 0; yi < levels.length; yi++) {
    const base5HT = levels[yi];
    for (let xi = 0; xi < levels.length; xi++) {
      const baseDA = levels[xi];
      const res = runNeuromodSearch(grid, {
        allowDiagonal,
        heuristic,
        baselineDA: baseDA,
        baseline5HT: base5HT,
        reactivity,
        epistemicWeight,
        stochasticNoise,
        noiseSeed,
      });
      cells.push({
        xi,
        yi,
        baselineDA: baseDA,
        baseline5HT: base5HT,
        found: res.found,
        pathCost: res.pathCost,
        nodesExpanded: res.nodesExpanded,
        peakMemory: res.peakMemory,
      });
    }
  }
  return { levels, cells };
}
