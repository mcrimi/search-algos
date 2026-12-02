import { CELL_STATE, computePathCost, reconstructPath } from '../grid.js';
import { SearchTraceRecorder } from './trace.js';

const MAX_TREE_STEPS = 12000;

/**
 * Depth-First Search (Graph Search with LIFO stack).
 * Always terminates on loopy 2D terrains while showing classic deep-diving,
 * suboptimal exploration and a lean frontier stack.
 */
export function runDFS(grid, { allowDiagonal = true } = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;

  const reached = new Set([start]);
  const parentMap = new Map([[start, -1]]);
  const stack = [{ idx: start, g: 0, depth: 0 }];
  const inFrontier = new Set([start]);

  let expanded = 0;
  let generated = 1;
  let found = false;

  recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });

  if (start === goal) {
    recorder.setTile(start, CELL_STATE.EXPLORED, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });
    recorder.recordStep({
      activeCell: start,
      activePath: [start],
      expanded: 0,
      generated: 1,
      frontierSize: 0,
      reachedSize: 1,
      currentMemory: 1,
      currentCost: 0,
      statusText: 'Goal reached at camp',
    });
    return {
      algorithmId: 'dfs',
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

  recorder.recordStep({
    activeCell: start,
    activePath: [start],
    expanded: 0,
    generated: 1,
    frontierSize: 1,
    reachedSize: 1,
    currentMemory: 1,
    currentCost: 0,
    statusText: 'Scout enters the first passage',
  });

  while (stack.length > 0) {
    const node = stack.pop();
    inFrontier.delete(node.idx);
    expanded++;

    recorder.setTile(node.idx, CELL_STATE.EXPLORED, {
      g: node.g,
      h: 0,
      f: node.depth,
      depth: node.depth,
      parent: parentMap.get(node.idx),
    });

    const curPath = reconstructPath(parentMap, node.idx);

    if (node.idx === goal) {
      found = true;
      recorder.recordStep({
        activeCell: node.idx,
        activePath: curPath,
        expanded,
        generated,
        frontierSize: inFrontier.size,
        reachedSize: reached.size,
        currentMemory: reached.size,
        currentCost: node.g,
        statusText: `Citadel found at depth ${node.depth} (cost ${node.g.toFixed(1)})`,
      });
      break;
    }

    const nbrs = grid.neighbors(node.idx, allowDiagonal);
    // Push in reverse so primary cardinal directions pop first deterministically
    for (let i = nbrs.length - 1; i >= 0; i--) {
      const { idx: nIdx, stepCost } = nbrs[i];
      if (reached.has(nIdx)) continue;
      reached.add(nIdx);
      parentMap.set(nIdx, node.idx);
      const newG = node.g + stepCost;
      const newDepth = node.depth + 1;
      stack.push({ idx: nIdx, g: newG, depth: newDepth });
      inFrontier.add(nIdx);
      generated++;

      recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
        g: newG,
        h: 0,
        f: newDepth,
        depth: newDepth,
        parent: node.idx,
      });
    }

    recorder.recordStep({
      activeCell: node.idx,
      activePath: curPath,
      expanded,
      generated,
      frontierSize: inFrontier.size,
      reachedSize: reached.size,
      currentMemory: reached.size,
      currentCost: node.g,
      statusText: `Diving to depth ${node.depth}`,
    });
  }

  const path = found ? reconstructPath(parentMap, goal) : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: -1,
      activePath: null,
      expanded,
      generated,
      frontierSize: 0,
      reachedSize: reached.size,
      currentMemory: reached.size,
      currentCost: 0,
      statusText: 'All passages explored - no path exists',
    });
  }

  return {
    algorithmId: 'dfs',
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

/**
 * Shared Depth-Limited Search pass (AIMA 4e, Figure 3.12).
 * Supports two memory models:
 *   - loopGuard = false (Tree / Path-Only): O(d) memory! Backtracked tiles are
 *     explicitly marked FORGOTTEN so the fog of war rolls back over abandoned tunnels.
 *   - loopGuard = true  (Per-iteration best-depth): prevents b^d grid-loop blowup
 *     on wide open maps, while still clearing all memory between IDS iterations.
 */
function runDLSPass(grid, recorder, {
  limit,
  allowDiagonal,
  loopGuard,
  iterationLabel,
  counters,
  maxSteps,
  knownMinDepth = null,
}) {
  const start = grid.start;
  const goal = grid.goal;

  const onPath = new Set([start]);
  const path = [start];
  const bestDepth = loopGuard ? new Map([[start, 0]]) : null;

  // Iterative DFS frame stack: each frame owns its child iterator index
  const stack = [{
    idx: start,
    g: 0,
    depth: 0,
    nbrs: null,
    nextChild: 0,
  }];

  let cutoffOccurred = false;
  let foundPath = null;
  let foundCost = Infinity;
  let stepLimitHit = false;

  counters.generated++;
  recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });

  if (start === goal) {
    recorder.setTile(start, CELL_STATE.EXPLORED, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });
    recorder.recordStep({
      activeCell: start,
      activePath: [start],
      expanded: counters.expanded,
      generated: counters.generated,
      frontierSize: 1,
      reachedSize: bestDepth ? bestDepth.size : 0,
      currentMemory: bestDepth ? bestDepth.size : 1,
      currentCost: 0,
      iteration: iterationLabel,
      bound: limit,
      statusText: 'Goal reached at camp',
    });
    return { foundPath: [start], foundCost: 0, cutoffOccurred: false, stepLimitHit: false };
  }

  while (stack.length > 0) {
    if (counters.steps >= maxSteps) {
      stepLimitHit = true;
      break;
    }

    const frame = stack[stack.length - 1];

    // First entry into this frame
    if (frame.nbrs === null) {
      counters.expanded++;
      counters.steps++;

      recorder.setTile(frame.idx, CELL_STATE.EXPLORED, {
        g: frame.g,
        h: 0,
        f: frame.depth,
        depth: frame.depth,
        parent: stack.length > 1 ? stack[stack.length - 2].idx : -1,
      });

      if (frame.idx === goal) {
        foundPath = path.slice();
        foundCost = frame.g;
        const mem = loopGuard ? bestDepth.size : stack.length;
        recorder.recordStep({
          activeCell: frame.idx,
          activePath: foundPath,
          expanded: counters.expanded,
          generated: counters.generated,
          frontierSize: stack.length,
          reachedSize: loopGuard ? bestDepth.size : 0,
          currentMemory: mem,
          currentCost: frame.g,
          iteration: iterationLabel,
          bound: limit,
          statusText: `Citadel found at depth ${frame.depth} (limit ${limit})`,
        });
        break;
      }

      if (frame.depth >= limit) {
        cutoffOccurred = true;
        frame.nbrs = [];
      } else {
        frame.nbrs = grid.neighbors(frame.idx, allowDiagonal);
      }

      const mem = loopGuard ? bestDepth.size : stack.length;
      recorder.recordStep({
        activeCell: frame.idx,
        activePath: path,
        expanded: counters.expanded,
        generated: counters.generated,
        frontierSize: stack.length,
        reachedSize: loopGuard ? bestDepth.size : 0,
        currentMemory: mem,
        currentCost: frame.g,
        iteration: iterationLabel,
        bound: limit,
        statusText: frame.depth >= limit
          ? `Hit depth limit L = ${limit} - turning back`
          : `Scouting depth ${frame.depth} / ${limit}`,
      });
    }

    // Try advancing to next unvisited neighbor
    let pushed = false;
    while (frame.nextChild < frame.nbrs.length) {
      const { idx: nIdx, stepCost } = frame.nbrs[frame.nextChild++];
      if (onPath.has(nIdx)) continue;

      const nextDepth = frame.depth + 1;
      if (loopGuard) {
        // In loop-guarded IDS, skip any cell already proven reachable at an earlier depth
        if (knownMinDepth) {
          const prevKnown = knownMinDepth.get(nIdx);
          if (prevKnown !== undefined && nextDepth > prevKnown) continue;
        }
        const prevD = bestDepth.get(nIdx);
        if (prevD !== undefined && nextDepth >= prevD) continue;
        bestDepth.set(nIdx, nextDepth);
        if (knownMinDepth) {
          const prevKnown = knownMinDepth.get(nIdx);
          if (prevKnown === undefined || nextDepth < prevKnown) {
            knownMinDepth.set(nIdx, nextDepth);
          }
        }
      }

      const nextG = frame.g + stepCost;
      counters.generated++;
      onPath.add(nIdx);
      path.push(nIdx);
      stack.push({
        idx: nIdx,
        g: nextG,
        depth: nextDepth,
        nbrs: null,
        nextChild: 0,
      });

      recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
        g: nextG,
        h: 0,
        f: nextDepth,
        depth: nextDepth,
        parent: frame.idx,
      });
      pushed = true;
      break;
    }

    if (!pushed) {
      // Backtrack: pop frame from stack
      stack.pop();
      onPath.delete(frame.idx);
      path.pop();

      // In pure tree mode, backtracking releases this tile from memory (fog closes back in!)
      if (!loopGuard) {
        recorder.setTile(frame.idx, CELL_STATE.FORGOTTEN);
        if (stack.length > 0) {
          counters.steps++;
          const parentFrame = stack[stack.length - 1];
          recorder.recordStep({
            activeCell: parentFrame.idx,
            activePath: path,
            expanded: counters.expanded,
            generated: counters.generated,
            frontierSize: stack.length,
            reachedSize: 0,
            currentMemory: stack.length,
            currentCost: parentFrame.g,
            iteration: iterationLabel,
            bound: limit,
            statusText: `Backtracking - freed tile from memory (depth ${parentFrame.depth})`,
          });
        }
      }
    }
  }

  return { foundPath, foundCost, cutoffOccurred, stepLimitHit };
}

/**
 * Depth-Limited Search (AIMA 4e, Section 3.4.4).
 */
export function runDLS(grid, {
  allowDiagonal = true,
  depthLimit = 18,
  loopGuard = !grid.treeLike,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const counters = { expanded: 0, generated: 0, steps: 0 };

  const res = runDLSPass(grid, recorder, {
    limit: depthLimit,
    allowDiagonal,
    loopGuard,
    iterationLabel: 1,
    counters,
    maxSteps: MAX_TREE_STEPS,
  });

  const found = Boolean(res.foundPath);
  const path = found ? res.foundPath : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: grid.start,
      activePath: null,
      expanded: counters.expanded,
      generated: counters.generated,
      frontierSize: 0,
      reachedSize: 0,
      currentMemory: 0,
      currentCost: 0,
      iteration: 1,
      bound: depthLimit,
      statusText: res.stepLimitHit
        ? `Stopped at ${MAX_TREE_STEPS} steps (loopy terrain in tree mode)`
        : res.cutoffOccurred
          ? `Cutoff at depth limit L = ${depthLimit} - raise L to search deeper`
          : 'No path exists within the terrain',
    });
  }

  return {
    algorithmId: 'dls',
    found,
    cutoff: !found && res.cutoffOccurred && !res.stepLimitHit,
    stepLimitHit: res.stepLimitHit,
    computeTimeMs: performance.now() - t0,
    path,
    pathCost,
    pathSteps: found ? path.length - 1 : 0,
    nodesExpanded: counters.expanded,
    nodesGenerated: counters.generated,
    peakMemory: recorder.peakMemory,
    trace: recorder.buildTrace(),
  };
}

/**
 * Iterative Deepening Depth-First Search (AIMA 4e, Figure 3.12).
 * Repeats DLS for limit L = 0, 1, 2, ... wiping memory and rolling the fog
 * of war back between iterations.
 */
export function runIDS(grid, {
  allowDiagonal = true,
  loopGuard = !grid.treeLike,
  maxDepth = 80,
} = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const counters = { expanded: 0, generated: 0, steps: 0 };
  const knownMinDepth = loopGuard ? new Map([[grid.start, 0]]) : null;

  let foundPath = null;
  let stepLimitHit = false;
  let finalLimit = 0;

  for (let limit = 0; limit <= maxDepth; limit++) {
    finalLimit = limit;
    if (limit > 0) {
      recorder.forgetAllActive();
      recorder.recordStep({
        activeCell: grid.start,
        activePath: null,
        expanded: counters.expanded,
        generated: counters.generated,
        frontierSize: 0,
        reachedSize: 0,
        currentMemory: 0,
        currentCost: 0,
        iteration: limit + 1,
        bound: limit,
        isReset: true,
        statusText: `Depth ${limit - 1} exhausted - memory cleared, starting wave L = ${limit}`,
      });
    }

    const res = runDLSPass(grid, recorder, {
      limit,
      allowDiagonal,
      loopGuard,
      iterationLabel: limit + 1,
      counters,
      maxSteps: MAX_TREE_STEPS,
      knownMinDepth,
    });

    if (res.foundPath) {
      foundPath = res.foundPath;
      break;
    }
    if (res.stepLimitHit) {
      stepLimitHit = true;
      break;
    }
    if (!res.cutoffOccurred) {
      // Exhausted entire connected component without hitting depth limit
      break;
    }
  }

  const found = Boolean(foundPath);
  const path = found ? foundPath : [];
  const pathCost = found ? computePathCost(grid, path) : Infinity;

  if (!found) {
    recorder.recordStep({
      activeCell: grid.start,
      activePath: null,
      expanded: counters.expanded,
      generated: counters.generated,
      frontierSize: 0,
      reachedSize: 0,
      currentMemory: 0,
      currentCost: 0,
      iteration: finalLimit + 1,
      bound: finalLimit,
      statusText: stepLimitHit
        ? `Stopped at ${MAX_TREE_STEPS} steps (enable Loop Guard on open terrains)`
        : 'Exhausted all reachable terrain - no path exists',
    });
  }

  return {
    algorithmId: 'ids',
    found,
    cutoff: false,
    stepLimitHit,
    computeTimeMs: performance.now() - t0,
    path,
    pathCost,
    pathSteps: found ? path.length - 1 : 0,
    nodesExpanded: counters.expanded,
    nodesGenerated: counters.generated,
    peakMemory: recorder.peakMemory,
    trace: recorder.buildTrace(),
  };
}
