import assert from 'node:assert/strict';
import test from 'node:test';

import { ALGORITHMS, computeOptimalBaseline, getAlgorithm } from '../algorithms/index.js';
import { TraceReplayer } from '../algorithms/trace.js';
import { computePathCost } from '../grid.js';
import { buildTerrain, TERRAINS } from '../terrains.js';

function assertValidPath(grid, path, allowDiagonal) {
  assert.ok(Array.isArray(path) && path.length >= 1, 'path should be non-empty');
  assert.equal(path[0], grid.start, 'path must start at grid.start');
  assert.equal(path[path.length - 1], grid.goal, 'path must end at grid.goal');

  for (let i = 0; i < path.length; i++) {
    assert.ok(grid.isPassable(path[i]), `tile ${path[i]} on path must be passable`);
    if (i > 0) {
      const nbrs = grid.neighbors(path[i - 1], allowDiagonal).map((n) => n.idx);
      assert.ok(
        nbrs.includes(path[i]),
        `step ${path[i - 1]} -> ${path[i]} must be a valid neighbor (allowDiagonal=${allowDiagonal})`,
      );
    }
  }
}

test('Every preset terrain is solvable and optimal algorithms agree on exact optimal cost', () => {
  for (const terrainDef of TERRAINS) {
    const grid = buildTerrain(terrainDef.id, 909);
    for (const allowDiagonal of [true, false]) {
      const ucs = getAlgorithm('ucs').run(grid, { allowDiagonal });
      assert.ok(ucs.found, `UCS must solve ${terrainDef.id} (diag=${allowDiagonal})`);
      assertValidPath(grid, ucs.path, allowDiagonal);
      assert.ok(
        Math.abs(ucs.pathCost - computePathCost(grid, ucs.path)) < 1e-6,
        'UCS pathCost matches recomputed cost',
      );

      const bidir = getAlgorithm('bidirectional').run(grid, { allowDiagonal });
      assert.ok(bidir.found, `Bidirectional must solve ${terrainDef.id} (diag=${allowDiagonal})`);
      assertValidPath(grid, bidir.path, allowDiagonal);
      assert.ok(
        Math.abs(bidir.pathCost - ucs.pathCost) < 1e-5,
        `Bidirectional cost (${bidir.pathCost.toFixed(3)}) must equal UCS (${ucs.pathCost.toFixed(3)}) on ${terrainDef.id}`,
      );

      const astar = getAlgorithm('astar').run(grid, { allowDiagonal, heuristic: 'octile' });
      assert.ok(astar.found, `A* must solve ${terrainDef.id} (diag=${allowDiagonal})`);
      assertValidPath(grid, astar.path, allowDiagonal);
      assert.ok(
        Math.abs(astar.pathCost - ucs.pathCost) < 1e-5,
        `A* cost (${astar.pathCost.toFixed(3)}) must equal UCS (${ucs.pathCost.toFixed(3)}) on ${terrainDef.id}`,
      );
    }
  }
});

test('All 11 algorithms complete cleanly on their signature terrains', () => {
  for (const algo of ALGORITHMS) {
    const grid = buildTerrain(algo.signatureTerrain, 909);
    const res = algo.run(grid, {
      allowDiagonal: true,
      heuristic: 'octile',
      weight: 2.5,
      depthLimit: 20,
      loopGuard: !grid.treeLike,
    });

    assert.ok(res.found, `${algo.id} must find goal on ${algo.signatureTerrain} (stepLimitHit=${res.stepLimitHit}, cutoff=${res.cutoff})`);
    assert.ok(!res.stepLimitHit, `${algo.id} must not hit step cap on ${algo.signatureTerrain}`);
    assertValidPath(grid, res.path, true);
    assert.ok(res.trace.events.length > 0, `${algo.id} must record visual trace events`);

    // Verify TraceReplayer can scrub forward and backward accurately
    const replayer = new TraceReplayer(res.trace);
    const lastStep = res.trace.events.length - 1;
    replayer.seek(lastStep);
    const endMem = replayer.metrics.peakMemory;
    replayer.seek(Math.floor(lastStep / 2));
    replayer.seek(0);
    assert.equal(replayer.currentStep, 0);
    replayer.seek(lastStep);
    assert.equal(replayer.metrics.peakMemory, endMem);
  }
});

test('Textbook contrasts hold on signature terrains', () => {
  // 1. Mire & Road: BFS finds fewer or equal hops, but pays way more terrain cost than UCS
  {
    const grid = buildTerrain('mire-and-road');
    const bfs = getAlgorithm('bfs').run(grid, { allowDiagonal: true });
    const ucs = getAlgorithm('ucs').run(grid, { allowDiagonal: true });
    assert.ok(bfs.pathCost > ucs.pathCost * 1.4, `BFS (${bfs.pathCost.toFixed(1)}) should pay much more than UCS (${ucs.pathCost.toFixed(1)}) on mire-and-road`);
    assert.ok(bfs.pathSteps <= ucs.pathSteps, `BFS steps (${bfs.pathSteps}) should be <= UCS steps (${ucs.pathSteps})`);
  }

  // 2. Horseshoe Bastion: Greedy gets trapped and pays more than optimal A*
  {
    const grid = buildTerrain('horseshoe-bastion');
    const greedy = getAlgorithm('greedy').run(grid, { allowDiagonal: true, heuristic: 'octile' });
    const astar = getAlgorithm('astar').run(grid, { allowDiagonal: true, heuristic: 'octile' });
    assert.ok(greedy.pathCost > astar.pathCost + 1.0, `Greedy (${greedy.pathCost.toFixed(1)}) should be suboptimal vs A* (${astar.pathCost.toFixed(1)}) on horseshoe-bastion`);
  }

  // 3. Alpine Pass: A* expands significantly fewer nodes than UCS while achieving identical optimal cost
  {
    const grid = buildTerrain('mountain-pass');
    const ucs = getAlgorithm('ucs').run(grid, { allowDiagonal: true });
    const astar = getAlgorithm('astar').run(grid, { allowDiagonal: true, heuristic: 'octile' });
    assert.ok(Math.abs(astar.pathCost - ucs.pathCost) < 1e-5);
    assert.ok(astar.nodesExpanded < ucs.nodesExpanded * 0.65, `A* (${astar.nodesExpanded}) should expand much less than UCS (${ucs.nodesExpanded}) on mountain-pass`);
  }

  // 4. Twin Outposts: Bidirectional expands fewer nodes than single-source UCS
  {
    const grid = buildTerrain('twin-outposts');
    const ucs = getAlgorithm('ucs').run(grid, { allowDiagonal: true });
    const bidir = getAlgorithm('bidirectional').run(grid, { allowDiagonal: true });
    assert.ok(Math.abs(bidir.pathCost - ucs.pathCost) < 1e-5);
    assert.ok(bidir.nodesExpanded < ucs.nodesExpanded, `Bidirectional (${bidir.nodesExpanded}) should expand fewer nodes than UCS (${ucs.nodesExpanded})`);
  }

  // 5. Deep Catacombs: DLS with small L=8 hits cutoff; DLS with L=20 succeeds with low memory
  {
    const grid = buildTerrain('deep-catacombs');
    const dlsShort = getAlgorithm('dls').run(grid, { allowDiagonal: true, depthLimit: 8, loopGuard: false });
    assert.equal(dlsShort.found, false);
    assert.equal(dlsShort.cutoff, true, 'DLS(L=8) should report cutoff');

    const dlsOk = getAlgorithm('dls').run(grid, { allowDiagonal: true, depthLimit: 20, loopGuard: false });
    assert.equal(dlsOk.found, true, 'DLS(L=20) should find Citadel on deep-catacombs');
  }

  // 6. Branching Canyon: Pure Tree IDS finds optimal-depth solution with tiny O(bd) peak memory
  {
    const grid = buildTerrain('branching-canyon');
    const bfs = getAlgorithm('bfs').run(grid, { allowDiagonal: true });
    const ids = getAlgorithm('ids').run(grid, { allowDiagonal: true, loopGuard: false });
    assert.ok(ids.found, 'Pure tree IDS must solve branching-canyon');
    assert.equal(ids.pathSteps, bfs.pathSteps, `IDS steps (${ids.pathSteps}) must match BFS minimum depth (${bfs.pathSteps})`);
    assert.ok(ids.peakMemory < bfs.peakMemory * 0.5, `IDS peak memory (${ids.peakMemory}) must be far below BFS (${bfs.peakMemory})`);
  }

  // 7. Shattered Archipelago: Weighted A* expands fewer nodes than A* and respects W * C* bound
  {
    const grid = buildTerrain('shattered-archipelago');
    const astar = getAlgorithm('astar').run(grid, { allowDiagonal: true, heuristic: 'octile' });
    const w = 3.0;
    const weighted = getAlgorithm('weighted').run(grid, { allowDiagonal: true, heuristic: 'octile', weight: w });
    assert.ok(weighted.found);
    assert.ok(weighted.pathCost <= astar.pathCost * w + 1e-5, 'Weighted A* must stay within W * C*');
    assert.ok(weighted.nodesExpanded < astar.nodesExpanded, `Weighted A* (${weighted.nodesExpanded}) should expand fewer nodes than A* (${astar.nodesExpanded})`);
  }

  // 8. Forking Passes: Pure Tree IDA* and RBFS both find EXACT optimal cost with tiny O(bd) memory!
  {
    const grid = buildTerrain('forking-passes');
    const baseline = computeOptimalBaseline(grid, true);
    const astar = getAlgorithm('astar').run(grid, { allowDiagonal: true, heuristic: 'octile' });
    const idastar = getAlgorithm('idastar').run(grid, { allowDiagonal: true, heuristic: 'octile', loopGuard: false });
    const rbfs = getAlgorithm('rbfs').run(grid, { allowDiagonal: true, heuristic: 'octile', loopGuard: false });

    assert.ok(idastar.found, 'Pure tree IDA* must solve forking-passes');
    assert.ok(rbfs.found, 'Pure tree RBFS must solve forking-passes');
    assert.ok(Math.abs(idastar.pathCost - baseline.cost) < 1e-5, `IDA* (${idastar.pathCost.toFixed(2)}) must equal optimal (${baseline.cost.toFixed(2)})`);
    assert.ok(Math.abs(rbfs.pathCost - baseline.cost) < 1e-5, `RBFS (${rbfs.pathCost.toFixed(2)}) must equal optimal (${baseline.cost.toFixed(2)})`);
    assert.ok(idastar.peakMemory < astar.peakMemory, `IDA* peak mem (${idastar.peakMemory}) < A* (${astar.peakMemory})`);
    assert.ok(rbfs.peakMemory < astar.peakMemory, `RBFS peak mem (${rbfs.peakMemory}) < A* (${astar.peakMemory})`);
  }
});

test('IDA* and RBFS with Loop Guard match exact optimal cost across ALL open and tree terrains', () => {
  for (const terrainDef of TERRAINS) {
    const grid = buildTerrain(terrainDef.id, 909);
    const baseline = computeOptimalBaseline(grid, true);
    const idastar = getAlgorithm('idastar').run(grid, {
      allowDiagonal: true,
      heuristic: 'octile',
      loopGuard: !grid.treeLike,
    });
    assert.ok(idastar.found, `IDA* must solve ${terrainDef.id}`);
    assert.ok(
      Math.abs(idastar.pathCost - baseline.cost) < 1e-4,
      `IDA* cost (${idastar.pathCost.toFixed(3)}) must equal optimal (${baseline.cost.toFixed(3)}) on ${terrainDef.id}`,
    );

    const rbfs = getAlgorithm('rbfs').run(grid, {
      allowDiagonal: true,
      heuristic: 'octile',
      loopGuard: !grid.treeLike,
    });
    assert.ok(rbfs.found, `RBFS must solve ${terrainDef.id}`);
    assert.ok(
      Math.abs(rbfs.pathCost - baseline.cost) < 1e-4,
      `RBFS cost (${rbfs.pathCost.toFixed(3)}) must equal optimal (${baseline.cost.toFixed(3)}) on ${terrainDef.id}`,
    );
  }
});
