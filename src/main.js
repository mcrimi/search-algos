import { runBudgetSweep } from './algorithms/annealed.js';
import { ALGORITHMS, computeOptimalBaseline, getAlgorithm } from './algorithms/index.js';
import { runNeuromodPhaseMap, runNeuromodSearch } from './algorithms/neuromod.js';
import { TraceReplayer } from './algorithms/trace.js';
import { BIOME_INFO, CELL_STATE, HEURISTICS } from './grid.js';
import { neuromodRGB, TerrainRenderer, thermalRGB } from './renderer.js';
import { renderMemorySparkline, renderNeuromodPhaseMap, renderSweepChart } from './sparkline.js';
import { buildTerrain, TERRAINS } from './terrains.js';

const ALL_ALGO_IDS = ALGORITHMS.map((a) => a.id);

const RACE_LINEUPS = [
  {
    label: 'All 17 (Grand Prix)',
    algos: ALL_ALGO_IDS,
    terrain: 'mire-and-road',
    speedSlider: 68,
  },
  {
    label: 'Best-First + Hybrids (9)',
    algos: ['bfs', 'ucs', 'astar', 'weighted', 'greedy', 'annealed', 'annealed-heat', 'neuromod', 'neuromod-epistemic'],
    terrain: 'mire-and-road',
    speedSlider: 52,
  },
  {
    label: 'DA / 5-HT + A* (6)',
    algos: ['astar', 'greedy', 'neuromod', 'neuromod-epistemic', 'neuromod-impulsive', 'neuromod-cautious'],
    terrain: 'mire-and-road',
    speedSlider: 48,
  },
  {
    label: 'All Uninformed (6)',
    algos: ['bfs', 'ucs', 'dfs', 'dls', 'ids', 'bidirectional'],
    terrain: 'branching-canyon',
    speedSlider: 58,
  },
  {
    label: 'All Informed (5)',
    algos: ['greedy', 'astar', 'weighted', 'idastar', 'rbfs'],
    terrain: 'forking-passes',
    speedSlider: 52,
  },
  {
    label: 'Cool vs Heat vs DA/5-HT (4)',
    algos: ['astar', 'annealed', 'annealed-heat', 'neuromod'],
    terrain: 'horseshoe-bastion',
    timeBudget: 290,
    speedSlider: 48,
  },
  {
    label: 'BFS vs UCS (2)',
    algos: ['bfs', 'ucs'],
    terrain: 'mire-and-road',
  },
  {
    label: 'UCS vs A* (2)',
    algos: ['ucs', 'astar'],
    terrain: 'mountain-pass',
  },
  {
    label: 'Epistemic vs Impulsive (2)',
    algos: ['neuromod-epistemic', 'neuromod-impulsive'],
    terrain: 'mire-and-road',
  },
];

const ANNEAL_PRESETS = [
  {
    label: 'Cool (Time) - Mire & Road',
    terrain: 'mire-and-road',
    direction: 'cool',
    driver: 'time',
    schedule: 'cosine',
    exploreBasis: 'ucs',
    timeBudget: 140,
    memoryBudget: 210,
    minTemp: 0.0,
    maxTemp: 0.5,
    thermalNoise: 0.0,
  },
  {
    label: 'Cool (RAM) - Archipelago',
    terrain: 'shattered-archipelago',
    direction: 'cool',
    driver: 'memory',
    schedule: 'cosine',
    exploreBasis: 'ucs',
    timeBudget: 160,
    memoryBudget: 210,
    minTemp: 0.0,
    maxTemp: 0.5,
    thermalNoise: 0.0,
  },
  {
    label: 'Heat (Pohl/ARA*) - Horseshoe',
    terrain: 'horseshoe-bastion',
    direction: 'heat',
    driver: 'time',
    schedule: 'cosine',
    exploreBasis: 'ucs',
    timeBudget: 290,
    memoryBudget: 280,
    minTemp: 0.0,
    maxTemp: 0.5,
    thermalNoise: 0.0,
  },
  {
    label: 'Boltzmann SA - Alpine Pass',
    terrain: 'mountain-pass',
    direction: 'cool',
    driver: 'time',
    schedule: 'exponential',
    exploreBasis: 'ucs',
    timeBudget: 140,
    memoryBudget: 240,
    minTemp: 0.0,
    maxTemp: 0.5,
    thermalNoise: 1.0,
  },
  {
    label: 'Hybrid Cap - Procedural',
    terrain: 'procedural-frontier',
    direction: 'cool',
    driver: 'hybrid',
    schedule: 'cosine',
    exploreBasis: 'ucs',
    timeBudget: 160,
    memoryBudget: 200,
    minTemp: 0.0,
    maxTemp: 0.5,
    thermalNoise: 0.3,
  },
];

const NEURO_PRESETS = [
  {
    label: 'Balanced Adaptive - Mire',
    terrain: 'mire-and-road',
    baselineDA: 0.65,
    baseline5HT: 0.45,
    reactivity: 0.90,
    epistemicWeight: 0.30,
    stochasticNoise: 0.0,
  },
  {
    label: 'Optimal Shortcut - Alpine',
    terrain: 'mountain-pass',
    baselineDA: 0.65,
    baseline5HT: 0.45,
    reactivity: 0.90,
    epistemicWeight: 0.30,
    stochasticNoise: 0.0,
  },
  {
    label: 'Wall Brake - Horseshoe',
    terrain: 'horseshoe-bastion',
    baselineDA: 0.65,
    baseline5HT: 0.45,
    reactivity: 0.90,
    epistemicWeight: 0.30,
    stochasticNoise: 0.0,
  },
  {
    label: 'Active Inference - Archipelago',
    terrain: 'shattered-archipelago',
    baselineDA: 0.62,
    baseline5HT: 0.48,
    reactivity: 0.90,
    epistemicWeight: 0.70,
    stochasticNoise: 0.0,
  },
  {
    label: 'Impulsive (Hi DA / Lo 5-HT)',
    terrain: 'mire-and-road',
    baselineDA: 0.94,
    baseline5HT: 0.08,
    reactivity: 0.50,
    epistemicWeight: 0.0,
    stochasticNoise: 0.0,
  },
  {
    label: 'Over-Cautious (Lo DA / Hi 5-HT)',
    terrain: 'twin-outposts',
    baselineDA: 0.12,
    baseline5HT: 0.94,
    reactivity: 0.50,
    epistemicWeight: 0.0,
    stochasticNoise: 0.0,
  },
];

const STATE_LABELS = {
  [CELL_STATE.UNEXPLORED]: 'Unexplored',
  [CELL_STATE.FRONTIER]: 'Frontier (Open)',
  [CELL_STATE.EXPLORED]: 'Explored (Closed)',
  [CELL_STATE.FORGOTTEN]: 'Forgotten (Freed)',
  [CELL_STATE.FRONTIER_B]: 'Citadel Frontier',
  [CELL_STATE.EXPLORED_B]: 'Citadel Explored',
};

const state = {
  mode: 'single', // 'single' | 'race' | 'anneal' | 'neuro'
  algoA: 'astar',
  savedSingleAlgo: 'astar',
  terrainId: 'mountain-pass',
  seed: 909,
  autoPairTerrain: true,
  allowDiagonal: true,
  heuristic: 'octile',
  weight: 2.5,
  depthLimit: 20,
  loopGuard: false,
  loopGuardManual: false,

  // Multi-Agent Race Arena state (supports 2..17 simultaneous racers!)
  raceLineup: ['astar', 'greedy', 'neuromod', 'neuromod-epistemic', 'neuromod-impulsive', 'neuromod-cautious'],
  activeLineupPreset: 2,
  raceSortBy: 'finish', // 'finish' | 'cost' | 'expanded' | 'memory' | 'cpu'
  raceSlots: [],        // [{ algoId, result, replayer, renderer, hoveredIdx, dom }]

  // Annealing Lab parameters
  annealDirection: 'cool',
  annealDriver: 'time',
  annealSchedule: 'cosine',
  annealBasis: 'ucs',
  annealTimeBudget: 140,
  annealMemoryBudget: 210,
  annealMinTemp: 0.0,
  annealMaxTemp: 0.5,
  annealNoise: 0.0,
  annealNoiseSeed: 42,
  activeAnnealPreset: 0,
  sweepHitPoints: [],

  // Neuromodulator DA / 5-HT Lab parameters
  neuroBaselineDA: 0.65,
  neuroBaseline5HT: 0.45,
  neuroReactivity: 0.90,
  neuroEpistemic: 0.30,
  neuroNoise: 0.0,
  neuroNoiseSeed: 42,
  activeNeuroPreset: 0,
  phaseHitRects: [],

  fogOfWar: true,
  showGoalPin: false,
  showGrid: false,
  heatmap: 'off',
  brush: 'inspect',

  playing: false,
  speedSlider: 42,
  stepAccumulator: 0,
  playbackElapsedMs: 0,

  grid: null,
  baseline: null,
  resultA: null,
  replayerA: null,
  currentStep: 0,
  maxSteps: 0,

  hoveredIdxA: -1,
  isPainting: false,
};

// DOM references
const el = {
  workspace: document.getElementById('workspace'),
  raceArenaShell: document.getElementById('race-arena-shell'),
  singleControlsSlot: document.getElementById('single-controls-slot'),
  raceControlsSlot: document.getElementById('race-controls-slot'),
  transportBar: document.getElementById('transport-bar'),
  brushBar: document.querySelector('.brush-bar'),

  algoRibbon: document.getElementById('algo-ribbon'),
  raceRibbon: document.getElementById('race-ribbon'),
  annealRibbon: document.getElementById('anneal-ribbon'),
  neuroRibbon: document.getElementById('neuro-ribbon'),
  uninformedPills: document.getElementById('uninformed-pills'),
  informedPills: document.getElementById('informed-pills'),
  matchupPills: document.getElementById('matchup-pills'),
  annealPresetPills: document.getElementById('anneal-preset-pills'),
  neuroPresetPills: document.getElementById('neuro-preset-pills'),

  terrainSelect: document.getElementById('terrain-select'),
  btnNewSeed: document.getElementById('btn-new-seed'),
  btnResetMap: document.getElementById('btn-reset-map'),
  autoPairTerrain: document.getElementById('auto-pair-terrain'),

  heuristicWrap: document.getElementById('heuristic-wrap'),
  heuristicSelect: document.getElementById('heuristic-select'),
  admissibleBadge: document.getElementById('admissible-badge'),
  weightWrap: document.getElementById('weight-wrap'),
  weightSlider: document.getElementById('weight-slider'),
  weightVal: document.getElementById('weight-val'),
  depthWrap: document.getElementById('depth-wrap'),
  depthSlider: document.getElementById('depth-slider'),
  depthVal: document.getElementById('depth-val'),
  loopguardWrap: document.getElementById('loopguard-wrap'),
  loopguardCheckbox: document.getElementById('loopguard-checkbox'),

  toggleFog: document.getElementById('toggle-fog'),
  toggleGoalPin: document.getElementById('toggle-goal-pin'),
  toggleGrid: document.getElementById('toggle-grid'),
  heatmapSelect: document.getElementById('heatmap-select'),

  canvasA: document.getElementById('canvas-a'),
  statusPillA: document.getElementById('status-pill-a'),
  boundPillA: document.getElementById('bound-pill-a'),
  hoverPillA: document.getElementById('hover-pill-a'),

  btnRestart: document.getElementById('btn-restart'),
  btnStepBack: document.getElementById('btn-step-back'),
  btnPlay: document.getElementById('btn-play'),
  iconPlay: document.getElementById('icon-play'),
  iconPause: document.getElementById('icon-pause'),
  playLabel: document.getElementById('play-label'),
  btnStepFwd: document.getElementById('btn-step-fwd'),
  btnSkipEnd: document.getElementById('btn-skip-end'),
  timelineSlider: document.getElementById('timeline-slider'),
  stepCounter: document.getElementById('step-counter'),
  speedSlider: document.getElementById('speed-slider'),
  speedLabel: document.getElementById('speed-label'),

  // Race Arena elements
  raceCountBadge: document.getElementById('race-count-badge'),
  raceRosterGroups: document.getElementById('race-roster-groups'),
  raceArenaGrid: document.getElementById('race-arena-grid'),
  raceOptBadge: document.getElementById('race-opt-badge'),
  raceLeaderboardBody: document.getElementById('race-leaderboard-body'),
  btnRaceAll: document.getElementById('btn-race-all'),
  btnRaceBF: document.getElementById('btn-race-bf'),
  btnRaceNeuro: document.getElementById('btn-race-neuro'),
  btnRacePair: document.getElementById('btn-race-pair'),

  // Single / Anneal / Neuro telemetry
  memoryModelTag: document.getElementById('memory-model-tag'),
  thermalBlock: document.getElementById('thermal-block'),
  tempLive: document.getElementById('temp-live'),
  tempRegime: document.getElementById('temp-regime'),
  tempFormula: document.getElementById('temp-formula'),
  tempPin: document.getElementById('temp-pin'),

  memLive: document.getElementById('mem-live'),
  memPeak: document.getElementById('mem-peak'),
  barReached: document.getElementById('bar-reached'),
  barFrontier: document.getElementById('bar-frontier'),
  barPeakPin: document.getElementById('bar-peak-pin'),
  memFrontier: document.getElementById('mem-frontier'),
  memReached: document.getElementById('mem-reached'),
  memCapacity: document.getElementById('mem-capacity'),
  sparkNote: document.getElementById('spark-note'),
  memorySparkline: document.getElementById('memory-sparkline'),

  optimalityPill: document.getElementById('optimality-pill'),
  playbackTimer: document.getElementById('playback-timer'),
  cpuTimer: document.getElementById('cpu-timer'),
  statExpanded: document.getElementById('stat-expanded'),
  statGenerated: document.getElementById('stat-generated'),
  statCost: document.getElementById('stat-cost'),
  statOptimal: document.getElementById('stat-optimal'),
  statSteps: document.getElementById('stat-steps'),
  statExtraLabel: document.getElementById('stat-extra-label'),
  statExtra: document.getElementById('stat-extra'),

  // Annealing Lab elements
  annealDeck: document.getElementById('anneal-deck'),
  legendCard: document.getElementById('legend-card'),
  annealControlsCard: document.getElementById('anneal-controls-card'),
  annealTimeWrap: document.getElementById('anneal-time-wrap'),
  annealMemWrap: document.getElementById('anneal-mem-wrap'),
  annealTimeSlider: document.getElementById('anneal-time-slider'),
  annealTimeVal: document.getElementById('anneal-time-val'),
  annealMemSlider: document.getElementById('anneal-mem-slider'),
  annealMemVal: document.getElementById('anneal-mem-val'),
  annealBoundLabel: document.getElementById('anneal-bound-label'),
  annealMinTempSlider: document.getElementById('anneal-mintemp-slider'),
  annealMinTempVal: document.getElementById('anneal-mintemp-val'),
  annealNoiseSlider: document.getElementById('anneal-noise-slider'),
  annealNoiseVal: document.getElementById('anneal-noise-val'),
  btnRerollNoise: document.getElementById('btn-reroll-noise'),
  annealBenchBody: document.getElementById('anneal-bench-body'),
  sweepChart: document.getElementById('sweep-chart'),
  sweepActiveLabel: document.getElementById('sweep-active-label'),
  sweepRevLabel: document.getElementById('sweep-rev-label'),
  sweepResLabel: document.getElementById('sweep-res-label'),

  // Neuromodulator Lab elements
  neuroDeck: document.getElementById('neuro-deck'),
  neuroBlock: document.getElementById('neuro-block'),
  neuroControlsCard: document.getElementById('neuro-controls-card'),
  neuroDALive: document.getElementById('neuro-da-live'),
  neuroSerLive: document.getElementById('neuro-ser-live'),
  neuroWeightsLive: document.getElementById('neuro-weights-live'),
  neuroBarDA: document.getElementById('neuro-bar-da'),
  neuroBarSer: document.getElementById('neuro-bar-ser'),
  neuroRegimeLive: document.getElementById('neuro-regime-live'),
  neuroDeltaLive: document.getElementById('neuro-delta-live'),
  neuroDASlider: document.getElementById('neuro-da-slider'),
  neuroDAVal: document.getElementById('neuro-da-val'),
  neuroSerSlider: document.getElementById('neuro-ser-slider'),
  neuroSerVal: document.getElementById('neuro-ser-val'),
  neuroReactSlider: document.getElementById('neuro-react-slider'),
  neuroReactVal: document.getElementById('neuro-react-val'),
  neuroEpiSlider: document.getElementById('neuro-epi-slider'),
  neuroEpiVal: document.getElementById('neuro-epi-val'),
  neuroNoiseSlider: document.getElementById('neuro-noise-slider'),
  neuroNoiseVal: document.getElementById('neuro-noise-val'),
  btnNeuroReroll: document.getElementById('btn-neuro-reroll'),
  neuroBenchBody: document.getElementById('neuro-bench-body'),
  neuroPhaseChart: document.getElementById('neuro-phase-chart'),

  // Guide
  guideCard: document.getElementById('guide-card'),
  guideTitle: document.getElementById('guide-title'),
  guideSection: document.getElementById('guide-section'),
  guideFormula: document.getElementById('guide-formula'),
  guideSummary: document.getElementById('guide-summary'),
  guideWatch: document.getElementById('guide-watch'),
  guideFrontier: document.getElementById('guide-frontier'),
  guideTime: document.getElementById('guide-time'),
  guideSpace: document.getElementById('guide-space'),
  guideComplete: document.getElementById('guide-complete'),
  guideOptimal: document.getElementById('guide-optimal'),
};

// Primary renderer also acts as the shared high-DPI terrain bitmap provider for all Race Arena cards!
const rendererA = new TerrainRenderer(el.canvasA);

function stepsPerSecond() {
  const t = (state.speedSlider - 1) / 99;
  return Math.round(2 * Math.pow(120, t));
}

function formatTimer(ms) {
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((ms % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function populateControls() {
  // Explore mode pills (pure AIMA Chapter 3 Uninformed + Informed)
  for (const algo of ALGORITHMS) {
    if (algo.category === 'Uninformed' || algo.category === 'Informed') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'algo-pill';
      btn.dataset.algo = algo.id;
      btn.textContent = algo.shortName;
      btn.title = `${algo.name} (${algo.aimaSection})`;
      btn.addEventListener('click', () => selectSingleAlgorithm(algo.id));
      if (algo.category === 'Uninformed') {
        el.uninformedPills.appendChild(btn);
      } else {
        el.informedPills.appendChild(btn);
      }
    }
  }

  // Race Lineup preset pills
  RACE_LINEUPS.forEach((m, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'matchup-pill';
    btn.dataset.matchup = String(idx);
    btn.textContent = m.label;
    btn.addEventListener('click', () => applyRaceLineupPreset(idx));
    el.matchupPills.appendChild(btn);
  });

  // Race Competitor Toggle Chips (all 17 algorithms grouped cleanly!)
  const rosterGroups = [
    { label: 'Uninformed', cat: 'Uninformed', cls: '' },
    { label: 'Informed', cat: 'Informed', cls: '' },
    { label: 'Annealing', cat: 'Hybrid', cls: 'cat-hybrid' },
    { label: 'DA / 5-HT', cat: 'DA / 5-HT', cls: 'cat-neuro' },
  ];

  for (const grp of rosterGroups) {
    const wrap = document.createElement('div');
    wrap.className = 'roster-group';
    const tag = document.createElement('span');
    tag.className = 'roster-group-tag';
    tag.textContent = grp.label;
    wrap.appendChild(tag);

    for (const algo of ALGORITHMS) {
      if (algo.category !== grp.cat) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `roster-chip ${grp.cls}`.trim();
      chip.dataset.racer = algo.id;
      chip.textContent = algo.shortName;
      chip.title = `Toggle ${algo.name} in the race arena`;
      chip.addEventListener('click', () => toggleRaceCompetitor(algo.id));
      wrap.appendChild(chip);
    }
    el.raceRosterGroups.appendChild(wrap);
  }

  // Annealing Lab quick presets
  ANNEAL_PRESETS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'matchup-pill';
    btn.dataset.preset = String(idx);
    btn.textContent = p.label;
    btn.addEventListener('click', () => applyAnnealPreset(idx));
    el.annealPresetPills.appendChild(btn);
  });

  // Neuromodulator Lab quick presets
  NEURO_PRESETS.forEach((p, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'matchup-pill';
    btn.dataset.neuropreset = String(idx);
    btn.textContent = p.label;
    btn.addEventListener('click', () => applyNeuroPreset(idx));
    el.neuroPresetPills.appendChild(btn);
  });

  // Terrains
  for (const t of TERRAINS) {
    const opt = new Option(`${t.name} - ${t.subtitle}`, t.id);
    el.terrainSelect.appendChild(opt);
  }

  // Heuristics
  for (const h of Object.values(HEURISTICS)) {
    el.heuristicSelect.appendChild(new Option(h.label, h.id));
  }
}

function toggleRaceCompetitor(algoId) {
  const idx = state.raceLineup.indexOf(algoId);
  if (idx >= 0) {
    if (state.raceLineup.length <= 2) return; // Always keep at least 2 racers
    state.raceLineup.splice(idx, 1);
  } else {
    state.raceLineup.push(algoId);
  }
  state.activeLineupPreset = -1;
  rebuildRaceArenaDOM();
  recomputeSearches({ autoPlay: true });
}

function setRaceLineup(algoIds, { presetIndex = -1, terrainId = null, speedSlider = null, timeBudget = null } = {}) {
  state.raceLineup = algoIds.slice();
  state.activeLineupPreset = presetIndex;
  if (timeBudget) {
    state.annealDriver = 'time';
    state.annealTimeBudget = timeBudget;
  }
  if (speedSlider) {
    state.speedSlider = speedSlider;
    el.speedSlider.value = String(speedSlider);
  }
  rebuildRaceArenaDOM();
  if (terrainId && terrainId !== state.terrainId) {
    state.loopGuardManual = false;
    loadTerrain(terrainId, { autoRun: true });
  } else {
    recomputeSearches({ autoPlay: true });
  }
}

function applyRaceLineupPreset(index) {
  const p = RACE_LINEUPS[index];
  if (!p) return;
  setRaceLineup(p.algos, {
    presetIndex: index,
    terrainId: p.terrain,
    speedSlider: p.speedSlider || 45,
    timeBudget: p.timeBudget || null,
  });
}

function rebuildRaceArenaDOM() {
  const count = state.raceLineup.length;
  const cols = count <= 2 ? 2 : count <= 6 ? 3 : 4;
  el.raceArenaGrid.dataset.cols = String(cols);
  el.raceArenaGrid.innerHTML = '';

  const maxTileSize = cols === 2 ? 26 : cols === 3 ? 16 : 12;
  const maxViewportFrac = cols === 2 ? 0.50 : cols === 3 ? 0.34 : 0.25;

  state.raceSlots = state.raceLineup.map((algoId) => {
    const algo = getAlgorithm(algoId);
    const card = document.createElement('article');
    card.className = 'racer-card';
    card.dataset.algo = algoId;

    const head = document.createElement('div');
    head.className = 'racer-card-head';

    const rankPill = document.createElement('span');
    rankPill.className = 'rank-pill';
    rankPill.textContent = '-';

    const nameEl = document.createElement('span');
    nameEl.className = 'racer-name';
    nameEl.textContent = algo.shortName;
    nameEl.title = `${algo.name} (${algo.aimaSection})`;

    const statusEl = document.createElement('span');
    statusEl.className = 'racer-status';
    statusEl.textContent = 'Ready';

    head.appendChild(rankPill);
    head.appendChild(nameEl);
    head.appendChild(statusEl);

    if (count > 2) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'racer-remove';
      rmBtn.textContent = '×';
      rmBtn.title = `Remove ${algo.shortName}`;
      rmBtn.addEventListener('click', () => toggleRaceCompetitor(algoId));
      head.appendChild(rmBtn);
    }

    const frame = document.createElement('div');
    frame.className = 'racer-map-frame';

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', `${algo.name} search terrain`);

    const overlay = document.createElement('div');
    overlay.className = 'racer-overlay';
    const miniPill = document.createElement('span');
    miniPill.className = 'racer-mini-pill is-hidden';
    overlay.appendChild(miniPill);

    frame.appendChild(canvas);
    frame.appendChild(overlay);

    const meterTrack = document.createElement('div');
    meterTrack.className = 'meter-track';
    const barReached = document.createElement('div');
    barReached.className = 'meter-fill-reached';
    const barFrontier = document.createElement('div');
    barFrontier.className = 'meter-fill-frontier';
    meterTrack.appendChild(barReached);
    meterTrack.appendChild(barFrontier);

    const spark = document.createElement('canvas');
    spark.className = 'racer-spark';

    const stats = document.createElement('div');
    stats.className = 'racer-stats';
    stats.innerHTML = `
      <div><span class="k">Exp</span><strong class="v mono" data-f="exp">0</strong></div>
      <div><span class="k">RAM</span><strong class="v mono" data-f="ram">0</strong></div>
      <div><span class="k">Cost</span><strong class="v mono" data-f="cost">-</strong></div>
      <div><span class="k">CPU</span><strong class="v mono" data-f="cpu">0ms</strong></div>
    `;

    card.appendChild(head);
    card.appendChild(frame);
    card.appendChild(meterTrack);
    card.appendChild(spark);
    card.appendChild(stats);
    el.raceArenaGrid.appendChild(card);

    const renderer = new TerrainRenderer(canvas, {
      sharedTerrainSource: rendererA,
      maxTileSize,
      maxViewportFrac,
    });

    const slot = {
      algoId,
      algo,
      result: null,
      replayer: null,
      renderer,
      hoveredIdx: -1,
      dom: {
        card,
        rankPill,
        statusEl,
        miniPill,
        barReached,
        barFrontier,
        spark,
        expEl: stats.querySelector('[data-f="exp"]'),
        ramEl: stats.querySelector('[data-f="ram"]'),
        costEl: stats.querySelector('[data-f="cost"]'),
        cpuEl: stats.querySelector('[data-f="cpu"]'),
      },
    };

    bindRaceCanvasEvents(canvas, slot);
    return slot;
  });

  if (state.grid) {
    rendererA.ensureTerrainBuilt();
    requestAnimationFrame(() => {
      for (const slot of state.raceSlots) {
        slot.renderer.setGrid(state.grid);
      }
      updateTelemetry();
    });
  }
}

function syncControlsUI() {
  const isRace = state.mode === 'race';
  const isAnneal = state.mode === 'anneal';
  const isNeuro = state.mode === 'neuro';
  const isSingle = state.mode === 'single';

  el.workspace.classList.toggle('is-hidden', isRace);
  el.raceArenaShell.classList.toggle('is-hidden', !isRace);

  // Place shared Transport + Sculpt Terrain bars in the active shell
  const targetSlot = isRace ? el.raceControlsSlot : el.singleControlsSlot;
  if (el.transportBar.parentElement !== targetSlot) {
    targetSlot.appendChild(el.transportBar);
    targetSlot.appendChild(el.brushBar);
  }

  el.algoRibbon.classList.toggle('is-hidden', !isSingle);
  el.raceRibbon.classList.toggle('is-hidden', !isRace);
  el.annealRibbon.classList.toggle('is-hidden', !isAnneal);
  el.neuroRibbon.classList.toggle('is-hidden', !isNeuro);

  // Mode-specific sidebar & analytics deck cards
  el.thermalBlock.classList.toggle('is-hidden', !isAnneal);
  el.annealDeck.classList.toggle('is-hidden', !isAnneal);
  el.annealControlsCard.classList.toggle('is-hidden', !isAnneal);

  el.neuroBlock.classList.toggle('is-hidden', !isNeuro);
  el.neuroDeck.classList.toggle('is-hidden', !isNeuro);
  el.neuroControlsCard.classList.toggle('is-hidden', !isNeuro);

  el.legendCard.classList.toggle('is-hidden', isAnneal || isNeuro);
  el.guideCard.classList.toggle('is-hidden', isAnneal || isNeuro);

  document.querySelectorAll('.mode-btn').forEach((btn) => {
    const active = btn.dataset.mode === state.mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  // Active pills
  document.querySelectorAll('.algo-pill').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.algo === state.algoA);
  });
  document.querySelectorAll('#matchup-pills .matchup-pill').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.matchup) === state.activeLineupPreset);
  });
  document.querySelectorAll('#anneal-preset-pills .matchup-pill').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.preset) === state.activeAnnealPreset);
  });
  document.querySelectorAll('#neuro-preset-pills .matchup-pill').forEach((btn) => {
    btn.classList.toggle('is-active', Number(btn.dataset.neuropreset) === state.activeNeuroPreset);
  });

  // Race roster chips & sort pills
  const lineupSet = new Set(state.raceLineup);
  document.querySelectorAll('.roster-chip').forEach((chip) => {
    chip.classList.toggle('is-active', lineupSet.has(chip.dataset.racer));
  });
  el.raceCountBadge.textContent = `${state.raceLineup.length} / ${ALGORITHMS.length} active`;
  document.querySelectorAll('#race-sort-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.sort === state.raceSortBy);
  });

  el.terrainSelect.value = state.terrainId;
  el.btnNewSeed.classList.toggle('is-hidden', state.terrainId !== 'procedural-frontier');
  el.autoPairTerrain.checked = state.autoPairTerrain;

  document.querySelectorAll('[data-diag]').forEach((btn) => {
    btn.classList.toggle('is-active', String(state.allowDiagonal) === btn.dataset.diag);
  });

  // Annealing parameter controls
  document.querySelectorAll('#anneal-dir-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.dir === state.annealDirection);
  });
  document.querySelectorAll('#anneal-driver-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.driver === state.annealDriver);
  });
  document.querySelectorAll('#anneal-basis-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.basis === state.annealBasis);
  });
  document.querySelectorAll('#anneal-sched-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.sched === state.annealSchedule);
  });

  el.annealTimeWrap.classList.toggle('is-hidden', state.annealDriver === 'memory');
  el.annealMemWrap.classList.toggle('is-hidden', state.annealDriver === 'time');
  el.annealTimeSlider.value = String(state.annealTimeBudget);
  el.annealTimeVal.textContent = String(state.annealTimeBudget);
  el.annealMemSlider.value = String(state.annealMemoryBudget);
  el.annealMemVal.textContent = String(state.annealMemoryBudget);

  if (state.annealDirection === 'heat') {
    el.annealBoundLabel.textContent = 'Target Ceiling (0.5 = A*, 1.0 = UCS)';
    el.annealMinTempSlider.min = '0.5';
    el.annealMinTempSlider.max = '1.0';
    el.annealMinTempSlider.value = String(state.annealMaxTemp);
    el.annealMinTempVal.textContent = state.annealMaxTemp.toFixed(2);
  } else {
    el.annealBoundLabel.textContent = 'Target Floor (0.0 = Greedy, 0.5 = A*)';
    el.annealMinTempSlider.min = '0';
    el.annealMinTempSlider.max = '0.5';
    el.annealMinTempSlider.value = String(state.annealMinTemp);
    el.annealMinTempVal.textContent = state.annealMinTemp.toFixed(2);
  }

  el.annealNoiseSlider.value = String(state.annealNoise);
  el.annealNoiseVal.textContent = state.annealNoise.toFixed(1);
  el.btnRerollNoise.classList.toggle('is-hidden', state.annealNoise <= 0);

  // Neuromod controls
  el.neuroDASlider.value = String(state.neuroBaselineDA);
  el.neuroDAVal.textContent = state.neuroBaselineDA.toFixed(2);
  el.neuroSerSlider.value = String(state.neuroBaseline5HT);
  el.neuroSerVal.textContent = state.neuroBaseline5HT.toFixed(2);
  el.neuroReactSlider.value = String(state.neuroReactivity);
  el.neuroReactVal.textContent = state.neuroReactivity.toFixed(2);
  el.neuroEpiSlider.value = String(state.neuroEpistemic);
  el.neuroEpiVal.textContent = state.neuroEpistemic.toFixed(2);
  el.neuroNoiseSlider.value = String(state.neuroNoise);
  el.neuroNoiseVal.textContent = state.neuroNoise.toFixed(1);
  el.btnNeuroReroll.classList.toggle('is-hidden', state.neuroNoise <= 0);

  // Contextual top-bar algorithm parameters
  const activeAlgos = isRace
    ? state.raceLineup.map((id) => getAlgorithm(id))
    : [getAlgorithm(state.algoA)];
  const needsHeuristic = isAnneal || isNeuro || activeAlgos.some((a) => a.usesHeuristic);
  const needsWeight = activeAlgos.some((a) => a.hasWeight);
  const needsDepth = activeAlgos.some((a) => a.hasDepthLimit);
  const needsLoopGuard = activeAlgos.some((a) => a.supportsLoopGuard);

  el.heuristicWrap.classList.toggle('is-hidden', !needsHeuristic);
  el.weightWrap.classList.toggle('is-hidden', !needsWeight);
  el.depthWrap.classList.toggle('is-hidden', !needsDepth);
  el.loopguardWrap.classList.toggle('is-hidden', !needsLoopGuard);

  el.heuristicSelect.value = state.heuristic;
  const hObj = HEURISTICS[state.heuristic];
  const admissible = hObj.isAdmissible(state.allowDiagonal);
  el.admissibleBadge.textContent = admissible ? 'Admissible' : 'Inadmissible';
  el.admissibleBadge.className = `pill-badge ${admissible ? 'badge-ok' : 'badge-warn'}`;

  el.weightSlider.value = String(state.weight);
  el.weightVal.textContent = state.weight.toFixed(2).replace(/\.00$/, '.0');
  el.depthSlider.value = String(state.depthLimit);
  el.depthVal.textContent = String(state.depthLimit);
  el.loopguardCheckbox.checked = state.loopGuard;

  el.speedSlider.value = String(state.speedSlider);
  el.speedLabel.textContent = `${stepsPerSecond()}/s`;

  // Field Guide for Explore mode
  const algoA = getAlgorithm(state.algoA);
  el.guideTitle.textContent = algoA.name;
  el.guideSection.textContent = algoA.aimaSection;
  el.guideFormula.textContent = algoA.formula;
  el.guideSummary.textContent = algoA.summary;
  el.guideWatch.textContent = algoA.watchFor;
  el.guideFrontier.textContent = algoA.frontierType;
  el.guideTime.textContent = algoA.timeComplexity;
  el.guideSpace.textContent = algoA.spaceComplexity;
  el.guideComplete.textContent = algoA.complete;
  el.guideOptimal.textContent = algoA.optimal;

  if (isNeuro) {
    el.memoryModelTag.textContent = state.neuroEpistemic > 0 ? 'DA/5-HT + Epistemic' : 'Opponent DA/5-HT';
  } else if (isAnneal) {
    el.memoryModelTag.textContent =
      state.annealDriver === 'memory'
        ? `RAM Cap ${state.annealMemoryBudget}`
        : state.annealDriver === 'time'
          ? `Time Cap ${state.annealTimeBudget}`
          : `Hybrid ${state.annealTimeBudget}t / ${state.annealMemoryBudget}m`;
  } else if (algoA.memoryModel === 'tree' && !state.loopGuard) {
    el.memoryModelTag.textContent = 'Tree RAM O(bd)';
  } else if (algoA.memoryModel === 'tree' && state.loopGuard) {
    el.memoryModelTag.textContent = 'Loop-Guarded';
  } else {
    el.memoryModelTag.textContent = 'Graph RAM';
  }
}

function updatePlayButton() {
  el.iconPlay.classList.toggle('is-hidden', state.playing);
  el.iconPause.classList.toggle('is-hidden', !state.playing);
  el.playLabel.textContent = state.playing ? 'Pause' : 'Play';
}

function loadTerrain(terrainId, { autoRun = true } = {}) {
  state.terrainId = terrainId;
  state.grid = buildTerrain(terrainId, state.seed);
  if (!state.loopGuardManual) {
    state.loopGuard = !state.grid.treeLike;
  }
  rendererA.setGrid(state.grid);
  rendererA.ensureTerrainBuilt();
  for (const slot of state.raceSlots) {
    slot.renderer.setGrid(state.grid);
  }
  if (autoRun) {
    recomputeSearches({ autoPlay: true });
  }
}

function runSingleAlgo(algoId) {
  const algo = getAlgorithm(algoId);
  return algo.run(state.grid, {
    allowDiagonal: state.allowDiagonal,
    heuristic: state.heuristic,
    weight: state.weight,
    depthLimit: state.depthLimit,
    loopGuard: state.loopGuard,
    driver: state.annealDriver,
    schedule: state.annealSchedule,
    exploreBasis: state.annealBasis,
    timeBudget: state.annealTimeBudget,
    memoryBudget: state.annealMemoryBudget,
    minTemp: state.annealMinTemp,
    maxTemp: state.annealMaxTemp,
    thermalNoise: state.annealNoise,
    noiseSeed: state.annealNoiseSeed,
    baselineDA: state.neuroBaselineDA,
    baseline5HT: state.neuroBaseline5HT,
    reactivity: state.neuroReactivity,
    epistemicWeight: state.neuroEpistemic,
    stochasticNoise: state.neuroNoise,
  });
}

function updateAnnealAnalytics() {
  if (state.mode !== 'anneal' || !state.grid || !state.resultA) return;

  const optCost = state.baseline && state.baseline.found ? state.baseline.cost : Infinity;
  const bfs = runSingleAlgo('bfs');
  const ucs = runSingleAlgo('ucs');
  const astar = runSingleAlgo('astar');
  const greedy = runSingleAlgo('greedy');
  const coolRes = state.annealDirection === 'cool' ? state.resultA : runSingleAlgo('annealed');
  const heatRes = state.annealDirection === 'heat' ? state.resultA : runSingleAlgo('annealed-heat');

  const rows = [
    { name: 'BFS (hop)', res: bfs, rowClass: '' },
    { name: 'UCS (T=1)', res: ucs, rowClass: '' },
    { name: 'A* (T=0.5)', res: astar, rowClass: '' },
    {
      name: `Cool (1->${state.annealMinTemp.toFixed(1)})`,
      res: coolRes,
      rowClass: state.annealDirection === 'cool' ? 'is-annealed' : 'is-annealed-alt',
    },
    {
      name: `Heat (0->${state.annealMaxTemp.toFixed(1)})`,
      res: heatRes,
      rowClass: state.annealDirection === 'heat' ? 'is-annealed' : 'is-annealed-alt',
    },
    { name: 'Greedy (T=0)', res: greedy, rowClass: '' },
  ];

  el.annealBenchBody.innerHTML = '';
  for (const row of rows) {
    const tr = document.createElement('tr');
    if (row.rowClass) tr.className = row.rowClass;
    const costStr = row.res.found ? row.res.pathCost.toFixed(1) : 'None';
    let vsStr = '-';
    let vsClass = '';
    if (row.res.found && Number.isFinite(optCost)) {
      const diff = row.res.pathCost - optCost;
      if (Math.abs(diff) < 1e-3) {
        vsStr = 'Opt';
        vsClass = 'bench-opt';
      } else {
        vsStr = `+${Math.round((diff / optCost) * 100)}%`;
        vsClass = 'bench-sub';
      }
    }
    tr.innerHTML = `
      <td>${row.name}</td>
      <td>${row.res.nodesExpanded}</td>
      <td>${row.res.peakMemory}</td>
      <td>${costStr}</td>
      <td class="${vsClass}">${vsStr}</td>
    `;
    el.annealBenchBody.appendChild(tr);
  }

  const sweepDriver = state.annealDriver === 'memory' ? 'memory' : 'time';
  const activeDir = state.annealDirection;
  const revDir = activeDir === 'cool' ? 'heat' : 'cool';
  el.sweepActiveLabel.textContent = activeDir === 'cool' ? 'Cool' : 'Heat';
  el.sweepRevLabel.textContent = revDir === 'cool' ? 'Cool' : 'Heat';
  el.sweepResLabel.textContent = sweepDriver === 'memory' ? 'RAM' : 'Exp';

  const sharedSweepOpts = {
    allowDiagonal: state.allowDiagonal,
    heuristic: state.heuristic,
    driver: sweepDriver,
    schedule: state.annealSchedule,
    exploreBasis: state.annealBasis,
    minTemp: state.annealMinTemp,
    maxTemp: state.annealMaxTemp,
    thermalNoise: state.annealNoise,
    noiseSeed: state.annealNoiseSeed,
  };

  const sweepRows = runBudgetSweep(state.grid, { ...sharedSweepOpts, direction: activeDir });
  const compareRows = runBudgetSweep(state.grid, { ...sharedSweepOpts, direction: revDir });

  const selectedBudget = sweepDriver === 'memory' ? state.annealMemoryBudget : state.annealTimeBudget;
  state.sweepHitPoints = renderSweepChart(el.sweepChart, sweepRows, {
    optimalCost: optCost,
    selectedBudget,
    driver: sweepDriver,
    compareRows,
  });
}

function updateNeuroAnalytics() {
  if (state.mode !== 'neuro' || !state.grid || !state.resultA) return;

  const optCost = state.baseline && state.baseline.found ? state.baseline.cost : Infinity;
  const astar = runSingleAlgo('astar');
  const cool = runSingleAlgo('annealed');
  const heat = runSingleAlgo('annealed-heat');
  const cur = state.resultA;
  const imp = runNeuromodSearch(state.grid, {
    allowDiagonal: state.allowDiagonal,
    heuristic: state.heuristic,
    baselineDA: 0.94,
    baseline5HT: 0.08,
    reactivity: 0.5,
    epistemicWeight: 0,
  });
  const caut = runNeuromodSearch(state.grid, {
    allowDiagonal: state.allowDiagonal,
    heuristic: state.heuristic,
    baselineDA: 0.12,
    baseline5HT: 0.94,
    reactivity: 0.5,
    epistemicWeight: 0,
  });

  const rows = [
    { name: 'A* (static)', res: astar, rowClass: '' },
    { name: 'Cool (open-loop)', res: cool, rowClass: '' },
    { name: 'Heat (open-loop)', res: heat, rowClass: '' },
    { name: 'DA / 5-HT (live)', res: cur, rowClass: 'is-neuro' },
    { name: 'Impulsive (Hi DA)', res: imp, rowClass: '' },
    { name: 'Cautious (Hi 5HT)', res: caut, rowClass: '' },
  ];

  el.neuroBenchBody.innerHTML = '';
  for (const row of rows) {
    const tr = document.createElement('tr');
    if (row.rowClass) tr.className = row.rowClass;
    const costStr = row.res.found ? row.res.pathCost.toFixed(1) : 'None';
    let vsStr = '-';
    let vsClass = '';
    if (row.res.found && Number.isFinite(optCost)) {
      const diff = row.res.pathCost - optCost;
      if (Math.abs(diff) < 1e-3) {
        vsStr = 'Opt';
        vsClass = 'bench-opt';
      } else {
        vsStr = `+${Math.round((diff / optCost) * 100)}%`;
        vsClass = 'bench-sub';
      }
    }
    tr.innerHTML = `
      <td>${row.name}</td>
      <td>${row.res.nodesExpanded}</td>
      <td>${row.res.peakMemory}</td>
      <td>${costStr}</td>
      <td class="${vsClass}">${vsStr}</td>
    `;
    el.neuroBenchBody.appendChild(tr);
  }

  const phaseData = runNeuromodPhaseMap(state.grid, {
    allowDiagonal: state.allowDiagonal,
    heuristic: state.heuristic,
    reactivity: state.neuroReactivity,
    epistemicWeight: state.neuroEpistemic,
    stochasticNoise: state.neuroNoise,
    noiseSeed: state.neuroNoiseSeed,
  });

  state.phaseHitRects = renderNeuromodPhaseMap(el.neuroPhaseChart, phaseData, {
    optimalCost: optCost,
    baselineDA: state.neuroBaselineDA,
    baseline5HT: state.neuroBaseline5HT,
  });
}

function recomputeSearches({ autoPlay = false, keepStep = false } = {}) {
  state.baseline = computeOptimalBaseline(state.grid, state.allowDiagonal);

  if (state.mode === 'race') {
    if (state.raceSlots.length !== state.raceLineup.length) {
      rebuildRaceArenaDOM();
    }
    let maxS = 1;
    for (const slot of state.raceSlots) {
      slot.result = runSingleAlgo(slot.algoId);
      slot.replayer = new TraceReplayer(slot.result.trace);
      if (slot.replayer.totalSteps > maxS) maxS = slot.replayer.totalSteps;
    }
    state.maxSteps = maxS;
  } else {
    const primaryAlgo =
      state.mode === 'neuro'
        ? 'neuromod'
        : state.mode === 'anneal'
          ? (state.annealDirection === 'heat' ? 'annealed-heat' : 'annealed')
          : state.algoA;
    state.resultA = runSingleAlgo(primaryAlgo);
    state.replayerA = new TraceReplayer(state.resultA.trace);
    state.maxSteps = state.replayerA.totalSteps;
  }

  el.timelineSlider.max = String(Math.max(0, state.maxSteps - 1));

  if (keepStep) {
    seekStep(Math.min(state.currentStep, Math.max(0, state.maxSteps - 1)));
  } else {
    state.playbackElapsedMs = 0;
    state.stepAccumulator = 0;
    seekStep(0);
    state.playing = autoPlay;
  }

  syncControlsUI();
  updatePlayButton();
  updateTelemetry();
  if (state.mode === 'anneal') {
    requestAnimationFrame(() => updateAnnealAnalytics());
  } else if (state.mode === 'neuro') {
    requestAnimationFrame(() => updateNeuroAnalytics());
  }
}

function seekStep(step) {
  const clamped = Math.max(0, Math.min(Math.max(0, state.maxSteps - 1), step));
  state.currentStep = clamped;
  if (state.mode === 'race') {
    for (const slot of state.raceSlots) {
      if (slot.replayer) {
        slot.replayer.seek(Math.min(clamped, slot.replayer.totalSteps - 1));
      }
    }
  } else if (state.replayerA) {
    state.replayerA.seek(Math.min(clamped, state.replayerA.totalSteps - 1));
  }
  el.timelineSlider.value = String(clamped);
  el.stepCounter.textContent = `${clamped + 1} / ${Math.max(1, state.maxSteps)}`;
  updateTelemetry();
}

function updateBoundPill(pillEl, m) {
  if (!m) {
    pillEl.classList.add('is-hidden');
    return;
  }
  if (typeof m.da === 'number' && typeof m.ser === 'number') {
    pillEl.textContent = `DA ${m.da.toFixed(2)} / 5-HT ${m.ser.toFixed(2)} | ${m.regimeLabel || ''}`;
    const [r, g, b] = neuromodRGB(m.da, m.ser);
    pillEl.style.color = `rgb(${r}, ${g}, ${b})`;
    pillEl.classList.remove('is-hidden');
    return;
  }
  if (typeof m.temperature === 'number') {
    pillEl.textContent = `T = ${m.temperature.toFixed(2)} | ${m.regimeLabel || 'Annealing'}`;
    const [r, g, b] = thermalRGB(m.temperature);
    pillEl.style.color = `rgb(${r}, ${g}, ${b})`;
    pillEl.classList.remove('is-hidden');
    return;
  }
  pillEl.style.color = '';
  const parts = [];
  if (m.iteration !== null && m.iteration !== undefined) {
    parts.push(`Wave #${m.iteration}`);
  }
  if (m.bound !== null && m.bound !== undefined) {
    const bStr = Number.isFinite(m.bound)
      ? (Number.isInteger(m.bound) ? String(m.bound) : m.bound.toFixed(1))
      : 'INF';
    parts.push(`Bound ${bStr}`);
  }
  if (m.altBound !== null && m.altBound !== undefined) {
    parts.push(`Alt ${m.altBound.toFixed(1)}`);
  }

  if (parts.length > 0) {
    pillEl.textContent = parts.join(' | ');
    pillEl.classList.remove('is-hidden');
  } else {
    pillEl.classList.add('is-hidden');
  }
}

function updateRaceArenaTelemetry() {
  const gridSize = state.grid ? state.grid.size : 704;
  const optCost = state.baseline && state.baseline.found ? state.baseline.cost : Infinity;
  el.raceOptBadge.textContent = Number.isFinite(optCost)
    ? `Optimal C*: ${optCost.toFixed(1)}`
    : 'Unreachable';

  let sharedPeak = 10;
  for (const slot of state.raceSlots) {
    if (slot.result && slot.result.peakMemory > sharedPeak) {
      sharedPeak = slot.result.peakMemory;
    }
  }

  // Compute live finish order (by totalSteps for solved racers that have already crossed the finish line!)
  const finishedSolved = state.raceSlots
    .filter((s) => s.result && s.result.found && s.replayer && s.replayer.currentStep >= s.replayer.totalSteps - 1)
    .sort((a, b) => a.replayer.totalSteps - b.replayer.totalSteps || a.result.pathCost - b.result.pathCost);

  const finishRankMap = new Map();
  finishedSolved.forEach((s, idx) => finishRankMap.set(s.algoId, idx + 1));

  // Update each racer card
  for (const slot of state.raceSlots) {
    const { result: res, replayer: rep, dom } = slot;
    if (!res || !rep || !rep.metrics) continue;
    const m = rep.metrics;
    const done = rep.currentStep >= rep.totalSteps - 1;
    const rank = finishRankMap.get(slot.algoId) || null;
    const isOpt = done && res.found && Number.isFinite(optCost) && Math.abs(res.pathCost - optCost) < 1e-3;

    dom.card.classList.toggle('is-finished', done && res.found);
    dom.card.classList.toggle('is-optimal', isOpt);

    dom.rankPill.textContent = rank ? `#${rank}` : done ? '--' : '...';
    dom.rankPill.className = `rank-pill${rank && rank <= 3 ? ` rank-${rank}` : ''}`;

    if (done) {
      if (!res.found) {
        dom.statusEl.textContent = res.cutoff ? `Cutoff L=${state.depthLimit}` : 'Stopped';
        dom.statusEl.className = 'racer-status is-sub';
      } else if (isOpt) {
        dom.statusEl.textContent = `Opt ${res.pathCost.toFixed(1)}`;
        dom.statusEl.className = 'racer-status is-opt';
      } else {
        const pct = Math.round(((res.pathCost - optCost) / optCost) * 100);
        dom.statusEl.textContent = `+${pct}% (${res.pathCost.toFixed(1)})`;
        dom.statusEl.className = 'racer-status is-sub';
      }
    } else {
      dom.statusEl.textContent = `Step ${rep.currentStep + 1}`;
      dom.statusEl.className = 'racer-status';
    }

    // Mini overlay badge for Annealing / DA-5HT / Iterative bounds
    if (typeof m.da === 'number' && typeof m.ser === 'number') {
      const [r, g, b] = neuromodRGB(m.da, m.ser);
      dom.miniPill.textContent = `DA ${m.da.toFixed(2)} / 5HT ${m.ser.toFixed(2)}`;
      dom.miniPill.style.color = `rgb(${r}, ${g}, ${b})`;
      dom.miniPill.classList.remove('is-hidden');
    } else if (typeof m.temperature === 'number') {
      const [r, g, b] = thermalRGB(m.temperature);
      dom.miniPill.textContent = `T = ${m.temperature.toFixed(2)}`;
      dom.miniPill.style.color = `rgb(${r}, ${g}, ${b})`;
      dom.miniPill.classList.remove('is-hidden');
    } else if (m.iteration !== null && m.iteration !== undefined) {
      dom.miniPill.textContent = `Wave #${m.iteration}`;
      dom.miniPill.style.color = '#f8d884';
      dom.miniPill.classList.remove('is-hidden');
    } else {
      dom.miniPill.classList.add('is-hidden');
    }

    const closed = Math.max(0, m.currentMemory - m.frontierSize);
    const front = Math.min(m.currentMemory, m.frontierSize);
    const rPct = Math.min(100, (closed / gridSize) * 100);
    const fPct = Math.min(100 - rPct, (front / gridSize) * 100);
    dom.barReached.style.width = `${rPct.toFixed(1)}%`;
    dom.barFrontier.style.width = `${fPct.toFixed(1)}%`;

    renderMemorySparkline(dom.spark, res.trace.memoryHistory, rep.currentStep, sharedPeak);

    dom.expEl.textContent = String(m.expanded);
    dom.ramEl.textContent = String(m.peakMemory);
    dom.costEl.textContent = done ? (res.found ? res.pathCost.toFixed(1) : 'None') : m.currentCost.toFixed(1);
    dom.cpuEl.textContent = `${res.computeTimeMs.toFixed(1)}ms`;
  }

  // Build live sortable leaderboard rows
  const entries = state.raceSlots
    .filter((s) => s.result && s.replayer && s.replayer.metrics)
    .map((s) => {
      const m = s.replayer.metrics;
      const done = s.replayer.currentStep >= s.replayer.totalSteps - 1;
      const solvedNow = done && s.result.found;
      return {
        slot: s,
        algo: s.algo,
        res: s.result,
        m,
        done,
        solvedNow,
        finishStep: solvedNow ? s.replayer.totalSteps : Infinity,
        cost: solvedNow ? s.result.pathCost : Infinity,
        expanded: m.expanded,
        peakMem: m.peakMemory,
        cpu: s.result.computeTimeMs,
      };
    });

  const bestExp = Math.min(...entries.filter((e) => e.solvedNow).map((e) => e.expanded), Infinity);
  const bestMem = Math.min(...entries.filter((e) => e.solvedNow).map((e) => e.peakMem), Infinity);
  const bestCpu = Math.min(...entries.filter((e) => e.solvedNow).map((e) => e.cpu), Infinity);

  entries.sort((a, b) => {
    if (state.raceSortBy === 'cost') {
      if (a.cost !== b.cost) return a.cost - b.cost;
      return a.expanded - b.expanded;
    }
    if (state.raceSortBy === 'expanded') {
      if (a.solvedNow !== b.solvedNow) return a.solvedNow ? -1 : 1;
      return a.expanded - b.expanded;
    }
    if (state.raceSortBy === 'memory') {
      if (a.solvedNow !== b.solvedNow) return a.solvedNow ? -1 : 1;
      return a.peakMem - b.peakMem;
    }
    if (state.raceSortBy === 'cpu') {
      if (a.solvedNow !== b.solvedNow) return a.solvedNow ? -1 : 1;
      return a.cpu - b.cpu;
    }
    // Default: finish order
    if (a.finishStep !== b.finishStep) return a.finishStep - b.finishStep;
    return a.cost - b.cost || a.expanded - b.expanded;
  });

  el.raceLeaderboardBody.innerHTML = '';
  entries.forEach((e, idx) => {
    const tr = document.createElement('tr');
    const isOpt = e.solvedNow && Number.isFinite(optCost) && Math.abs(e.cost - optCost) < 1e-3;

    let statusText = 'Scouting';
    let statusCls = '';
    let vsText = '-';
    let vsCls = '';
    if (e.done) {
      if (!e.res.found) {
        statusText = e.res.cutoff ? `Cutoff (L=${state.depthLimit})` : 'Stopped';
        statusCls = 'bench-sub';
      } else if (isOpt) {
        statusText = 'Optimal';
        statusCls = 'bench-opt';
        vsText = 'Opt';
        vsCls = 'bench-opt';
      } else {
        const pct = Math.round(((e.cost - optCost) / optCost) * 100);
        statusText = 'Finished';
        vsText = `+${pct}%`;
        vsCls = 'bench-sub';
      }
    } else {
      const pctDone = Math.round(((e.slot.replayer.currentStep + 1) / Math.max(1, e.slot.replayer.totalSteps)) * 100);
      statusText = `Scouting ${pctDone}%`;
    }

    const famCls =
      e.algo.category === 'DA / 5-HT'
        ? 'lb-fam lb-fam-neuro'
        : e.algo.category === 'Hybrid'
          ? 'lb-fam lb-fam-hybrid'
          : 'lb-fam';

    tr.innerHTML = `
      <td>#${idx + 1}</td>
      <td>${e.algo.name}</td>
      <td><span class="${famCls}">${e.algo.category}</span></td>
      <td class="${statusCls}">${statusText}</td>
      <td class="${e.solvedNow && e.expanded === bestExp ? 'lb-best' : ''}">${e.expanded}</td>
      <td class="${e.solvedNow && e.peakMem === bestMem ? 'lb-best' : ''}">${e.peakMem}</td>
      <td class="${isOpt ? 'bench-opt' : ''}">${e.solvedNow ? e.cost.toFixed(1) : e.m.currentCost.toFixed(1)}</td>
      <td class="${vsCls}">${vsText}</td>
      <td>${e.solvedNow ? e.res.pathSteps : '-'}</td>
      <td class="${e.solvedNow && e.cpu === bestCpu ? 'lb-best' : ''}">${e.cpu.toFixed(2)}</td>
    `;
    el.raceLeaderboardBody.appendChild(tr);
  });
}

function updateTelemetry() {
  if (state.mode === 'race') {
    updateRaceArenaTelemetry();
    return;
  }

  const gridSize = state.grid ? state.grid.size : 704;
  const res = state.resultA;
  const rep = state.replayerA;
  const mA = rep ? rep.metrics : null;
  if (!res || !rep || !mA) return;

  el.statusPillA.textContent = mA.statusText || 'Exploring...';
  updateBoundPill(el.boundPillA, mA);

  const atEnd = rep.currentStep >= rep.totalSteps - 1;

  // Thermal Gauge (Annealing Lab)
  if (state.mode === 'anneal' && typeof mA.temperature === 'number') {
    const T = mA.temperature;
    const [r, g, b] = thermalRGB(T);
    el.tempLive.textContent = `T = ${T.toFixed(2)}`;
    el.tempLive.style.color = `rgb(${r}, ${g}, ${b})`;
    el.tempRegime.textContent = mA.regimeLabel || '';
    const baseSym = state.annealBasis === 'bfs' ? 'd' : 'g';
    el.tempFormula.textContent = `${T.toFixed(2)}${baseSym} + ${(1 - T).toFixed(2)}h`;
    el.tempPin.style.left = `${(T * 100).toFixed(1)}%`;
  }

  // Neuromodulator DA / 5-HT Photometry Gauges (DA / 5-HT Lab)
  if (state.mode === 'neuro' && typeof mA.da === 'number' && typeof mA.ser === 'number') {
    el.neuroDALive.textContent = mA.da.toFixed(2);
    el.neuroSerLive.textContent = mA.ser.toFixed(2);
    el.neuroBarDA.style.width = `${(mA.da * 100).toFixed(1)}%`;
    el.neuroBarSer.style.width = `${(mA.ser * 100).toFixed(1)}%`;
    const gDrive = 0.08 + 1.55 * mA.ser;
    const hDrive = 0.08 + 1.55 * mA.da;
    const wG = gDrive / (gDrive + hDrive);
    el.neuroWeightsLive.textContent = `${wG.toFixed(2)}g + ${(1 - wG).toFixed(2)}h`;
    el.neuroRegimeLive.textContent = mA.regimeLabel || '';
    const dStr = typeof mA.delta === 'number' ? mA.delta.toFixed(1) : '0.0';
    el.neuroDeltaLive.textContent = `delta ${dStr}`;
  }

  // Memory Meter
  el.memLive.textContent = String(mA.currentMemory);
  el.memPeak.textContent = String(mA.peakMemory);
  el.memFrontier.textContent = String(mA.frontierSize);
  el.memReached.textContent = String(mA.reachedSize);
  el.memCapacity.textContent = String(gridSize);

  const closedCount = Math.max(0, mA.currentMemory - mA.frontierSize);
  const frontierCount = Math.min(mA.currentMemory, mA.frontierSize);
  const reachedPct = Math.min(100, (closedCount / gridSize) * 100);
  const frontierPct = Math.min(100 - reachedPct, (frontierCount / gridSize) * 100);
  const peakPct = Math.min(100, (mA.peakMemory / gridSize) * 100);

  el.barReached.style.width = `${reachedPct.toFixed(1)}%`;
  el.barFrontier.style.width = `${frontierPct.toFixed(1)}%`;
  el.barPeakPin.style.left = `${peakPct.toFixed(1)}%`;

  const hasResets = res.trace.memoryHistory.some((h) => h.isReset);
  if (state.mode === 'neuro') {
    el.sparkNote.textContent = 'green = DA, violet = 5-HT';
    el.sparkNote.classList.remove('is-hidden');
  } else if (state.mode === 'anneal') {
    el.sparkNote.textContent =
      state.annealDriver === 'time' ? 'orange->cyan = T(step)' : 'dashed = RAM budget, color = T';
    el.sparkNote.classList.remove('is-hidden');
  } else {
    el.sparkNote.textContent = 'gold ticks = memory reset';
    el.sparkNote.classList.toggle('is-hidden', !hasResets);
  }

  renderMemorySparkline(el.memorySparkline, res.trace.memoryHistory, rep.currentStep, null, {
    ramBudgetLine:
      state.mode === 'anneal' && (state.annealDriver === 'memory' || state.annealDriver === 'hybrid')
        ? state.annealMemoryBudget
        : null,
  });

  // Timer & Telemetry
  el.playbackTimer.textContent = formatTimer(state.playbackElapsedMs);
  el.cpuTimer.textContent = `${res.computeTimeMs.toFixed(2)} ms`;
  el.statExpanded.textContent = String(mA.expanded);
  el.statGenerated.textContent = String(mA.generated);

  const optCost = state.baseline && state.baseline.found ? state.baseline.cost : Infinity;
  el.statOptimal.textContent = Number.isFinite(optCost) ? optCost.toFixed(1) : '-';

  if (atEnd) {
    if (res.found) {
      el.statCost.textContent = res.pathCost.toFixed(1);
      el.statSteps.textContent = String(res.pathSteps);
      const diff = res.pathCost - optCost;
      if (Math.abs(diff) < 1e-3) {
        el.optimalityPill.textContent = 'Optimal';
        el.optimalityPill.className = 'pill-badge badge-ok';
      } else {
        const pct = Math.round((diff / optCost) * 100);
        el.optimalityPill.textContent = `+${pct}% Suboptimal`;
        el.optimalityPill.className = 'pill-badge badge-warn';
      }
    } else if (res.cutoff) {
      el.statCost.textContent = 'Cutoff';
      el.statSteps.textContent = '-';
      el.optimalityPill.textContent = `Cutoff (L=${state.depthLimit})`;
      el.optimalityPill.className = 'pill-badge badge-warn';
    } else if (res.stepLimitHit) {
      el.statCost.textContent = 'Cap';
      el.statSteps.textContent = '-';
      el.optimalityPill.textContent = 'Step Cap Hit';
      el.optimalityPill.className = 'pill-badge badge-danger';
    } else {
      el.statCost.textContent = 'None';
      el.statSteps.textContent = '-';
      el.optimalityPill.textContent = 'Unreachable';
      el.optimalityPill.className = 'pill-badge badge-danger';
    }
  } else {
    el.statCost.textContent = mA.currentCost > 0 ? mA.currentCost.toFixed(1) : '0.0';
    el.statSteps.textContent = '-';
    el.optimalityPill.textContent = state.playing ? 'Scouting' : 'Paused';
    el.optimalityPill.className = 'pill-badge';
  }

  if (typeof mA.da === 'number' && typeof mA.ser === 'number') {
    el.statExtraLabel.textContent = 'Ratio w_h / w_g';
    el.statExtra.textContent = Number.isFinite(mA.effectiveWeight)
      ? `${mA.effectiveWeight.toFixed(2)}x`
      : 'INF';
  } else if (typeof mA.temperature === 'number') {
    el.statExtraLabel.textContent = 'Effective W_h/W_e';
    el.statExtra.textContent = Number.isFinite(mA.effectiveWeight)
      ? mA.effectiveWeight.toFixed(2)
      : 'INF (Greedy)';
  } else if (mA.bound !== null && mA.bound !== undefined) {
    el.statExtraLabel.textContent = mA.iteration ? `Wave #${mA.iteration} Bound` : 'Active Bound';
    el.statExtra.textContent = Number.isFinite(mA.bound) ? mA.bound.toFixed(1) : 'INF';
  } else {
    el.statExtraLabel.textContent = 'Frontier Size';
    el.statExtra.textContent = String(mA.frontierSize);
  }
}

function updateHoverInspector(pillEl, replayer, idx) {
  if (idx < 0 || !state.grid || !replayer) {
    pillEl.classList.add('is-hidden');
    return;
  }
  const { x, y } = state.grid.coords(idx);
  const st = replayer.cellState[idx];

  if (state.fogOfWar && st === CELL_STATE.UNEXPLORED && idx !== state.grid.start) {
    pillEl.textContent = `(${x}, ${y}) Unexplored darkness`;
    pillEl.classList.remove('is-hidden');
    return;
  }

  const b = BIOME_INFO[state.grid.cells[idx]];
  const parts = [`(${x}, ${y}) ${b.name} (${b.short})`, STATE_LABELS[st] || ''];
  const g = replayer.cellG[idx];
  const h = replayer.cellH[idx];
  const f = replayer.cellF[idx];
  if (Number.isFinite(g)) parts.push(`g=${g.toFixed(1)}`);
  if (Number.isFinite(h) && h > 0) parts.push(`h=${h.toFixed(1)}`);
  if (Number.isFinite(f)) parts.push(`f=${f.toFixed(1)}`);

  pillEl.textContent = parts.filter(Boolean).join(' | ');
  pillEl.classList.remove('is-hidden');
}

function selectSingleAlgorithm(algoId) {
  state.algoA = algoId;
  state.savedSingleAlgo = algoId;
  const algo = getAlgorithm(algoId);
  if (state.autoPairTerrain && algo.signatureTerrain !== state.terrainId) {
    state.loopGuardManual = false;
    loadTerrain(algo.signatureTerrain, { autoRun: true });
  } else {
    recomputeSearches({ autoPlay: true });
  }
}

function applyAnnealPreset(index) {
  const p = ANNEAL_PRESETS[index];
  if (!p) return;
  state.activeAnnealPreset = index;
  state.annealDirection = p.direction || 'cool';
  state.annealDriver = p.driver;
  state.annealSchedule = p.schedule;
  state.annealBasis = p.exploreBasis;
  state.annealTimeBudget = p.timeBudget;
  state.annealMemoryBudget = p.memoryBudget;
  state.annealMinTemp = p.minTemp;
  state.annealMaxTemp = p.maxTemp ?? 0.5;
  state.annealNoise = p.thermalNoise;
  state.loopGuardManual = false;

  loadTerrain(p.terrain, { autoRun: true });
}

function applyNeuroPreset(index) {
  const p = NEURO_PRESETS[index];
  if (!p) return;
  state.activeNeuroPreset = index;
  state.neuroBaselineDA = p.baselineDA;
  state.neuroBaseline5HT = p.baseline5HT;
  state.neuroReactivity = p.reactivity;
  state.neuroEpistemic = p.epistemicWeight;
  state.neuroNoise = p.stochasticNoise;
  state.loopGuardManual = false;

  loadTerrain(p.terrain, { autoRun: true });
}

function setMode(nextMode) {
  if (state.mode === nextMode) return;
  if (state.mode === 'single') {
    state.savedSingleAlgo = state.algoA;
  }
  state.mode = nextMode;

  if (
    nextMode === 'single' &&
    (state.algoA === 'annealed' ||
      state.algoA === 'annealed-heat' ||
      state.algoA.startsWith('neuromod'))
  ) {
    state.algoA = state.savedSingleAlgo || 'astar';
  }

  syncControlsUI();

  if (nextMode === 'race') {
    requestAnimationFrame(() => {
      rendererA.ensureTerrainBuilt();
      rebuildRaceArenaDOM();
      recomputeSearches({ autoPlay: true });
    });
  } else if (nextMode === 'anneal') {
    requestAnimationFrame(() => {
      rendererA.resize();
      if (state.activeAnnealPreset >= 0 && state.terrainId === 'mountain-pass') {
        applyAnnealPreset(0);
      } else {
        recomputeSearches({ autoPlay: true });
      }
    });
  } else if (nextMode === 'neuro') {
    requestAnimationFrame(() => {
      rendererA.resize();
      if (state.activeNeuroPreset >= 0 && state.terrainId === 'mountain-pass') {
        applyNeuroPreset(0);
      } else {
        recomputeSearches({ autoPlay: true });
      }
    });
  } else {
    requestAnimationFrame(() => {
      rendererA.resize();
      recomputeSearches({ autoPlay: false });
    });
  }
}

function applyBrushAt(tile) {
  if (!tile || state.brush === 'inspect') return false;
  let changed = false;
  if (state.brush === 'start') {
    changed = state.grid.setStart(tile.x, tile.y);
  } else if (state.brush === 'goal') {
    changed = state.grid.setGoal(tile.x, tile.y);
  } else {
    const biome = Number(state.brush);
    if (state.grid.cells[tile.idx] !== biome) {
      state.grid.setCell(tile.x, tile.y, biome);
      changed = true;
    }
  }
  if (changed) {
    rendererA.markTerrainDirty();
    rendererA.ensureTerrainBuilt();
    recomputeSearches({ autoPlay: false, keepStep: false });
  }
  return changed;
}

function bindPrimaryCanvasEvents() {
  const canvas = el.canvasA;
  canvas.addEventListener('pointerdown', (e) => {
    if (state.brush === 'inspect') return;
    canvas.setPointerCapture(e.pointerId);
    state.isPainting = true;
    state.playing = false;
    updatePlayButton();
    const tile = rendererA.clientToTile(e.clientX, e.clientY);
    applyBrushAt(tile);
  });

  canvas.addEventListener('pointermove', (e) => {
    const tile = rendererA.clientToTile(e.clientX, e.clientY);
    state.hoveredIdxA = tile ? tile.idx : -1;
    updateHoverInspector(el.hoverPillA, state.replayerA, state.hoveredIdxA);
    if (state.isPainting && tile) {
      applyBrushAt(tile);
    }
  });

  canvas.addEventListener('pointerup', () => {
    state.isPainting = false;
  });

  canvas.addEventListener('pointerleave', () => {
    state.isPainting = false;
    state.hoveredIdxA = -1;
    updateHoverInspector(el.hoverPillA, state.replayerA, -1);
  });
}

function bindRaceCanvasEvents(canvas, slot) {
  canvas.addEventListener('pointerdown', (e) => {
    if (state.brush === 'inspect') return;
    canvas.setPointerCapture(e.pointerId);
    state.isPainting = true;
    state.playing = false;
    updatePlayButton();
    const tile = slot.renderer.clientToTile(e.clientX, e.clientY);
    applyBrushAt(tile);
  });

  canvas.addEventListener('pointermove', (e) => {
    const tile = slot.renderer.clientToTile(e.clientX, e.clientY);
    slot.hoveredIdx = tile ? tile.idx : -1;
    if (state.isPainting && tile) {
      applyBrushAt(tile);
    }
  });

  canvas.addEventListener('pointerup', () => {
    state.isPainting = false;
  });

  canvas.addEventListener('pointerleave', () => {
    state.isPainting = false;
    slot.hoveredIdx = -1;
  });
}

function bindEvents() {
  // Mode tabs
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.mode));
  });

  // View toggles
  el.toggleFog.addEventListener('click', () => {
    state.fogOfWar = !state.fogOfWar;
    el.toggleFog.classList.toggle('is-active', state.fogOfWar);
    el.toggleFog.setAttribute('aria-pressed', String(state.fogOfWar));
  });

  el.toggleGoalPin.addEventListener('click', () => {
    state.showGoalPin = !state.showGoalPin;
    el.toggleGoalPin.classList.toggle('is-active', state.showGoalPin);
    el.toggleGoalPin.setAttribute('aria-pressed', String(state.showGoalPin));
  });

  el.toggleGrid.addEventListener('click', () => {
    state.showGrid = !state.showGrid;
    el.toggleGrid.classList.toggle('is-active', state.showGrid);
    el.toggleGrid.setAttribute('aria-pressed', String(state.showGrid));
  });

  el.heatmapSelect.addEventListener('change', (e) => {
    state.heatmap = e.target.value;
  });

  // Terrain & options
  el.terrainSelect.addEventListener('change', (e) => {
    state.loopGuardManual = false;
    state.activeAnnealPreset = -1;
    state.activeNeuroPreset = -1;
    loadTerrain(e.target.value, { autoRun: true });
  });

  el.btnNewSeed.addEventListener('click', () => {
    state.seed = (state.seed * 1664525 + 1013904223) >>> 0;
    loadTerrain('procedural-frontier', { autoRun: true });
  });

  el.btnResetMap.addEventListener('click', () => {
    state.loopGuardManual = false;
    loadTerrain(state.terrainId, { autoRun: true });
  });

  el.autoPairTerrain.addEventListener('change', (e) => {
    state.autoPairTerrain = e.target.checked;
  });

  document.querySelectorAll('[data-diag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.allowDiagonal = btn.dataset.diag === 'true';
      recomputeSearches({ autoPlay: true });
    });
  });

  el.heuristicSelect.addEventListener('change', (e) => {
    state.heuristic = e.target.value;
    recomputeSearches({ autoPlay: true });
  });

  el.weightSlider.addEventListener('input', (e) => {
    state.weight = Number(e.target.value);
    el.weightVal.textContent = state.weight.toFixed(2).replace(/\.00$/, '.0');
    recomputeSearches({ autoPlay: false, keepStep: false });
  });

  el.depthSlider.addEventListener('input', (e) => {
    state.depthLimit = Number(e.target.value);
    el.depthVal.textContent = String(state.depthLimit);
    recomputeSearches({ autoPlay: false, keepStep: false });
  });

  el.loopguardCheckbox.addEventListener('change', (e) => {
    state.loopGuard = e.target.checked;
    state.loopGuardManual = true;
    recomputeSearches({ autoPlay: true });
  });

  // Race Arena bulk roster actions & leaderboard sort
  el.btnRaceAll.addEventListener('click', () => {
    setRaceLineup(ALL_ALGO_IDS, { presetIndex: 0, speedSlider: 68 });
  });
  el.btnRaceBF.addEventListener('click', () => {
    setRaceLineup(RACE_LINEUPS[1].algos, { presetIndex: 1, speedSlider: 52 });
  });
  el.btnRaceNeuro.addEventListener('click', () => {
    setRaceLineup(RACE_LINEUPS[2].algos, { presetIndex: 2, speedSlider: 48 });
  });
  el.btnRacePair.addEventListener('click', () => {
    setRaceLineup(state.raceLineup.slice(0, 2), { presetIndex: -1 });
  });

  document.querySelectorAll('#race-sort-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.raceSortBy = btn.dataset.sort;
      syncControlsUI();
      updateRaceArenaTelemetry();
    });
  });

  // Annealing Lab controls
  document.querySelectorAll('#anneal-dir-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annealDirection = btn.dataset.dir;
      state.activeAnnealPreset = -1;
      recomputeSearches({ autoPlay: true });
    });
  });

  document.querySelectorAll('#anneal-driver-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annealDriver = btn.dataset.driver;
      state.activeAnnealPreset = -1;
      recomputeSearches({ autoPlay: true });
    });
  });

  document.querySelectorAll('#anneal-basis-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annealBasis = btn.dataset.basis;
      state.activeAnnealPreset = -1;
      recomputeSearches({ autoPlay: true });
    });
  });

  document.querySelectorAll('#anneal-sched-group .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.annealSchedule = btn.dataset.sched;
      state.activeAnnealPreset = -1;
      recomputeSearches({ autoPlay: true });
    });
  });

  el.annealTimeSlider.addEventListener('input', (e) => {
    state.annealTimeBudget = Number(e.target.value);
    state.activeAnnealPreset = -1;
    el.annealTimeVal.textContent = String(state.annealTimeBudget);
    recomputeSearches({ autoPlay: true });
  });

  el.annealMemSlider.addEventListener('input', (e) => {
    state.annealMemoryBudget = Number(e.target.value);
    state.activeAnnealPreset = -1;
    el.annealMemVal.textContent = String(state.annealMemoryBudget);
    recomputeSearches({ autoPlay: true });
  });

  el.annealMinTempSlider.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    if (state.annealDirection === 'heat') {
      state.annealMaxTemp = val;
    } else {
      state.annealMinTemp = val;
    }
    state.activeAnnealPreset = -1;
    el.annealMinTempVal.textContent = val.toFixed(2);
    recomputeSearches({ autoPlay: true });
  });

  el.annealNoiseSlider.addEventListener('input', (e) => {
    state.annealNoise = Number(e.target.value);
    state.activeAnnealPreset = -1;
    el.annealNoiseVal.textContent = state.annealNoise.toFixed(1);
    recomputeSearches({ autoPlay: true });
  });

  el.btnRerollNoise.addEventListener('click', () => {
    state.annealNoiseSeed = (state.annealNoiseSeed * 1664525 + 1013904223) >>> 0;
    recomputeSearches({ autoPlay: true });
  });

  el.sweepChart.addEventListener('click', (e) => {
    if (!state.sweepHitPoints || state.sweepHitPoints.length === 0) return;
    const rect = el.sweepChart.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    let best = state.sweepHitPoints[0];
    let bestDist = Infinity;
    for (const pt of state.sweepHitPoints) {
      const d = Math.abs(pt.x - cx);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
    if (best) {
      if (state.annealDriver === 'memory') {
        state.annealMemoryBudget = best.budget;
      } else {
        state.annealTimeBudget = best.budget;
      }
      state.activeAnnealPreset = -1;
      recomputeSearches({ autoPlay: true });
    }
  });

  // Neuromodulator Lab sliders & clickable 2D Phase Map
  el.neuroDASlider.addEventListener('input', (e) => {
    state.neuroBaselineDA = Number(e.target.value);
    state.activeNeuroPreset = -1;
    el.neuroDAVal.textContent = state.neuroBaselineDA.toFixed(2);
    recomputeSearches({ autoPlay: true });
  });

  el.neuroSerSlider.addEventListener('input', (e) => {
    state.neuroBaseline5HT = Number(e.target.value);
    state.activeNeuroPreset = -1;
    el.neuroSerVal.textContent = state.neuroBaseline5HT.toFixed(2);
    recomputeSearches({ autoPlay: true });
  });

  el.neuroReactSlider.addEventListener('input', (e) => {
    state.neuroReactivity = Number(e.target.value);
    state.activeNeuroPreset = -1;
    el.neuroReactVal.textContent = state.neuroReactivity.toFixed(2);
    recomputeSearches({ autoPlay: true });
  });

  el.neuroEpiSlider.addEventListener('input', (e) => {
    state.neuroEpistemic = Number(e.target.value);
    state.activeNeuroPreset = -1;
    el.neuroEpiVal.textContent = state.neuroEpistemic.toFixed(2);
    recomputeSearches({ autoPlay: true });
  });

  el.neuroNoiseSlider.addEventListener('input', (e) => {
    state.neuroNoise = Number(e.target.value);
    state.activeNeuroPreset = -1;
    el.neuroNoiseVal.textContent = state.neuroNoise.toFixed(1);
    recomputeSearches({ autoPlay: true });
  });

  el.btnNeuroReroll.addEventListener('click', () => {
    state.neuroNoiseSeed = (state.neuroNoiseSeed * 1664525 + 1013904223) >>> 0;
    recomputeSearches({ autoPlay: true });
  });

  el.neuroPhaseChart.addEventListener('click', (e) => {
    if (!state.phaseHitRects || state.phaseHitRects.length === 0) return;
    const rect = el.neuroPhaseChart.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    for (const hit of state.phaseHitRects) {
      if (px >= hit.x && px <= hit.x + hit.w && py >= hit.y && py <= hit.y + hit.h) {
        state.neuroBaselineDA = hit.cell.baselineDA;
        state.neuroBaseline5HT = hit.cell.baseline5HT;
        state.activeNeuroPreset = -1;
        recomputeSearches({ autoPlay: true });
        break;
      }
    }
  });

  // Transport controls
  el.btnPlay.addEventListener('click', () => {
    if (state.currentStep >= state.maxSteps - 1) {
      state.playbackElapsedMs = 0;
      seekStep(0);
    }
    state.playing = !state.playing;
    updatePlayButton();
    updateTelemetry();
  });

  el.btnRestart.addEventListener('click', () => {
    state.playbackElapsedMs = 0;
    state.stepAccumulator = 0;
    seekStep(0);
    state.playing = true;
    updatePlayButton();
  });

  el.btnStepFwd.addEventListener('click', () => {
    state.playing = false;
    updatePlayButton();
    seekStep(state.currentStep + 1);
  });

  el.btnStepBack.addEventListener('click', () => {
    state.playing = false;
    updatePlayButton();
    seekStep(state.currentStep - 1);
  });

  el.btnSkipEnd.addEventListener('click', () => {
    state.playing = false;
    updatePlayButton();
    seekStep(state.maxSteps - 1);
  });

  el.timelineSlider.addEventListener('input', (e) => {
    state.playing = false;
    updatePlayButton();
    seekStep(Number(e.target.value));
  });

  el.speedSlider.addEventListener('input', (e) => {
    state.speedSlider = Number(e.target.value);
    el.speedLabel.textContent = `${stepsPerSecond()}/s`;
  });

  // Terrain brush buttons
  document.querySelectorAll('.brush-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.brush = btn.dataset.brush;
      document.querySelectorAll('.brush-btn').forEach((b) => {
        b.classList.toggle('is-active', b === btn);
      });
    });
  });

  bindPrimaryCanvasEvents();

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      el.btnPlay.click();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      el.btnStepFwd.click();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      el.btnStepBack.click();
    } else if (e.key === 'r' || e.key === 'R') {
      el.btnRestart.click();
    } else if (e.key === 'f' || e.key === 'F') {
      el.toggleFog.click();
    }
  });

  // Responsive canvas resize
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      rendererA.resize();
      if (state.mode === 'race') {
        rendererA.ensureTerrainBuilt();
        for (const slot of state.raceSlots) {
          slot.renderer.resize();
        }
      }
      updateTelemetry();
      if (state.mode === 'anneal') updateAnnealAnalytics();
      if (state.mode === 'neuro') updateNeuroAnalytics();
    }, 80);
  });
}

// Main 60fps animation loop
let lastFrameTime = performance.now();

function tick(now) {
  const rawDt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (state.playing && state.maxSteps > 1) {
    state.playbackElapsedMs += rawDt * 1000;
    state.stepAccumulator += rawDt * stepsPerSecond();
    const advance = Math.floor(state.stepAccumulator);
    if (advance > 0) {
      state.stepAccumulator -= advance;
      const next = Math.min(state.maxSteps - 1, state.currentStep + advance);
      seekStep(next);
      if (next >= state.maxSteps - 1) {
        state.playing = false;
        updatePlayButton();
        updateTelemetry();
      }
    } else if (state.mode !== 'race') {
      el.playbackTimer.textContent = formatTimer(state.playbackElapsedMs);
    }
  }

  if (state.mode === 'race') {
    for (let i = 0; i < state.raceSlots.length; i++) {
      const slot = state.raceSlots[i];
      if (!slot.replayer) continue;
      slot.renderer.render({
        replayer: slot.replayer,
        result: slot.result,
        fogOfWar: state.fogOfWar,
        showGrid: state.showGrid,
        showGoalPin: state.showGoalPin,
        heatmap: state.heatmap,
        usesHeuristic: slot.algo.usesHeuristic,
        hoveredIdx: slot.hoveredIdx,
        dt: rawDt,
      });
    }
  } else {
    const algoA = getAlgorithm(
      state.mode === 'neuro'
        ? 'neuromod'
        : state.mode === 'anneal'
          ? (state.annealDirection === 'heat' ? 'annealed-heat' : 'annealed')
          : state.algoA,
    );
    rendererA.render({
      replayer: state.replayerA,
      result: state.resultA,
      fogOfWar: state.fogOfWar,
      showGrid: state.showGrid,
      showGoalPin: state.showGoalPin,
      heatmap: state.heatmap,
      usesHeuristic: algoA.usesHeuristic,
      hoveredIdx: state.hoveredIdxA,
      dt: rawDt,
    });
  }

  requestAnimationFrame(tick);
}

// Bootstrap
populateControls();
bindEvents();
loadTerrain('mountain-pass', { autoRun: true });
requestAnimationFrame(tick);
