import { CELL_STATE } from '../grid.js';

const KEYFRAME_INTERVAL = 48;

export class SearchTraceRecorder {
  constructor(grid) {
    this.size = grid.size;
    this.cellState = new Uint8Array(this.size);
    this.cellG = new Float32Array(this.size).fill(NaN);
    this.cellH = new Float32Array(this.size).fill(NaN);
    this.cellF = new Float32Array(this.size).fill(NaN);
    this.cellDepth = new Int16Array(this.size).fill(-1);
    this.cellParent = new Int32Array(this.size).fill(-1);

    this.events = [];
    this.keyframes = new Map();
    this.memoryHistory = [];
    this.peakMemory = 0;

    this._pendingChanges = new Map();
  }

  /**
   * Queue a tile update to be flushed on the next recordStep().
   */
  setTile(idx, state, { g, h, f, depth, parent } = {}) {
    const prev = this._pendingChanges.get(idx);
    const nextG = g !== undefined ? g : (prev ? prev.g : this.cellG[idx]);
    const nextH = h !== undefined ? h : (prev ? prev.h : this.cellH[idx]);
    const nextF = f !== undefined ? f : (prev ? prev.f : this.cellF[idx]);
    const nextDepth = depth !== undefined ? depth : (prev ? prev.depth : this.cellDepth[idx]);
    const nextParent = parent !== undefined ? parent : (prev ? prev.parent : this.cellParent[idx]);

    this._pendingChanges.set(idx, {
      idx,
      state,
      g: nextG,
      h: nextH,
      f: nextF,
      depth: nextDepth,
      parent: nextParent,
    });
  }

  /**
   * Mark all currently FRONTIER or EXPLORED tiles as FORGOTTEN (used on IDS / IDA* iteration resets).
   */
  forgetAllActive() {
    for (let i = 0; i < this.size; i++) {
      const pending = this._pendingChanges.get(i);
      const st = pending ? pending.state : this.cellState[i];
      if (st === CELL_STATE.FRONTIER || st === CELL_STATE.EXPLORED) {
        this.setTile(i, CELL_STATE.FORGOTTEN);
      }
    }
  }

  /**
   * Commit all pending tile mutations as one atomic visualization step.
   */
  recordStep({
    activeCell = -1,
    activeCellB = -1,
    activeSide = 0,
    activePath = null,
    expanded = 0,
    generated = 0,
    frontierSize = 0,
    reachedSize = 0,
    currentMemory = 0,
    currentCost = 0,
    iteration = null,
    bound = null,
    altBound = null,
    temperature = null,
    effectiveWeight = null,
    regimeLabel = null,
    resourceProgress = null,
    da = null,
    ser = null,
    delta = null,
    epistemicGain = null,
    statusText = '',
    isReset = false,
  }) {
    const changes = [];
    for (const ch of this._pendingChanges.values()) {
      this.cellState[ch.idx] = ch.state;
      this.cellG[ch.idx] = ch.g;
      this.cellH[ch.idx] = ch.h;
      this.cellF[ch.idx] = ch.f;
      this.cellDepth[ch.idx] = ch.depth;
      this.cellParent[ch.idx] = ch.parent;
      changes.push(ch);
    }
    this._pendingChanges.clear();

    if (currentMemory > this.peakMemory) {
      this.peakMemory = currentMemory;
    }

    const stepIndex = this.events.length;
    const metrics = {
      step: stepIndex,
      expanded,
      generated,
      frontierSize,
      reachedSize,
      currentMemory,
      peakMemory: this.peakMemory,
      currentCost,
      iteration,
      bound,
      altBound,
      temperature,
      effectiveWeight,
      regimeLabel,
      resourceProgress,
      da,
      ser,
      delta,
      epistemicGain,
      statusText,
      isReset,
    };

    const pathCopy = activePath ? activePath.slice() : null;

    this.events.push({
      changes,
      activeCell,
      activeCellB,
      activeSide,
      activePath: pathCopy,
      metrics,
    });

    this.memoryHistory.push({
      current: currentMemory,
      frontier: frontierSize,
      reached: reachedSize,
      temperature,
      da,
      ser,
      isReset,
    });

    if (stepIndex % KEYFRAME_INTERVAL === 0) {
      this.keyframes.set(stepIndex, {
        cellState: new Uint8Array(this.cellState),
        cellG: new Float32Array(this.cellG),
        cellH: new Float32Array(this.cellH),
        cellF: new Float32Array(this.cellF),
        cellDepth: new Int16Array(this.cellDepth),
        cellParent: new Int32Array(this.cellParent),
        activeCell,
        activeCellB,
        activeSide,
        activePath: pathCopy,
        metrics,
      });
    }
  }

  buildTrace() {
    return {
      size: this.size,
      events: this.events,
      keyframes: this.keyframes,
      keyframeInterval: KEYFRAME_INTERVAL,
      memoryHistory: this.memoryHistory,
      peakMemory: this.peakMemory,
    };
  }
}

/**
 * Stateful cursor over a recorded SearchTrace supporting fast incremental stepping
 * and instant arbitrary timeline scrubbing (forward or backward).
 */
export class TraceReplayer {
  constructor(trace) {
    this.trace = trace;
    this.size = trace.size;
    this.totalSteps = trace.events.length;
    this.currentStep = -1;

    this.cellState = new Uint8Array(this.size);
    this.cellG = new Float32Array(this.size).fill(NaN);
    this.cellH = new Float32Array(this.size).fill(NaN);
    this.cellF = new Float32Array(this.size).fill(NaN);
    this.cellDepth = new Int16Array(this.size).fill(-1);
    this.cellParent = new Int32Array(this.size).fill(-1);
    this.activeCell = -1;
    this.activeCellB = -1;
    this.activeSide = 0;
    this.activePath = null;
    this.metrics = null;

    if (this.totalSteps > 0) {
      this.seek(0);
    }
  }

  _applyEvent(ev) {
    const changes = ev.changes;
    for (let i = 0; i < changes.length; i++) {
      const ch = changes[i];
      this.cellState[ch.idx] = ch.state;
      this.cellG[ch.idx] = ch.g;
      this.cellH[ch.idx] = ch.h;
      this.cellF[ch.idx] = ch.f;
      this.cellDepth[ch.idx] = ch.depth;
      this.cellParent[ch.idx] = ch.parent;
    }
    this.activeCell = ev.activeCell;
    this.activeCellB = ev.activeCellB;
    this.activeSide = ev.activeSide;
    this.activePath = ev.activePath;
    this.metrics = ev.metrics;
  }

  seek(targetStep) {
    if (this.totalSteps === 0) return;
    const clamped = Math.max(0, Math.min(this.totalSteps - 1, targetStep));
    if (clamped === this.currentStep) return;

    // Fast path: advance incrementally from currentStep
    if (clamped > this.currentStep && clamped - this.currentStep <= this.trace.keyframeInterval) {
      for (let s = this.currentStep + 1; s <= clamped; s++) {
        this._applyEvent(this.trace.events[s]);
      }
      this.currentStep = clamped;
      return;
    }

    // Jump to nearest keyframe <= clamped
    const kfStep = Math.floor(clamped / this.trace.keyframeInterval) * this.trace.keyframeInterval;
    const kf = this.trace.keyframes.get(kfStep);
    if (kf) {
      this.cellState.set(kf.cellState);
      this.cellG.set(kf.cellG);
      this.cellH.set(kf.cellH);
      this.cellF.set(kf.cellF);
      this.cellDepth.set(kf.cellDepth);
      this.cellParent.set(kf.cellParent);
      this.activeCell = kf.activeCell;
      this.activeCellB = kf.activeCellB;
      this.activeSide = kf.activeSide;
      this.activePath = kf.activePath;
      this.metrics = kf.metrics;

      for (let s = kfStep + 1; s <= clamped; s++) {
        this._applyEvent(this.trace.events[s]);
      }
    } else {
      this.cellState.fill(0);
      this.cellG.fill(NaN);
      this.cellH.fill(NaN);
      this.cellF.fill(NaN);
      this.cellDepth.fill(-1);
      this.cellParent.fill(-1);
      for (let s = 0; s <= clamped; s++) {
        this._applyEvent(this.trace.events[s]);
      }
    }
    this.currentStep = clamped;
  }
}
