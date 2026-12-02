import { CELL_STATE, computeHeuristic, computePathCost } from '../grid.js';
import { SearchTraceRecorder } from './trace.js';

const MAX_MEMORY_BOUNDED_STEPS = 8500;
const EPS = 1e-6;

/**
 * Iterative Deepening A* (IDA*, AIMA 4e Section 3.5.4).
 * Searches depth-first within an f-cost contour bound (f = g + h <= bound),
 * widening bound to the minimum pruned f-value on each reset.
 *
 * Memory models:
 *   - loopGuard = false (Pure Tree): O(d) stack memory; backtracked nodes are
 *     marked FORGOTTEN so the fog of war closes behind the scout.
 *   - loopGuard = true (Open-terrain transposition guard): uses per-iteration
 *     best-g pruning plus minimum contour step widening with branch-and-bound
 *     incumbent tightening so real-valued continuous costs finish cleanly
 *     without losing exact optimality.
 */
export function runIDAStar(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  loopGuard = !grid.treeLike,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;

  const evalH = (idx) => computeHeuristic(grid, heuristic, idx, goal);

  let expanded = 0;
  let generated = 0;
  let steps = 0;
  let iteration = 0;
  let bound = evalH(start);
  let bestSolutionPath = null;
  let bestSolutionCost = Infinity;
  let stepLimitHit = false;

  if (start === goal) {
    recorder.setTile(start, CELL_STATE.EXPLORED, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });
    recorder.recordStep({
      activeCell: start,
      activePath: [start],
      expanded: 0,
      generated: 1,
      frontierSize: 0,
      reachedSize: 0,
      currentMemory: 1,
      currentCost: 0,
      iteration: 1,
      bound: 0,
      statusText: 'Goal reached at camp',
    });
    return {
      algorithmId: 'idastar',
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
      trace: recorder.buildTrace(),
    };
  }

  // On open weighted terrains (loopGuard = true), continuous edge weights create
  // dozens of +0.05 contours. Widening by at least 2.0 while tightening the active
  // bound whenever a solution is found preserves exact optimality in 5-8 crisp waves.
  const minContourDelta = loopGuard ? 2.0 : 0;

  while (Number.isFinite(bound)) {
    iteration++;
    if (iteration > 1) {
      recorder.forgetAllActive();
      recorder.recordStep({
        activeCell: start,
        activePath: null,
        expanded,
        generated,
        frontierSize: 0,
        reachedSize: 0,
        currentMemory: 0,
        currentCost: 0,
        iteration,
        bound,
        isReset: true,
        statusText: `Contour exceeded - memory cleared, raising f-bound to ${bound.toFixed(1)}`,
      });
    }

    let activeBound = bound;
    let nextBound = Infinity;
    const onPath = new Set([start]);
    const path = [start];
    const bestG = loopGuard ? new Map([[start, 0]]) : null;

    const h0 = evalH(start);
    generated++;
    recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: h0, f: h0, depth: 0, parent: -1 });

    const stack = [{
      idx: start,
      g: 0,
      h: h0,
      f: h0,
      depth: 0,
      nbrs: null,
      nextChild: 0,
    }];

    while (stack.length > 0) {
      if (steps >= MAX_MEMORY_BOUNDED_STEPS) {
        stepLimitHit = true;
        break;
      }

      const frame = stack[stack.length - 1];

      if (frame.nbrs === null) {
        if (frame.f > activeBound + EPS) {
          if (frame.f < nextBound) nextBound = frame.f;
          frame.nbrs = [];
        } else {
          expanded++;
          steps++;

          recorder.setTile(frame.idx, CELL_STATE.EXPLORED, {
            g: frame.g,
            h: frame.h,
            f: frame.f,
            depth: frame.depth,
            parent: stack.length > 1 ? stack[stack.length - 2].idx : -1,
          });

          if (frame.idx === goal) {
            if (frame.g < bestSolutionCost - EPS) {
              bestSolutionCost = frame.g;
              bestSolutionPath = path.slice();
            }
            const mem = loopGuard ? bestG.size : stack.length;
            recorder.recordStep({
              activeCell: frame.idx,
              activePath: bestSolutionPath,
              expanded,
              generated,
              frontierSize: stack.length,
              reachedSize: loopGuard ? bestG.size : 0,
              currentMemory: mem,
              currentCost: frame.g,
              iteration,
              bound: activeBound,
              statusText: minContourDelta === 0
                ? `Citadel reached inside f-contour ${activeBound.toFixed(1)}! Cost ${frame.g.toFixed(1)}`
                : `Route found (cost ${frame.g.toFixed(1)}) - tightening contour to verify optimality`,
            });

            if (minContourDelta === 0) {
              // Exact nextBound contour guarantees first goal hit is optimal!
              break;
            }
            // Tighten activeBound to strictly beat current bestSolutionCost
            activeBound = bestSolutionCost - EPS;
            frame.nbrs = [];
          } else {
            const rawNbrs = grid.neighbors(frame.idx, allowDiagonal);
            const ordered = [];
            for (let i = 0; i < rawNbrs.length; i++) {
              const { idx: nIdx, stepCost } = rawNbrs[i];
              if (onPath.has(nIdx)) continue;
              const ng = frame.g + stepCost;
              const nh = evalH(nIdx);
              const nf = ng + nh;
              ordered.push({ idx: nIdx, g: ng, h: nh, f: nf });
            }
            ordered.sort((a, b) => a.f - b.f || a.h - b.h);
            frame.nbrs = ordered;

            const mem = loopGuard ? bestG.size : stack.length;
            recorder.recordStep({
              activeCell: frame.idx,
              activePath: path,
              expanded,
              generated,
              frontierSize: stack.length,
              reachedSize: loopGuard ? bestG.size : 0,
              currentMemory: mem,
              currentCost: frame.g,
              iteration,
              bound: activeBound,
              statusText: `Wave #${iteration} (f <= ${activeBound.toFixed(1)}): at f = ${frame.f.toFixed(1)}`,
            });
          }
        }
      }

      let pushed = false;
      while (frame.nextChild < frame.nbrs.length) {
        const child = frame.nbrs[frame.nextChild++];
        if (onPath.has(child.idx)) continue;

        if (child.f > activeBound + EPS) {
          if (child.f < nextBound) nextBound = child.f;
          continue;
        }

        if (loopGuard) {
          const prevG = bestG.get(child.idx);
          if (prevG !== undefined && child.g >= prevG - EPS) continue;
          bestG.set(child.idx, child.g);
        }

        generated++;
        onPath.add(child.idx);
        path.push(child.idx);
        stack.push({
          idx: child.idx,
          g: child.g,
          h: child.h,
          f: child.f,
          depth: frame.depth + 1,
          nbrs: null,
          nextChild: 0,
        });

        recorder.setTile(child.idx, CELL_STATE.FRONTIER, {
          g: child.g,
          h: child.h,
          f: child.f,
          depth: frame.depth + 1,
          parent: frame.idx,
        });
        pushed = true;
        break;
      }

      if (!pushed) {
        stack.pop();
        onPath.delete(frame.idx);
        path.pop();

        if (!loopGuard) {
          recorder.setTile(frame.idx, CELL_STATE.FORGOTTEN);
          if (stack.length > 0) {
            steps++;
            const parentFrame = stack[stack.length - 1];
            recorder.recordStep({
              activeCell: parentFrame.idx,
              activePath: path,
              expanded,
              generated,
              frontierSize: stack.length,
              reachedSize: 0,
              currentMemory: stack.length,
              currentCost: parentFrame.g,
              iteration,
              bound: activeBound,
              statusText: `Backtracking - released tile from RAM (f-bound ${activeBound.toFixed(1)})`,
            });
          }
        }
      }
    }

    if (bestSolutionPath || stepLimitHit) {
      if (bestSolutionPath && minContourDelta > 0) {
        recorder.recordStep({
          activeCell: goal,
          activePath: bestSolutionPath,
          expanded,
          generated,
          frontierSize: 0,
          reachedSize: loopGuard ? bestG.size : 0,
          currentMemory: loopGuard ? bestG.size : bestSolutionPath.length,
          currentCost: bestSolutionCost,
          iteration,
          bound: bestSolutionCost,
          statusText: `Optimal route proven! Cost ${bestSolutionCost.toFixed(1)}`,
        });
      }
      break;
    }
    if (!Number.isFinite(nextBound)) break;
    bound = Math.max(nextBound, bound + minContourDelta);
  }

  const found = Boolean(bestSolutionPath);
  const path = found ? bestSolutionPath : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: start,
      activePath: null,
      expanded,
      generated,
      frontierSize: 0,
      reachedSize: 0,
      currentMemory: 0,
      currentCost: 0,
      iteration,
      bound: Number.isFinite(bound) ? bound : null,
      statusText: stepLimitHit
        ? `Stopped at ${MAX_MEMORY_BOUNDED_STEPS} steps (enable Loop Guard on open terrains)`
        : 'No path exists to the Citadel',
    });
  }

  return {
    algorithmId: 'idastar',
    found,
    cutoff: false,
    stepLimitHit,
    computeTimeMs: performance.now() - t0,
    path,
    pathCost,
    pathSteps: found ? path.length - 1 : 0,
    nodesExpanded: expanded,
    nodesGenerated: generated,
    peakMemory: recorder.peakMemory,
    trace: recorder.buildTrace(),
  };
}

/**
 * Recursive Best-First Search (RBFS, AIMA 4e Figure 3.22).
 * Linear-space O(bd) best-first search: tracks the best alternative f-value
 * from ancestors, unwinds & forgets the current subtree when f exceeds f_limit,
 * and backs up the forgotten subtree's best f-value so it can return later.
 *
 * When loopGuard = true (for open loopy 2D grids), a parent-aware transposition
 * table collapses redundant grid permutations while still permitting RBFS to
 * legitimately unwind and re-enter forgotten branches via their canonical parent.
 */
export function runRBFS(grid, {
  allowDiagonal = true,
  heuristic = 'octile',
  loopGuard = !grid.treeLike,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;

  const evalH = (idx) => computeHeuristic(grid, heuristic, idx, goal);

  let expanded = 0;
  let generated = 1;
  let steps = 0;
  let stepLimitHit = false;
  let activeNodesInMemory = 1;

  const onPath = new Set([start]);
  const activePath = [start];
  // Parent-aware best-g table: blocks redundant alternative grid paths while
  // allowing legitimate RBFS re-expansion along the same canonical parent edge.
  const bestParent = loopGuard ? new Map([[start, { g: 0, parent: -1 }]]) : null;

  const h0 = evalH(start);
  const root = { idx: start, g: 0, h: h0, f: h0, depth: 0, parent: -1 };
  recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: h0, f: h0, depth: 0, parent: -1 });

  function rbfs(node, fLimit) {
    if (steps >= MAX_MEMORY_BOUNDED_STEPS) {
      stepLimitHit = true;
      return { solution: null, bestF: Infinity };
    }

    expanded++;
    steps++;

    recorder.setTile(node.idx, CELL_STATE.EXPLORED, {
      g: node.g,
      h: node.h,
      f: node.f,
      depth: node.depth,
      parent: node.parent,
    });

    if (node.idx === goal) {
      recorder.recordStep({
        activeCell: node.idx,
        activePath,
        expanded,
        generated,
        frontierSize: activeNodesInMemory,
        reachedSize: bestParent ? bestParent.size : 0,
        currentMemory: activeNodesInMemory + (bestParent ? bestParent.size : 0),
        currentCost: node.g,
        bound: node.f,
        altBound: Number.isFinite(fLimit) ? fLimit : null,
        statusText: `Citadel reached! Optimal cost ${node.g.toFixed(1)}`,
      });
      return { solution: activePath.slice(), bestF: node.f };
    }

    const rawNbrs = grid.neighbors(node.idx, allowDiagonal);
    const successors = [];

    for (let i = 0; i < rawNbrs.length; i++) {
      const { idx: nIdx, stepCost } = rawNbrs[i];
      if (onPath.has(nIdx)) continue;
      const ng = node.g + stepCost;

      if (bestParent) {
        const entry = bestParent.get(nIdx);
        if (entry !== undefined) {
          const sameEdge = entry.parent === node.idx && Math.abs(ng - entry.g) <= EPS;
          if (!sameEdge && ng >= entry.g - EPS) continue;
        }
        bestParent.set(nIdx, { g: ng, parent: node.idx });
      }

      const nh = evalH(nIdx);
      const nf = Math.max(ng + nh, node.f);
      successors.push({
        idx: nIdx,
        g: ng,
        h: nh,
        f: nf,
        depth: node.depth + 1,
        parent: node.idx,
      });
      generated++;
      recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
        g: ng,
        h: nh,
        f: nf,
        depth: node.depth + 1,
        parent: node.idx,
      });
    }

    if (successors.length === 0) {
      recorder.recordStep({
        activeCell: node.idx,
        activePath,
        expanded,
        generated,
        frontierSize: activeNodesInMemory,
        reachedSize: bestParent ? bestParent.size : 0,
        currentMemory: activeNodesInMemory + (bestParent ? bestParent.size : 0),
        currentCost: node.g,
        bound: Infinity,
        altBound: Number.isFinite(fLimit) ? fLimit : null,
        statusText: 'Dead end - backing up f = INF',
      });
      return { solution: null, bestF: Infinity };
    }

    activeNodesInMemory += successors.length;

    recorder.recordStep({
      activeCell: node.idx,
      activePath,
      expanded,
      generated,
      frontierSize: activeNodesInMemory,
      reachedSize: bestParent ? bestParent.size : 0,
      currentMemory: activeNodesInMemory + (bestParent ? bestParent.size : 0),
      currentCost: node.g,
      bound: node.f,
      altBound: Number.isFinite(fLimit) ? fLimit : null,
      statusText: Number.isFinite(fLimit)
        ? `Exploring f = ${node.f.toFixed(1)} (alt limit ${fLimit.toFixed(1)})`
        : `Exploring f = ${node.f.toFixed(1)}`,
    });

    while (true) {
      if (steps >= MAX_MEMORY_BOUNDED_STEPS) {
        stepLimitHit = true;
        activeNodesInMemory -= successors.length;
        return { solution: null, bestF: Infinity };
      }

      successors.sort((a, b) => a.f - b.f || a.h - b.h);
      const best = successors[0];

      if (best.f > fLimit + EPS) {
        for (let i = 0; i < successors.length; i++) {
          if (!onPath.has(successors[i].idx)) {
            recorder.setTile(successors[i].idx, CELL_STATE.FORGOTTEN);
          }
        }
        activeNodesInMemory -= successors.length;
        steps++;
        recorder.recordStep({
          activeCell: node.idx,
          activePath,
          expanded,
          generated,
          frontierSize: activeNodesInMemory,
          reachedSize: bestParent ? bestParent.size : 0,
          currentMemory: activeNodesInMemory + (bestParent ? bestParent.size : 0),
          currentCost: node.g,
          bound: best.f,
          altBound: Number.isFinite(fLimit) ? fLimit : null,
          statusText: `Branch f = ${best.f.toFixed(1)} > alt ${fLimit.toFixed(1)} - unwinding & forgetting`,
        });
        return { solution: null, bestF: best.f };
      }

      const alternative = successors.length > 1 ? successors[1].f : Infinity;
      const nextLimit = Math.min(fLimit, alternative);

      onPath.add(best.idx);
      activePath.push(best.idx);
      const res = rbfs(best, nextLimit);
      onPath.delete(best.idx);
      activePath.pop();

      if (res.solution !== null || stepLimitHit) {
        activeNodesInMemory -= successors.length;
        return res;
      }

      best.f = res.bestF;
      recorder.setTile(best.idx, CELL_STATE.FORGOTTEN, { f: best.f });
    }
  }

  const outcome = rbfs(root, Infinity);
  const found = outcome.solution !== null;
  const path = found ? outcome.solution : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: start,
      activePath: null,
      expanded,
      generated,
      frontierSize: 0,
      reachedSize: bestParent ? bestParent.size : 0,
      currentMemory: bestParent ? bestParent.size : 0,
      currentCost: 0,
      statusText: stepLimitHit
        ? `Stopped at ${MAX_MEMORY_BOUNDED_STEPS} steps (enable Loop Guard on open terrains)`
        : 'No path exists to the Citadel',
    });
  }

  return {
    algorithmId: 'rbfs',
    found,
    cutoff: false,
    stepLimitHit,
    computeTimeMs: performance.now() - t0,
    path,
    pathCost,
    pathSteps: found ? path.length - 1 : 0,
    nodesExpanded: expanded,
    nodesGenerated: generated,
    peakMemory: recorder.peakMemory,
    trace: recorder.buildTrace(),
  };
}
