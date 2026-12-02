# Search Terrain Explorer (AIMA Chapter 3)

Interactive fog-of-war visualization for the search algorithms in Chapter 3 of *Artificial Intelligence: A Modern Approach* (4th edition).

Each algorithm sends a scout across a continuous-looking discrete terrain shrouded in Warcraft / Age of Empires style fog of war. Unexplored space stays black until the explorer reveals it, frontier tiles glow while held in memory, explored tiles fade into shroud, and memory-bounded algorithms visibly forget abandoned corridors as RAM is freed.

## Algorithms Included

### Uninformed Search (AIMA §3.4)
- **Breadth-First Search (BFS)** - FIFO queue ordered by depth (`The Mire & The Road`)
- **Uniform-Cost Search (UCS / Dijkstra)** - priority queue ordered by cumulative terrain cost `g(n)` (`The Mire & The Road`)
- **Depth-First Search (DFS)** - LIFO stack diving down corridors (`The Deep Catacombs`)
- **Depth-Limited Search (DLS)** - depth-bounded stack with adjustable limit `L` (`The Deep Catacombs`)
- **Iterative Deepening Search (IDS)** - repeated DLS waves that wipe memory and roll fog back between depths (`The Branching Canyon`)
- **Bidirectional Search (BIBF)** - dual scouts departing Camp and Citadel simultaneously (`The Twin Outposts`)

### Informed Search (AIMA §3.5)
- **Greedy Best-First Search** - priority queue ordered by `h(n)` alone (`The Horseshoe Bastion`)
- **A\* Search** - priority queue ordered by `f(n) = g(n) + h(n)` (`The Alpine Pass`)
- **Weighted A\*** - adjustable heuristic weight `W` trading optimality for speed (`The Shattered Archipelago`)
- **IDA\*** - iterative deepening on `f`-cost contours (`The Forking Passes`)
- **RBFS** - linear-space best-first search that unwinds, forgets, and switches branches when costs overtake the best alternative (`The Forking Passes`)

### Experimental Hybrids (Annealing Lab & DA / 5-HT Lab)
- **Annealed Best-First Search** - unifies the compatible Best-First family (`BFS` / `UCS` -> `A*` -> `Weighted A*` -> `Greedy`), all of which share the same open frontier and reached table, under a live temperature `T` in `[0, 1]`:
  `f_T(n) = T * explore(n) + (1 - T) * h(n)`
  - **Bidirectional Schedule (`Cool` vs. `Heat`):**
    - `Cool (Explore -> Exploit, T: 1 -> minTemp)` - deadline / SA-style cooling from broad exploration into greedy exploitation.
    - `Heat (Exploit -> Explore, T: 0 -> maxTemp)` - Pohl / ARA\*-style reverse schedule starting greedy and warming toward `A*` (`0.5`) or `UCS` (`1.0`) if traps stall progress.
  - **Time, Memory, or Hybrid Drivers:** drive `T` by expansion budget (`Time`), live RAM pressure (`Memory`), or `max(timePressure, memoryPressure)` (`Hybrid`).
  - **Boltzmann Thermal Noise:** optional seeded softmax sampling over the frontier proportional to `T`.
  - **Best-First Spectrum & Dual Budget Sweep Curve:** live side-by-side table showing both `Cool` and `Heat` beside `BFS`, `UCS`, `A*`, and `Greedy`, paired with a clickable 12-point crossover chart plotting both directions' Path Cost curves on the same axis.
- **Closed-Loop Opponent DA / 5-HT + Active Inference (`DA / 5-HT Lab`)** - replaces fixed open-loop schedules with live progress prediction errors (`delta = (h(parent) - h(node)) - stepCost`):
  - **Opponent Dynamics:** smooth cheap progress raises Dopamine (`DA`, exploitation vigor / policy precision) and drops Serotonin (`5-HT`); swamp cost shocks and concave-wall stalls spike `5-HT` (patience / braking, Doya 2002; Grossman et al. 2022; Cardozo Pinto et al. 2024) and dampen `DA`.
  - **Epistemic Fog-Clearing (Active Inference):** optional directed-exploration bonus (`InfoGain(n)`) measuring how many black unexplored tiles sit inside the scout's lantern radius around `n`, weighted by serotonergic uncertainty.
  - **2D `DA x 5-HT` Perturbation Phase Map:** clickable 6x6 heatmap sweeping tonic `Baseline DA` vs. `Baseline 5-HT` (color = cost vs. optimal, bubble radius = peak RAM) to inspect Impulsive, Balanced, and Over-Cautious phenotypes.

## Features

- **Fog of War** - smooth radial visibility matching unexplored, explored, forgotten (freed from RAM), and live frontier states. Toggle off anytime (`F`) to inspect the full terrain.
- **Memory Meter & Sparkline** - live RAM gauge showing Frontier vs. Reached nodes, peak high-water mark, and a timeline sparkline with gold markers on IDS / IDA\* resets, live `T(step)` overlays in Annealing Lab, and dual emerald/violet DA vs. 5-HT photometry curves in DA / 5-HT Lab.
- **Timer & Telemetry** - live playback timer, raw algorithm CPU time in milliseconds, node expansion/generation counts, path cost `g(n)` against the exact optimal reference, and hover tile inspection.
- **Race Mode (N-Way Multi-Agent Arena)** - pit any subset from 2 up to all 17 algorithms (`Uninformed`, `Informed`, `Annealing`, and all four `DA / 5-HT` phenotypes) against each other simultaneously on the same terrain in a responsive 2/3/4-column fog-of-war wall with shared-scale Memory Meters, live photometry/thermal sparklines, one-click lineups (`All 17 Grand Prix`, `Best-First + Hybrids`, `DA / 5-HT + A*`, `All Uninformed`, `All Informed`, plus 2-up duels), and a live standings leaderboard sortable by finish order, path cost, expansions, peak RAM, or CPU ms.
- **Terrain Sculptor** - paint Trade Roads (`1.0`), Meadows (`1.5`), Hills (`2.3`), Forests (`3.2`), Swamps (`5.5`), and impassable Cliffs (`∞`), or relocate Camp (`S`) and Citadel (`G`) directly on the map.
- **Timeline Scrubber & Controls** - play/pause (`Space`), step forward/back (`ArrowRight` / `ArrowLeft`), restart (`R`), scrub anywhere in the search trace, switch between 8-way and 4-way movement, and compare admissible vs. inadmissible heuristics (`Octile`, `Euclidean`, `Manhattan`, `Zero`).

## Run Locally

Zero dependencies and no build step. Serve the repository over any static HTTP server:

```sh
npm run serve
```

Then open `http://localhost:8000` in your browser.

## Tests

The algorithm test suite uses Node's built-in test runner sequentially (`--test-concurrency=1`) to verify path validity, exact optimal cost agreement across `UCS`, `Bidirectional`, `A*`, `IDA*`, and `RBFS`, and textbook contrasts across all preset terrains:

```sh
npm test
```

## Project Layout

```text
├── index.html                  # App shell (Explore & Race Mode)
├── styles.css                  # Cartographer dark theme & telemetry gauges
├── src/
│   ├── main.js                 # Playback controller, scrubber, editor, Race Mode
│   ├── grid.js                 # Biomes, movement rules, heuristics & admissibility
│   ├── terrains.js             # 8 curated showcase maps + seeded procedural frontier
│   ├── noise.js                # Seeded PRNG & 2D fractal noise
│   ├── renderer.js             # High-DPI terrain & soft fog-of-war canvas renderer
│   ├── sparkline.js            # Memory Meter timeline sparkline
│   ├── algorithms/
│   │   ├── index.js            # Algorithm registry & AIMA Ch. 3 metadata
│   │   ├── priority-queue.js   # Binary min-heap
│   │   ├── trace.js            # Event recorder & keyframe scrubbing replayer
│   │   ├── best-first.js       # Unified Best-First engine (BFS, UCS, Greedy, A*, Weighted A*)
│   │   ├── annealed.js         # Temperature-cooled/heated Best-First search & budget sweep
│   │   ├── neuromod.js         # Closed-loop opponent DA/5-HT + epistemic fog-clearing & phase map
│   │   ├── bidirectional.js    # Bidirectional Best-First Search (BIBF)
│   │   ├── dfs-dls-ids.js      # DFS, DLS, and IDS
│   │   └── ida-rbfs.js         # IDA* and RBFS
│   └── tests/
│       └── algorithms.test.js  # Sequential algorithm verification suite
└── package.json
```
