import assert from 'node:assert/strict';
import test from 'node:test';

import { runAnnealedBestFirst, runBudgetSweep } from '../algorithms/annealed.js';
import { ALGORITHMS, computeOptimalBaseline, getAlgorithm } from '../algorithms/index.js';
import { runNeuromodPhaseMap, runNeuromodSearch } from '../algorithms/neuromod.js';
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

test('Annealed Best-First reproduces UCS, A*, and Greedy limits and cools monotonically across drivers', () => {
  const grid = buildTerrain('mire-and-road');
  const ucs = getAlgorithm('ucs').run(grid, { allowDiagonal: true });
  const astar = getAlgorithm('astar').run(grid, { allowDiagonal: true, heuristic: 'octile' });

  // Limit 1: T pinned at 1.0 reproduces exact UCS optimal cost
  const hotOnly = runAnnealedBestFirst(grid, {
    allowDiagonal: true,
    heuristic: 'octile',
    driver: 'time',
    timeBudget: 1e6,
    minTemp: 1.0,
    thermalNoise: 0,
  });
  assert.ok(hotOnly.found);
  assertValidPath(grid, hotOnly.path, true);
  assert.ok(Math.abs(hotOnly.pathCost - ucs.pathCost) < 1e-5, 'T=1.0 limit matches UCS optimal cost');

  // Limit 2: T cooled immediately to floor 0.5 reproduces A* optimal cost
  const astarFloor = runAnnealedBestFirst(grid, {
    allowDiagonal: true,
    heuristic: 'octile',
    driver: 'time',
    timeBudget: 1,
    minTemp: 0.5,
    thermalNoise: 0,
  });
  assert.ok(astarFloor.found);
  assertValidPath(grid, astarFloor.path, true);
  assert.ok(Math.abs(astarFloor.pathCost - astar.pathCost) < 1e-5, 'T=0.5 floor matches A* optimal cost');

  // All drivers and schedules cool monotonically and find valid routes
  for (const driver of ['time', 'memory', 'hybrid']) {
    for (const schedule of ['cosine', 'exponential', 'linear']) {
      const res = runAnnealedBestFirst(grid, {
        allowDiagonal: true,
        heuristic: 'octile',
        driver,
        schedule,
        timeBudget: 140,
        memoryBudget: 210,
        minTemp: 0.0,
        thermalNoise: 0,
      });
      assert.ok(res.found, `Annealed (${driver}/${schedule}) must solve mire-and-road`);
      assertValidPath(grid, res.path, true);
      const hist = res.trace.memoryHistory;
      assert.ok(hist[0].temperature >= 0.99, 'starts hot near T=1');
      for (let i = 1; i < hist.length; i++) {
        assert.ok(
          hist[i].temperature <= hist[i - 1].temperature + 1e-9,
          `temperature must cool monotonically for ${driver}/${schedule}`,
        );
      }
    }
  }

  // Seeded Boltzmann thermal noise is deterministic and valid
  const boltz1 = runAnnealedBestFirst(grid, {
    driver: 'time',
    schedule: 'exponential',
    timeBudget: 160,
    thermalNoise: 1.0,
    noiseSeed: 123,
  });
  const boltz2 = runAnnealedBestFirst(grid, {
    driver: 'time',
    schedule: 'exponential',
    timeBudget: 160,
    thermalNoise: 1.0,
    noiseSeed: 123,
  });
  assert.ok(boltz1.found);
  assertValidPath(grid, boltz1.path, true);
  assert.deepEqual(boltz1.path, boltz2.path, 'Seeded Boltzmann sampling is deterministic');

  // Memory-driven Pareto trade-off on Shattered Archipelago undercuts A* in both RAM and expansions
  const arch = buildTerrain('shattered-archipelago');
  const archAstar = getAlgorithm('astar').run(arch, { allowDiagonal: true, heuristic: 'octile' });
  const archGreedy = getAlgorithm('greedy').run(arch, { allowDiagonal: true, heuristic: 'octile' });
  const archMem = runAnnealedBestFirst(arch, {
    driver: 'memory',
    schedule: 'cosine',
    memoryBudget: 210,
    minTemp: 0.0,
  });
  assert.ok(archMem.found);
  assert.ok(archMem.peakMemory < archAstar.peakMemory, 'Memory-cooled annealed uses less peak RAM than A*');
  assert.ok(archMem.nodesExpanded < archAstar.nodesExpanded, 'Memory-cooled annealed expands fewer nodes than A*');
  assert.ok(archMem.pathCost < archGreedy.pathCost * 0.5, 'Memory-cooled annealed slashes cost vs Greedy');

  // Budget sweep returns 12 valid rows for both drivers
  const timeSweep = runBudgetSweep(arch, { driver: 'time' });
  const memSweep = runBudgetSweep(arch, { driver: 'memory' });
  assert.equal(timeSweep.length, 12);
  assert.equal(memSweep.length, 12);
  assert.ok(timeSweep.every((r) => r.found));
  assert.ok(memSweep.every((r) => r.found));
});

test('Reverse Heat (Exploit -> Explore) warms monotonically and exhibits crossover vs Cool', () => {
  const horseshoe = buildTerrain('horseshoe-bastion');
  const astar = getAlgorithm('astar').run(horseshoe, { allowDiagonal: true, heuristic: 'octile' });

  // Monotonic rising temperature across all drivers and schedules
  for (const driver of ['time', 'memory', 'hybrid']) {
    for (const schedule of ['cosine', 'exponential', 'linear']) {
      const res = runAnnealedBestFirst(horseshoe, {
        direction: 'heat',
        driver,
        schedule,
        timeBudget: 290,
        memoryBudget: 280,
        maxTemp: 0.5,
      });
      assert.ok(res.found, `Heat (${driver}/${schedule}) must solve horseshoe-bastion`);
      assertValidPath(horseshoe, res.path, true);
      const hist = res.trace.memoryHistory;
      assert.ok(hist[0].temperature <= 0.01, 'starts cold near T=0');
      for (let i = 1; i < hist.length; i++) {
        assert.ok(
          hist[i].temperature >= hist[i - 1].temperature - 1e-9,
          `temperature must rise monotonically in heat mode (${driver}/${schedule})`,
        );
      }
    }
  }

  // Crossover 1: on Horseshoe Bastion (B=290), Heat (Pohl/ARA*) hits exact optimal cost with less peak RAM than A*
  const coolHorse = getAlgorithm('annealed').run(horseshoe, { driver: 'time', timeBudget: 290, minTemp: 0.0 });
  const heatHorse = getAlgorithm('annealed-heat').run(horseshoe, { driver: 'time', timeBudget: 290, maxTemp: 0.5 });
  assert.ok(Math.abs(heatHorse.pathCost - astar.pathCost) < 1e-4, 'Heat reaches exact optimal cost on Horseshoe');
  assert.ok(heatHorse.peakMemory < astar.peakMemory, 'Heat beats A* peak RAM on Horseshoe');
  assert.ok(heatHorse.pathCost < coolHorse.pathCost, 'Heat beats Cool cost on Horseshoe at B=290');

  // Crossover 2: on Mire & Road (B=140), Cool dramatically beats Heat cost
  const mire = buildTerrain('mire-and-road');
  const coolMire = getAlgorithm('annealed').run(mire, { driver: 'time', timeBudget: 140, minTemp: 0.0 });
  const heatMire = getAlgorithm('annealed-heat').run(mire, { driver: 'time', timeBudget: 140, maxTemp: 0.5 });
  assert.ok(coolMire.pathCost < heatMire.pathCost * 0.5, 'Cool beats Heat decisively on Mire & Road at B=140');
});

test('Closed-loop Opponent DA / 5-HT adapts across terrains, responds to shocks, and sweeps phase map', () => {
  // 1. Solves every terrain validly with a single untuned baseline
  for (const t of TERRAINS) {
    const g = buildTerrain(t.id, 909);
    const res = getAlgorithm('neuromod').run(g, { allowDiagonal: true, heuristic: 'octile' });
    assert.ok(res.found, `DA / 5-HT must solve ${t.id}`);
    assertValidPath(g, res.path, true);
  }

  // 2. Exact optimal with huge expansion & RAM savings vs A* on Alpine Pass and Twin Outposts
  for (const tid of ['mountain-pass', 'twin-outposts', 'procedural-frontier']) {
    const g = buildTerrain(tid, 909);
    const astar = getAlgorithm('astar').run(g, { allowDiagonal: true, heuristic: 'octile' });
    const neuro = runNeuromodSearch(g, { allowDiagonal: true, heuristic: 'octile' });
    assert.ok(Math.abs(neuro.pathCost - astar.pathCost) < 1e-4, `DA/5-HT hits exact optimal on ${tid}`);
    assert.ok(neuro.nodesExpanded < astar.nodesExpanded, `DA/5-HT expands fewer nodes than A* on ${tid}`);
    assert.ok(neuro.peakMemory < astar.peakMemory, `DA/5-HT uses less peak RAM than A* on ${tid}`);
  }

  // 3. Opponent response on Mire & Road: 5-HT rises above baseline and DA dips when encountering the mire
  const mire = buildTerrain('mire-and-road');
  const mireNeuro = runNeuromodSearch(mire, { baselineDA: 0.65, baseline5HT: 0.45, reactivity: 0.90 });
  const hist = mireNeuro.trace.memoryHistory;
  const max5HT = Math.max(...hist.map((h) => h.ser));
  const minDA = Math.min(...hist.map((h) => h.da));
  assert.ok(max5HT > 0.55, `5-HT brake should spike above baseline on Mire (got ${max5HT.toFixed(2)})`);
  assert.ok(minDA < 0.58, `DA should dip below baseline when encountering mire shocks (got ${minDA.toFixed(2)})`);

  // 4. Perturbation phenotypes behave as predicted
  const imp = runNeuromodSearch(mire, { baselineDA: 0.94, baseline5HT: 0.08, reactivity: 0.5, epistemicWeight: 0 });
  assert.ok(imp.pathCost > mireNeuro.pathCost, 'Impulsive (Hi DA / Lo 5-HT) pays higher cost than balanced on Mire');

  const plains = buildTerrain('twin-outposts');
  const balPlains = runNeuromodSearch(plains);
  const cautPlains = runNeuromodSearch(plains, { baselineDA: 0.12, baseline5HT: 0.94, reactivity: 0.5, epistemicWeight: 0 });
  assert.ok(cautPlains.nodesExpanded > balPlains.nodesExpanded * 5, 'Over-cautious (Lo DA / Hi 5-HT) over-explores open plains');

  // 5. All registered DA/5-HT Race Mode phenotypes solve cleanly and preserve contrasts
  const epiMire = getAlgorithm('neuromod-epistemic').run(mire, { allowDiagonal: true, heuristic: 'octile' });
  const impMire = getAlgorithm('neuromod-impulsive').run(mire, { allowDiagonal: true, heuristic: 'octile' });
  const cautPlainsReg = getAlgorithm('neuromod-cautious').run(plains, { allowDiagonal: true, heuristic: 'octile' });
  assert.ok(epiMire.found && impMire.found && cautPlainsReg.found);
  assert.ok(epiMire.pathCost < impMire.pathCost - 8, 'Epistemic beats Impulsive cost decisively on Mire');
  assert.ok(cautPlainsReg.nodesExpanded > balPlains.nodesExpanded * 5, 'Registered Cautious racer over-explores plains');

  // 6. 6x6 phase map produces 36 valid cells
  const phase = runNeuromodPhaseMap(mire);
  assert.equal(phase.cells.length, 36);
  assert.ok(phase.cells.every((c) => c.found));
});
