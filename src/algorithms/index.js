import { runAnnealedBestFirst } from './annealed.js';
import { runBestFirst } from './best-first.js';
import { runBidirectional } from './bidirectional.js';
import { runDFS, runDLS, runIDS } from './dfs-dls-ids.js';
import { runIDAStar, runRBFS } from './ida-rbfs.js';
import { runNeuromodSearch } from './neuromod.js';

export const ALGORITHMS = [
  // Uninformed Search (AIMA 4e Section 3.4)
  {
    id: 'bfs',
    name: 'Breadth-First Search',
    shortName: 'BFS',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.1',
    formula: 'f(n) = depth(n)',
    frontierType: 'FIFO Queue',
    timeComplexity: 'O(b^d)',
    spaceComplexity: 'O(b^d)',
    complete: 'Yes',
    optimal: 'Unit-cost only',
    usesHeuristic: false,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'mire-and-road',
    summary:
      'Expands every tile at depth d before touching depth d+1. Finds the fewest steps, ignoring terrain cost completely.',
    watchFor:
      'On The Mire & The Road, BFS marches straight through the expensive swamp because it only counts hops.',
    run(grid, opts) {
      return runBestFirst(grid, { ...opts, mode: 'bfs' });
    },
  },
  {
    id: 'ucs',
    name: 'Uniform-Cost Search',
    shortName: 'UCS (Dijkstra)',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.2',
    formula: 'f(n) = g(n)',
    frontierType: 'Min-Heap by g(n)',
    timeComplexity: 'O(b^(1 + C*/e))',
    spaceComplexity: 'O(b^(1 + C*/e))',
    complete: 'Yes',
    optimal: 'Yes',
    usesHeuristic: false,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'mire-and-road',
    summary:
      'Expands the lowest cumulative path cost g(n) first. Reveals iso-cost rings that move quickly along roads and stall in swamps.',
    watchFor:
      'Watch the lit frontier race around the northern trade road while crawling slowly into the central mire.',
    run(grid, opts) {
      return runBestFirst(grid, { ...opts, mode: 'ucs' });
    },
  },
  {
    id: 'dfs',
    name: 'Depth-First Search',
    shortName: 'DFS',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.3',
    formula: 'LIFO (deepest first)',
    frontierType: 'LIFO Stack',
    timeComplexity: 'O(b^m)',
    spaceComplexity: 'O(bm) tree / O(|V|) graph',
    complete: 'Finite graphs',
    optimal: 'No',
    usesHeuristic: false,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'deep-catacombs',
    summary:
      'Dives straight down the first available corridor until hitting a dead end, then backtracks to the last fork.',
    watchFor:
      'In The Deep Catacombs, DFS plunges all the way down a long decoy tunnel before finding the shallow eastern route.',
    run(grid, opts) {
      return runDFS(grid, opts);
    },
  },
  {
    id: 'dls',
    name: 'Depth-Limited Search',
    shortName: 'DLS',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.4',
    formula: 'DFS with depth <= L',
    frontierType: 'Bounded Recursion Stack',
    timeComplexity: 'O(b^L)',
    spaceComplexity: 'O(bL)',
    complete: 'Only if L >= d',
    optimal: 'No',
    usesHeuristic: false,
    supportsLoopGuard: true,
    hasDepthLimit: true,
    memoryModel: 'tree',
    signatureTerrain: 'deep-catacombs',
    summary:
      'Runs tree-style DFS capped at a fixed depth L so the explorer refuses to plunge endlessly down deep traps.',
    watchFor:
      'Lower L below the goal depth to trigger a cutoff, then raise L past the goal depth and watch the memory bar stay flat.',
    run(grid, opts) {
      return runDLS(grid, opts);
    },
  },
  {
    id: 'ids',
    name: 'Iterative Deepening Search',
    shortName: 'IDS',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.4',
    formula: 'DLS for L = 0, 1, 2, ...',
    frontierType: 'Resetting Stack',
    timeComplexity: 'O(b^d)',
    spaceComplexity: 'O(bd)',
    complete: 'Yes',
    optimal: 'Unit-cost only',
    usesHeuristic: false,
    supportsLoopGuard: true,
    memoryModel: 'tree',
    signatureTerrain: 'branching-canyon',
    summary:
      'Combines BFS completeness with DFS linear memory by repeating DLS for L = 0, 1, 2... wiping memory between waves.',
    watchFor:
      'Watch the fog of war roll back and the Memory Meter drop to zero at the end of every depth wave.',
    run(grid, opts) {
      return runIDS(grid, opts);
    },
  },
  {
    id: 'bidirectional',
    name: 'Bidirectional Search',
    shortName: 'Bidirectional',
    category: 'Uninformed',
    aimaSection: 'AIMA §3.4.5',
    formula: 'Min g_F(n) & g_B(n)',
    frontierType: 'Dual Min-Heaps (BIBF)',
    timeComplexity: 'O(b^(d/2))',
    spaceComplexity: 'O(b^(d/2))',
    complete: 'Yes',
    optimal: 'Yes',
    usesHeuristic: false,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'twin-outposts',
    summary:
      'Dispatches two scouts at once - one from Camp, one from the Citadel - and halts once their optimal rendezvous cost is proven.',
    watchFor:
      'Two modest light halos meet halfway across the plains, leaving most of the map unexplored compared to single-source UCS.',
    run(grid, opts) {
      return runBidirectional(grid, opts);
    },
  },

  // Informed Search (AIMA 4e Section 3.5)
  {
    id: 'greedy',
    name: 'Greedy Best-First Search',
    shortName: 'Greedy Best-First',
    category: 'Informed',
    aimaSection: 'AIMA §3.5.1',
    formula: 'f(n) = h(n)',
    frontierType: 'Min-Heap by h(n)',
    timeComplexity: 'O(b^m)',
    spaceComplexity: 'O(b^m)',
    complete: 'Finite graphs',
    optimal: 'No',
    usesHeuristic: true,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'horseshoe-bastion',
    summary:
      'Follows the compass bearing h(n) straight toward the Citadel, completely ignoring how much cost it has already paid.',
    watchFor:
      'On The Horseshoe Bastion, Greedy charges straight into the concave cliff trap and escapes with a suboptimal detour.',
    run(grid, opts) {
      return runBestFirst(grid, { ...opts, mode: 'greedy' });
    },
  },
  {
    id: 'astar',
    name: 'A* Search',
    shortName: 'A*',
    category: 'Informed',
    aimaSection: 'AIMA §3.5.2',
    formula: 'f(n) = g(n) + h(n)',
    frontierType: 'Min-Heap by g(n)+h(n)',
    timeComplexity: 'Exponential (pruned by h)',
    spaceComplexity: 'O(|reached|)',
    complete: 'Yes',
    optimal: 'Yes (admissible h)',
    usesHeuristic: true,
    supportsLoopGuard: false,
    memoryModel: 'graph',
    signatureTerrain: 'mountain-pass',
    summary:
      'Minimizes total estimated cost f(n) = g(n) + h(n). With an admissible heuristic, it guarantees the cheapest route while pruning off-course terrain.',
    watchFor:
      'Compare A* against UCS in Race Mode on The Alpine Pass: same exact optimal cost, a fraction of the revealed map.',
    run(grid, opts) {
      return runBestFirst(grid, { ...opts, mode: 'astar' });
    },
  },
  {
    id: 'weighted',
    name: 'Weighted A* Search',
    shortName: 'Weighted A*',
    category: 'Informed',
    aimaSection: 'AIMA §3.5.3',
    formula: 'f(n) = g(n) + W * h(n)',
    frontierType: 'Min-Heap by g + W*h',
    timeComplexity: 'Faster as W grows',
    spaceComplexity: 'Smaller than A*',
    complete: 'Yes',
    optimal: 'Bounded (<= W * C*)',
    usesHeuristic: true,
    supportsLoopGuard: false,
    hasWeight: true,
    memoryModel: 'graph',
    signatureTerrain: 'shattered-archipelago',
    summary:
      'Inflates the heuristic by W > 1 to trade strict optimality for speed and lower memory. Path cost is guaranteed within W times optimal.',
    watchFor:
      'Drag W from 1.0 up to 3.5 on The Shattered Archipelago and watch explored area drop sharply while cost rises slightly.',
    run(grid, opts) {
      return runBestFirst(grid, { ...opts, mode: 'weighted' });
    },
  },
  {
    id: 'idastar',
    name: 'Iterative Deepening A*',
    shortName: 'IDA*',
    category: 'Informed',
    aimaSection: 'AIMA §3.5.4',
    formula: 'DFS within f(n) <= bound',
    frontierType: 'f-Bounded Stack',
    timeComplexity: 'Depends on f-contours',
    spaceComplexity: 'O(bd)',
    complete: 'Yes',
    optimal: 'Yes (admissible h)',
    usesHeuristic: true,
    supportsLoopGuard: true,
    memoryModel: 'tree',
    signatureTerrain: 'forking-passes',
    summary:
      'Replaces IDS depth limits with f-cost contours. Each wave widens the f-bound to the cheapest node pruned in the previous wave.',
    watchFor:
      'Watch the Memory Meter stay razor-thin as the scout clears fog between each rising f-contour wave.',
    run(grid, opts) {
      return runIDAStar(grid, opts);
    },
  },
  {
    id: 'rbfs',
    name: 'Recursive Best-First Search',
    shortName: 'RBFS',
    category: 'Informed',
    aimaSection: 'AIMA §3.5.4',
    formula: 'Linear-space f + alt limit',
    frontierType: 'Stack + Siblings',
    timeComplexity: 'O(b^d) worst case',
    spaceComplexity: 'O(bd)',
    complete: 'Yes',
    optimal: 'Yes (admissible h)',
    usesHeuristic: true,
    supportsLoopGuard: true,
    memoryModel: 'tree',
    signatureTerrain: 'forking-passes',
    summary:
      'Mimics best-first search in linear memory by tracking the best alternative f-value along the stack, unwinding and forgetting when a branch gets too costly.',
    watchFor:
      'On The Forking Passes, watch the scout enter the tempting northern valley, unwind into dark fog as costs climb, and switch south.',
    run(grid, opts) {
      return runRBFS(grid, opts);
    },
  },

  // Experimental Hybrids (Best-First Family + Temperature Schedules)
  {
    id: 'annealed',
    name: 'Annealed Cool (Explore -> Exploit)',
    shortName: 'Annealed Cool',
    category: 'Hybrid',
    aimaSection: 'Experiment',
    formula: 'f_T(n) = T·e(n) + (1-T)·h(n)  [T: 1->0]',
    frontierType: 'Live-Scored Frontier',
    timeComplexity: 'Adapts with budget',
    spaceComplexity: 'Bounded by cooling',
    complete: 'Yes',
    optimal: 'Approaches C* as budget grows',
    usesHeuristic: true,
    supportsLoopGuard: false,
    isAnnealed: true,
    memoryModel: 'graph',
    signatureTerrain: 'mire-and-road',
    summary:
      'Starts hot in broad exploration (UCS or BFS) and cools toward greedy exploitation as time or memory pressure rises.',
    watchFor:
      'Watch the scout lantern cool from hot ember (clearing early traps) through gold (A*) to ice-cyan (greedy sprint).',
    run(grid, opts) {
      return runAnnealedBestFirst(grid, { ...opts, direction: 'cool' });
    },
  },
  {
    id: 'annealed-heat',
    name: 'Annealed Heat (Exploit -> Explore)',
    shortName: 'Annealed Heat',
    category: 'Hybrid',
    aimaSection: 'Experiment',
    formula: 'f_T(n) = T·e(n) + (1-T)·h(n)  [T: 0->1]',
    frontierType: 'Live-Scored Frontier',
    timeComplexity: 'Fast on open maps',
    spaceComplexity: 'Grows if trapped',
    complete: 'Yes',
    optimal: 'Tightens if search stalls',
    usesHeuristic: true,
    supportsLoopGuard: false,
    isAnnealed: true,
    memoryModel: 'graph',
    signatureTerrain: 'horseshoe-bastion',
    summary:
      'Pohl / ARA*-style reverse schedule: starts frozen in greedy exploitation and heats toward A* / UCS if obstacles stall progress.',
    watchFor:
      'Starts icy greedy; when trapped inside a concave cliff pocket, rising T thaws the frontier to route around the barrier.',
    run(grid, opts) {
      return runAnnealedBestFirst(grid, { ...opts, direction: 'heat' });
    },
  },
  {
    id: 'neuromod',
    name: 'Opponent DA / 5-HT Search',
    shortName: 'DA / 5-HT',
    category: 'Hybrid',
    aimaSection: 'Neuro-Exp',
    formula: 'G(n) = w_g(5HT)·g + w_h(DA)·h - epi·InfoGain',
    frontierType: 'Closed-Loop Frontier',
    timeComplexity: 'Adapts to terrain errors',
    spaceComplexity: 'Adapts to terrain traps',
    complete: 'Yes',
    optimal: 'Near-optimal without tuning budget',
    usesHeuristic: true,
    supportsLoopGuard: false,
    isNeuromod: true,
    memoryModel: 'graph',
    signatureTerrain: 'mire-and-road',
    summary:
      'Closed-loop opponent neuromodulator search: smooth progress raises Dopamine (vigor/exploitation); cost shocks and wall stalls spike Serotonin (patience/braking) plus Active Inference fog-clearing.',
    watchFor:
      'Watch DA and 5-HT spike in opposite directions the moment the scout touches a swamp or concave wall, switching gears with no fixed budget.',
    run(grid, opts) {
      return runNeuromodSearch(grid, opts);
    },
  },
];

export const ALGORITHM_MAP = Object.fromEntries(ALGORITHMS.map((a) => [a.id, a]));

export function getAlgorithm(id) {
  return ALGORITHM_MAP[id] || ALGORITHM_MAP.astar;
}

/**
 * Computes exact optimal cost reference via UCS so every run can show
 * whether its path is optimal or its exact suboptimality overhead.
 */
export function computeOptimalBaseline(grid, allowDiagonal = true) {
  const res = runBestFirst(grid, { mode: 'ucs', allowDiagonal });
  return {
    found: res.found,
    cost: res.pathCost,
    steps: res.pathSteps,
  };
}
