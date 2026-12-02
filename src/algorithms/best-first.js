import { CELL_STATE, computeHeuristic, computePathCost, reconstructPath } from '../grid.js';
import { MinHeap } from './priority-queue.js';
import { SearchTraceRecorder } from './trace.js';

/**
 * Unified Best-First Search (AIMA 4e, Figure 3.7).
 * Parameterized by evaluation strategy to cover:
 *   - bfs        : FIFO queue (f = depth), early goal test on generation (AIMA Fig. 3.9)
 *   - ucs        : Priority queue by g(n), late goal test on expansion
 *   - greedy     : Priority queue by h(n)
 *   - astar      : Priority queue by f(n) = g(n) + h(n), tie-break by lower h(n)
 *   - weighted   : Priority queue by f(n) = g(n) + W * h(n)
 */
export function runBestFirst(grid, {
  mode = 'astar',
  allowDiagonal = true,
  heuristic = 'octile',
  weight = 2.0,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;

  const useHeuristic = mode === 'greedy' || mode === 'astar' || mode === 'weighted';
  const w = mode === 'weighted' ? weight : 1.0;
  const evalH = (idx) => (useHeuristic ? computeHeuristic(grid, heuristic, idx, goal) : 0);

  const evalF = (g, h, depth) => {
    switch (mode) {
      case 'bfs':
        return depth;
      case 'ucs':
        return g;
      case 'greedy':
        return h;
      case 'astar':
        return g + h;
      case 'weighted':
        return g + w * h;
      default:
        return g + h;
    }
  };

  let seq = 0;
  const parentMap = new Map();
  const bestG = new Map();
  const closedSet = new Set();
  const inFrontier = new Set();

  const h0 = evalH(start);
  const f0 = evalF(0, h0, 0);
  bestG.set(start, 0);
  parentMap.set(start, -1);

  let expanded = 0;
  let generated = 1;

  recorder.setTile(start, CELL_STATE.FRONTIER, {
    g: 0,
    h: h0,
    f: f0,
    depth: 0,
    parent: -1,
  });

  // Trivial start === goal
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
      statusText: 'Goal reached at camp',
    });
    return {
      algorithmId: mode,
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

  // BFS uses a true O(1) FIFO queue; all others use a binary MinHeap.
  let fifoQueue = null;
  let fifoHead = 0;
  let heap = null;

  if (mode === 'bfs') {
    fifoQueue = [{ idx: start, g: 0, h: h0, f: f0, depth: 0 }];
  } else {
    heap = new MinHeap((a, b) => {
      const diff = a.f - b.f;
      if (Math.abs(diff) > 1e-9) return diff;
      // Tie-break in favor of smaller h (deeper / closer to goal) for informed search
      if (useHeuristic) {
        const hDiff = a.h - b.h;
        if (Math.abs(hDiff) > 1e-9) return hDiff;
      }
      return a.seq - b.seq;
    });
    heap.push({ idx: start, g: 0, h: h0, f: f0, depth: 0, seq: seq++ });
  }
  inFrontier.add(start);

  recorder.recordStep({
    activeCell: start,
    expanded: 0,
    generated: 1,
    frontierSize: 1,
    reachedSize: 1,
    currentMemory: 1,
    currentCost: 0,
    statusText: 'Scout departs camp',
  });

  let found = false;

  while (mode === 'bfs' ? fifoHead < fifoQueue.length : !heap.isEmpty()) {
    const node = mode === 'bfs' ? fifoQueue[fifoHead++] : heap.pop();

    // Skip stale entries in lazy-update heap
    if (mode !== 'bfs') {
      if (closedSet.has(node.idx)) continue;
      if (node.g > bestG.get(node.idx) + 1e-9) continue;
    }

    inFrontier.delete(node.idx);
    closedSet.add(node.idx);
    expanded++;

    recorder.setTile(node.idx, CELL_STATE.EXPLORED, {
      g: node.g,
      h: node.h,
      f: node.f,
      depth: node.depth,
      parent: parentMap.get(node.idx),
    });

    // Late goal test (required for optimality in UCS, A*, Weighted A*, and Greedy)
    if (node.idx === goal) {
      found = true;
      recorder.recordStep({
        activeCell: node.idx,
        expanded,
        generated,
        frontierSize: inFrontier.size,
        reachedSize: bestG.size,
        currentMemory: bestG.size,
        currentCost: node.g,
        statusText: `Citadel reached! Path cost ${node.g.toFixed(1)}`,
      });
      break;
    }

    const nbrs = grid.neighbors(node.idx, allowDiagonal);
    let earlyFound = false;

    for (let i = 0; i < nbrs.length; i++) {
      const { idx: nIdx, stepCost } = nbrs[i];
      const newG = node.g + stepCost;
      const newDepth = node.depth + 1;

      if (mode === 'bfs') {
        if (bestG.has(nIdx)) continue;
        bestG.set(nIdx, newG);
        parentMap.set(nIdx, node.idx);
        generated++;

        if (nIdx === goal) {
          // AIMA Fig. 3.9 early goal test for BFS
          recorder.setTile(nIdx, CELL_STATE.EXPLORED, {
            g: newG,
            h: 0,
            f: newDepth,
            depth: newDepth,
            parent: node.idx,
          });
          found = true;
          earlyFound = true;
          recorder.recordStep({
            activeCell: nIdx,
            expanded,
            generated,
            frontierSize: inFrontier.size,
            reachedSize: bestG.size,
            currentMemory: bestG.size,
            currentCost: newG,
            statusText: `Citadel spotted at depth ${newDepth}! Cost ${newG.toFixed(1)}`,
          });
          break;
        }

        fifoQueue.push({ idx: nIdx, g: newG, h: 0, f: newDepth, depth: newDepth });
        inFrontier.add(nIdx);
        recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
          g: newG,
          h: 0,
          f: newDepth,
          depth: newDepth,
          parent: node.idx,
        });
      } else {
        const prevG = bestG.get(nIdx);
        // For greedy, only expand each state once; for UCS/A*/Weighted A*, reopen if strictly better g
        if (mode === 'greedy' && prevG !== undefined) continue;
        if (prevG !== undefined && newG >= prevG - 1e-9) continue;

        bestG.set(nIdx, newG);
        parentMap.set(nIdx, node.idx);
        // If a node in closedSet is reopened (possible with inadmissible heuristic or Weighted A*)
        if (closedSet.has(nIdx)) {
          closedSet.delete(nIdx);
        }

        const nh = evalH(nIdx);
        const nf = evalF(newG, nh, newDepth);
        heap.push({ idx: nIdx, g: newG, h: nh, f: nf, depth: newDepth, seq: seq++ });
        inFrontier.add(nIdx);
        generated++;

        recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
          g: newG,
          h: nh,
          f: nf,
          depth: newDepth,
          parent: node.idx,
        });
      }
    }

    if (earlyFound) break;

    recorder.recordStep({
      activeCell: node.idx,
      expanded,
      generated,
      frontierSize: inFrontier.size,
      reachedSize: bestG.size,
      currentMemory: bestG.size,
      currentCost: node.g,
      statusText:
        mode === 'bfs'
          ? `Expanding depth ${node.depth}`
          : mode === 'ucs'
            ? `Expanding g = ${node.g.toFixed(1)}`
            : mode === 'greedy'
              ? `Chasing h = ${node.h.toFixed(1)}`
              : `Expanding f = ${node.f.toFixed(1)} (g ${node.g.toFixed(1)} + h ${node.h.toFixed(1)})`,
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
      statusText: 'No path exists to the Citadel',
    });
  }

  return {
    algorithmId: mode,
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
    trace: recorder.buildTrace(),
  };
}
