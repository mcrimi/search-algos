import { CELL_STATE, computePathCost } from '../grid.js';
import { MinHeap } from './priority-queue.js';
import { SearchTraceRecorder } from './trace.js';

/**
 * Bidirectional Best-First Search (AIMA 4e, Figure 3.14 - BIBF-SEARCH).
 * Runs two simultaneous Uniform-Cost scouts:
 *   - Forward scout (Camp -> Citadel)
 *   - Backward scout (Citadel -> Camp)
 * Terminates cleanly when the best known rendezvous path cost mu satisfies
 *   mu <= min(f_F) + min(f_B), guaranteeing optimality on weighted terrain.
 */
export function runBidirectional(grid, { allowDiagonal = true } = {}) {
  const t0 = performance.now();
  const recorder = new SearchTraceRecorder(grid);
  const start = grid.start;
  const goal = grid.goal;

  const parentF = new Map([[start, -1]]);
  const parentB = new Map([[goal, -1]]);
  const bestGF = new Map([[start, 0]]);
  const bestGB = new Map([[goal, 0]]);
  const closedF = new Set();
  const closedB = new Set();
  const frontierActiveF = new Set([start]);
  const frontierActiveB = new Set([goal]);

  let seq = 0;
  const cmp = (a, b) => {
    const d = a.g - b.g;
    if (Math.abs(d) > 1e-9) return d;
    return a.seq - b.seq;
  };
  const heapF = new MinHeap(cmp);
  const heapB = new MinHeap(cmp);

  heapF.push({ idx: start, g: 0, depth: 0, seq: seq++ });
  heapB.push({ idx: goal, g: 0, depth: 0, seq: seq++ });

  let expanded = 0;
  let generated = 2;
  let bestMu = Infinity;
  let meetingCell = -1;
  let lastF = start;
  let lastB = goal;

  recorder.setTile(start, CELL_STATE.FRONTIER, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });
  recorder.setTile(goal, CELL_STATE.FRONTIER_B, { g: 0, h: 0, f: 0, depth: 0, parent: -1 });

  if (start === goal) {
    recorder.recordStep({
      activeCell: start,
      activeCellB: goal,
      activeSide: 0,
      expanded: 0,
      generated: 1,
      frontierSize: 0,
      reachedSize: 1,
      currentMemory: 1,
      currentCost: 0,
      statusText: 'Both scouts meet at camp',
    });
    return {
      algorithmId: 'bidirectional',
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
    activeCellB: goal,
    activeSide: 0,
    expanded: 0,
    generated: 2,
    frontierSize: 2,
    reachedSize: 2,
    currentMemory: 2,
    currentCost: 0,
    statusText: 'Twin scouts depart Camp and Citadel',
  });

  // Helper to peek valid top g from a lazy heap
  const peekValidG = (heap, closed, bestG) => {
    while (!heap.isEmpty()) {
      const top = heap.peek();
      if (closed.has(top.idx) || top.g > bestG.get(top.idx) + 1e-9) {
        heap.pop();
      } else {
        return top.g;
      }
    }
    return Infinity;
  };

  // Note on asymmetric terrain costs:
  // In a directed graph where edge cost(u->v) = dist * terrainCost(v),
  // the backward search traverses reversed edges (v <- u) whose forward cost is edgeCost(u, v).
  // So backward step from v to u pays grid.edgeCost(u, v) = dist * terrainCost(v)!
  // That guarantees gF(m) + gB(m) equals the EXACT forward path cost from start to goal through m!

  while (!heapF.isEmpty() && !heapB.isEmpty()) {
    const minF = peekValidG(heapF, closedF, bestGF);
    const minB = peekValidG(heapB, closedB, bestGB);
    if (!Number.isFinite(minF) || !Number.isFinite(minB)) break;

    if (bestMu <= minF + minB + 1e-9) {
      break;
    }

    const expandForward = minF <= minB;
    if (expandForward) {
      const node = heapF.pop();
      frontierActiveF.delete(node.idx);
      closedF.add(node.idx);
      expanded++;
      lastF = node.idx;

      recorder.setTile(node.idx, CELL_STATE.EXPLORED, {
        g: node.g,
        h: 0,
        f: node.g,
        depth: node.depth,
        parent: parentF.get(node.idx),
      });

      if (bestGB.has(node.idx)) {
        const total = node.g + bestGB.get(node.idx);
        if (total < bestMu) {
          bestMu = total;
          meetingCell = node.idx;
        }
      }

      const nbrs = grid.neighbors(node.idx, allowDiagonal);
      for (let i = 0; i < nbrs.length; i++) {
        const { idx: nIdx, stepCost } = nbrs[i];
        const newG = node.g + stepCost;
        const prevG = bestGF.get(nIdx);
        if (prevG !== undefined && newG >= prevG - 1e-9) continue;

        bestGF.set(nIdx, newG);
        parentF.set(nIdx, node.idx);
        heapF.push({ idx: nIdx, g: newG, depth: node.depth + 1, seq: seq++ });
        frontierActiveF.add(nIdx);
        generated++;

        if (bestGB.has(nIdx)) {
          const total = newG + bestGB.get(nIdx);
          if (total < bestMu) {
            bestMu = total;
            meetingCell = nIdx;
          }
        }

        if (!closedB.has(nIdx) && !frontierActiveB.has(nIdx)) {
          recorder.setTile(nIdx, CELL_STATE.FRONTIER, {
            g: newG,
            h: 0,
            f: newG,
            depth: node.depth + 1,
            parent: node.idx,
          });
        }
      }

      const mem = bestGF.size + bestGB.size;
      recorder.recordStep({
        activeCell: lastF,
        activeCellB: lastB,
        activeSide: 0,
        expanded,
        generated,
        frontierSize: frontierActiveF.size + frontierActiveB.size,
        reachedSize: mem,
        currentMemory: mem,
        currentCost: Number.isFinite(bestMu) ? bestMu : node.g,
        statusText: Number.isFinite(bestMu)
          ? `Rendezvous found (cost ${bestMu.toFixed(1)}), verifying optimality`
          : `Camp scout expanding g = ${node.g.toFixed(1)}`,
      });
    } else {
      const node = heapB.pop();
      frontierActiveB.delete(node.idx);
      closedB.add(node.idx);
      expanded++;
      lastB = node.idx;

      recorder.setTile(node.idx, CELL_STATE.EXPLORED_B, {
        g: node.g,
        h: 0,
        f: node.g,
        depth: node.depth,
        parent: parentB.get(node.idx),
      });

      if (bestGF.has(node.idx)) {
        const total = bestGF.get(node.idx) + node.g;
        if (total < bestMu) {
          bestMu = total;
          meetingCell = node.idx;
        }
      }

      const nbrs = grid.neighbors(node.idx, allowDiagonal);
      for (let i = 0; i < nbrs.length; i++) {
        const { idx: nIdx } = nbrs[i];
        // Reversed edge cost: moving forward from nIdx -> node.idx enters node.idx
        const revStepCost = grid.edgeCost(nIdx, node.idx);
        const newG = node.g + revStepCost;
        const prevG = bestGB.get(nIdx);
        if (prevG !== undefined && newG >= prevG - 1e-9) continue;

        bestGB.set(nIdx, newG);
        parentB.set(nIdx, node.idx);
        heapB.push({ idx: nIdx, g: newG, depth: node.depth + 1, seq: seq++ });
        frontierActiveB.add(nIdx);
        generated++;

        if (bestGF.has(nIdx)) {
          const total = bestGF.get(nIdx) + newG;
          if (total < bestMu) {
            bestMu = total;
            meetingCell = nIdx;
          }
        }

        if (!closedF.has(nIdx) && !frontierActiveF.has(nIdx)) {
          recorder.setTile(nIdx, CELL_STATE.FRONTIER_B, {
            g: newG,
            h: 0,
            f: newG,
            depth: node.depth + 1,
            parent: node.idx,
          });
        }
      }

      const mem = bestGF.size + bestGB.size;
      recorder.recordStep({
        activeCell: lastF,
        activeCellB: lastB,
        activeSide: 1,
        expanded,
        generated,
        frontierSize: frontierActiveF.size + frontierActiveB.size,
        reachedSize: mem,
        currentMemory: mem,
        currentCost: Number.isFinite(bestMu) ? bestMu : node.g,
        statusText: Number.isFinite(bestMu)
          ? `Rendezvous found (cost ${bestMu.toFixed(1)}), verifying optimality`
          : `Citadel scout expanding g = ${node.g.toFixed(1)}`,
      });
    }
  }

  const found = meetingCell !== -1;
  let path = [];
  if (found) {
    // Reconstruct start -> meetingCell
    const left = [];
    let cur = meetingCell;
    const seen = new Set();
    while (cur !== undefined && cur !== -1 && !seen.has(cur)) {
      seen.add(cur);
      left.push(cur);
      cur = parentF.get(cur);
    }
    left.reverse();

    // Reconstruct meetingCell -> goal
    const right = [];
    cur = parentB.get(meetingCell);
    while (cur !== undefined && cur !== -1 && !seen.has(cur)) {
      seen.add(cur);
      right.push(cur);
      cur = parentB.get(cur);
    }
    path = left.concat(right);

    const finalCost = computePathCost(grid, path);
    const mem = bestGF.size + bestGB.size;
    recorder.recordStep({
      activeCell: meetingCell,
      activeCellB: meetingCell,
      activeSide: 0,
      expanded,
      generated,
      frontierSize: frontierActiveF.size + frontierActiveB.size,
      reachedSize: mem,
      currentMemory: mem,
      currentCost: finalCost,
      statusText: `Scouts linked up! Optimal cost ${finalCost.toFixed(1)}`,
    });
  } else {
    const mem = bestGF.size + bestGB.size;
    recorder.recordStep({
      activeCell: -1,
      activeCellB: -1,
      activeSide: 0,
      expanded,
      generated,
      frontierSize: 0,
      reachedSize: mem,
      currentMemory: mem,
      currentCost: 0,
      statusText: 'Scouts could not connect - no path exists',
    });
  }

  const pathCost = found ? computePathCost(grid, path) : Infinity;

  return {
    algorithmId: 'bidirectional',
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
