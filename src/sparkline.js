import { thermalRGB } from './renderer.js';

/**
 * Live Memory Meter sparkline renderer.
 * Plots active RAM footprint across search steps, highlights IDS/IDA* memory
 * resets, overlays Temperature T(step) when annealed, and tracks playhead.
 */
export function renderMemorySparkline(
  canvas,
  history,
  currentStep,
  maxScaleOverride = null,
  { ramBudgetLine = null } = {},
) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 240;
  const cssH = canvas.clientHeight || 56;

  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  // Subtle horizontal guide lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i <= 2; i++) {
    const y = Math.round((cssH / 3) * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cssW, y);
    ctx.stroke();
  }

  if (!history || history.length === 0) {
    ctx.restore();
    return;
  }

  const n = history.length;
  let peak = 1;
  for (let i = 0; i < n; i++) {
    if (history[i].current > peak) peak = history[i].current;
  }
  const yMax = Math.max(peak, maxScaleOverride || 1, ramBudgetLine || 0, 10);

  const padTop = 6;
  const padBottom = 4;
  const plotH = cssH - padTop - padBottom;
  const toX = (i) => (n === 1 ? cssW : (i / (n - 1)) * cssW);
  const toY = (v) => padTop + plotH - (v / yMax) * plotH;

  // Optional dashed RAM Budget threshold line (Memory-driven Annealing)
  if (ramBudgetLine && ramBudgetLine > 0) {
    const by = Math.round(toY(ramBudgetLine)) + 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 128, 72, 0.55)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, by);
    ctx.lineTo(cssW, by);
    ctx.stroke();
    ctx.restore();
  }

  // Vertical reset ticks (IDS / IDA* memory wipes)
  ctx.strokeStyle = 'rgba(248, 210, 107, 0.24)';
  ctx.lineWidth = 1;
  for (let i = 0; i < n; i++) {
    if (history[i].isReset) {
      const x = toX(i);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, cssH - padBottom);
      ctx.stroke();
    }
  }

  // Full trace ghost preview line (muted)
  ctx.strokeStyle = 'rgba(94, 198, 184, 0.24)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const x = toX(i);
    const y = toY(history[i].current);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Active filled RAM curve up to currentStep
  const endIdx = Math.max(0, Math.min(n - 1, currentStep));
  const grad = ctx.createLinearGradient(0, padTop, 0, cssH);
  grad.addColorStop(0, 'rgba(64, 224, 200, 0.36)');
  grad.addColorStop(1, 'rgba(64, 224, 200, 0.03)');

  ctx.beginPath();
  ctx.moveTo(toX(0), cssH - padBottom);
  for (let i = 0; i <= endIdx; i++) {
    ctx.lineTo(toX(i), toY(history[i].current));
  }
  ctx.lineTo(toX(endIdx), cssH - padBottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#40e0c8';
  ctx.lineWidth = 1.7;
  ctx.beginPath();
  for (let i = 0; i <= endIdx; i++) {
    const x = toX(i);
    const y = toY(history[i].current);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Optional Temperature T(step) curve overlay (scaled 0..1 across plot height)
  const hasTemp = typeof history[0].temperature === 'number';
  if (hasTemp) {
    const toTempY = (T) => padTop + plotH - Math.max(0, Math.min(1, T)) * plotH;

    // Ghost full cooling schedule
    ctx.strokeStyle = 'rgba(255, 130, 74, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = toX(i);
      const y = toTempY(history[i].temperature);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Active thermal-colored cooling stroke
    ctx.lineWidth = 2;
    for (let i = 1; i <= endIdx; i++) {
      const [r, g, b] = thermalRGB(history[i].temperature);
      ctx.strokeStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.beginPath();
      ctx.moveTo(toX(i - 1), toTempY(history[i - 1].temperature));
      ctx.lineTo(toX(i), toTempY(history[i].temperature));
      ctx.stroke();
    }

    // Temperature cursor pip
    const tVal = history[endIdx].temperature;
    const [tr, tg, tb] = thermalRGB(tVal);
    ctx.fillStyle = `rgb(${tr}, ${tg}, ${tb})`;
    ctx.beginPath();
    ctx.arc(toX(endIdx), toTempY(tVal), 3.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Optional Opponent Fiber-Photometry DA (emerald) & 5-HT (violet) curves
  const hasNeuro = typeof history[0].da === 'number' && typeof history[0].ser === 'number';
  if (hasNeuro) {
    const toModY = (v) => padTop + plotH - Math.max(0, Math.min(1, v)) * plotH;

    // Ghost full traces
    const drawGhost = (key, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = toX(i);
        const y = toModY(history[i][key]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    drawGhost('da', 'rgba(88, 227, 161, 0.24)');
    drawGhost('ser', 'rgba(167, 139, 250, 0.24)');

    // Active traces up to endIdx
    const drawActive = (key, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      for (let i = 0; i <= endIdx; i++) {
        const x = toX(i);
        const y = toModY(history[i][key]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(toX(endIdx), toModY(history[endIdx][key]), 3.0, 0, Math.PI * 2);
      ctx.fill();
    };

    drawActive('ser', '#a78bfa');
    drawActive('da', '#58e3a1');
  }

  // Playhead cursor dot on Memory curve
  const cx = toX(endIdx);
  const cy = toY(history[endIdx].current);
  ctx.fillStyle = '#f8d26b';
  ctx.beginPath();
  ctx.arc(cx, cy, 3.0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Renders an interactive Budget Sweep Pareto chart (Path Cost vs. Resource Spent)
 * and returns clickable hit points [{ x, y, budget, row }] in CSS pixels.
 */
export function renderSweepChart(
  canvas,
  rows,
  { optimalCost, selectedBudget, driver = 'time', compareRows = null } = {},
) {
  if (!canvas || !rows || rows.length === 0) return [];
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 300;
  const cssH = canvas.clientHeight || 116;

  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const padL = 32;
  const padR = 32;
  const padT = 12;
  const padB = 20;
  const w = Math.max(40, cssW - padL - padR);
  const h = Math.max(30, cssH - padT - padB);

  const valid = rows.filter((r) => r.found && Number.isFinite(r.pathCost));
  const validComp = compareRows ? compareRows.filter((r) => r.found && Number.isFinite(r.pathCost)) : [];
  const allCostPoints = valid.concat(validComp);

  if (valid.length === 0) {
    ctx.fillStyle = '#98a2b3';
    ctx.font = '11px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('No solvable sweep points on current terrain.', padL, padT + h / 2);
    ctx.restore();
    return [];
  }

  const minCost = Math.min(optimalCost || Infinity, ...allCostPoints.map((r) => r.pathCost)) * 0.94;
  const maxCost = Math.max(...allCostPoints.map((r) => r.pathCost)) * 1.04;
  const costSpan = Math.max(1, maxCost - minCost);

  const resourceVal = (r) => (driver === 'memory' ? r.peakMemory : r.nodesExpanded);
  const maxRes = Math.max(10, ...valid.map(resourceVal)) * 1.08;

  const toX = (i) => padL + (rows.length === 1 ? w / 2 : (i / (rows.length - 1)) * w);
  const toCostY = (c) => padT + h - ((c - minCost) / costSpan) * h;
  const toResY = (v) => padT + h - (v / maxRes) * h;

  // Grid guides
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i++) {
    const y = Math.round(padT + (h / 2) * i) + 0.5;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + w, y);
    ctx.stroke();
  }

  // Optimal reference dashed line
  if (Number.isFinite(optimalCost)) {
    const oy = Math.round(toCostY(optimalCost)) + 0.5;
    ctx.save();
    ctx.strokeStyle = 'rgba(93, 211, 158, 0.5)';
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, oy);
    ctx.lineTo(padL + w, oy);
    ctx.stroke();
    ctx.restore();
  }

  // Secondary metric shaded area (Peak RAM or Expansions for active direction)
  const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + h);
  areaGrad.addColorStop(0, 'rgba(64, 224, 200, 0.22)');
  areaGrad.addColorStop(1, 'rgba(64, 224, 200, 0.02)');

  ctx.beginPath();
  ctx.moveTo(toX(0), padT + h);
  rows.forEach((r, i) => {
    ctx.lineTo(toX(i), toResY(resourceVal(r)));
  });
  ctx.lineTo(toX(rows.length - 1), padT + h);
  ctx.closePath();
  ctx.fillStyle = areaGrad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(64, 224, 200, 0.68)';
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  rows.forEach((r, i) => {
    const x = toX(i);
    const y = toResY(resourceVal(r));
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  // Opposite-direction comparison Cost curve (dashed violet-rose)
  if (compareRows && compareRows.length === rows.length) {
    ctx.save();
    ctx.strokeStyle = 'rgba(186, 148, 255, 0.85)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    let started = false;
    compareRows.forEach((r, i) => {
      if (!r.found) return;
      const x = toX(i);
      const y = toCostY(r.pathCost);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
    ctx.restore();
  }

  // Primary metric line: Active Direction Path Cost (Gold)
  ctx.strokeStyle = '#f8d26b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  let startedMain = false;
  rows.forEach((r, i) => {
    if (!r.found) return;
    const x = toX(i);
    const y = toCostY(r.pathCost);
    if (!startedMain) {
      ctx.moveTo(x, y);
      startedMain = true;
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.stroke();

  // Interactive clickable points + nearest highlight to selectedBudget
  let nearestIdx = 0;
  let nearestDist = Infinity;
  rows.forEach((r, i) => {
    const d = Math.abs(r.budget - selectedBudget);
    if (d < nearestDist) {
      nearestDist = d;
      nearestIdx = i;
    }
  });

  const hitPoints = [];
  rows.forEach((r, i) => {
    if (!r.found) return;
    const x = toX(i);
    const y = toCostY(r.pathCost);
    const isSel = i === nearestIdx;

    if (isSel) {
      ctx.fillStyle = 'rgba(248, 210, 107, 0.28)';
      ctx.beginPath();
      ctx.arc(x, y, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = isSel ? '#fff0b3' : '#f8d26b';
    ctx.strokeStyle = '#121720';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, isSel ? 4.2 : 3.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    hitPoints.push({ x, y, budget: r.budget, row: r });
  });

  // Compact axis labels
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#f8d26b';
  ctx.textAlign = 'right';
  ctx.fillText(maxCost.toFixed(0), padL - 4, padT + 7);
  ctx.fillText(minCost.toFixed(0), padL - 4, padT + h);

  ctx.fillStyle = '#40e0c8';
  ctx.textAlign = 'left';
  ctx.fillText(String(Math.round(maxRes)), padL + w + 4, padT + 7);
  ctx.fillText('0', padL + w + 4, padT + h);

  ctx.fillStyle = '#8b95a6';
  ctx.textAlign = 'left';
  ctx.fillText(`B=${rows[0].budget}`, padL, cssH - 4);
  ctx.textAlign = 'center';
  ctx.fillText(driver === 'memory' ? 'RAM Budget (click point)' : 'Time Budget (click point)', padL + w / 2, cssH - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`B=${rows[rows.length - 1].budget}`, padL + w, cssH - 4);

  ctx.restore();
  return hitPoints;
}

/**
 * Interactive 6x6 2D Perturbation Phase Map across Baseline DA (X) x Baseline 5-HT (Y).
 * Cell fill = Cost overhead vs optimal (emerald = optimal, gold = near, crimson = impulsive trap).
 * Inner white/teal circle radius = Peak RAM footprint.
 * Returns clickable hit rects [{ x, y, w, h, cell }].
 */
export function renderNeuromodPhaseMap(canvas, phaseData, { optimalCost, baselineDA, baseline5HT }) {
  if (!canvas || !phaseData || !phaseData.cells.length) return [];
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cssW = canvas.clientWidth || 300;
  const cssH = canvas.clientHeight || 132;

  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const padL = 42;
  const padR = 10;
  const padT = 8;
  const padB = 22;
  const plotW = Math.max(60, cssW - padL - padR);
  const plotH = Math.max(60, cssH - padT - padB);

  const n = phaseData.levels.length;
  const cellW = plotW / n;
  const cellH = plotH / n;

  let maxRam = 10;
  for (const c of phaseData.cells) {
    if (c.peakMemory > maxRam) maxRam = c.peakMemory;
  }

  let bestCell = null;
  let bestDist = Infinity;
  for (const c of phaseData.cells) {
    const d = Math.hypot(c.baselineDA - baselineDA, c.baseline5HT - baseline5HT);
    if (d < bestDist) {
      bestDist = d;
      bestCell = c;
    }
  }

  const costToFill = (cost, found) => {
    if (!found || !Number.isFinite(optimalCost) || optimalCost <= 0) return 'rgba(40, 44, 54, 0.9)';
    const overhead = Math.max(0, (cost - optimalCost) / optimalCost);
    if (overhead < 0.005) return 'rgba(46, 158, 114, 0.78)';     // Exact optimal
    if (overhead < 0.08) return 'rgba(84, 178, 118, 0.68)';      // Near-optimal (<8%)
    if (overhead < 0.20) return 'rgba(218, 176, 72, 0.72)';      // Moderate (+8-20%)
    if (overhead < 0.45) return 'rgba(226, 122, 62, 0.76)';      // High (+20-45%)
    return 'rgba(216, 74, 88, 0.82)';                             // Impulsive trap (>45%)
  };

  const hitRects = [];
  for (const c of phaseData.cells) {
    // Low 5-HT at bottom, High 5-HT at top (standard Cartesian Y)
    const x = padL + c.xi * cellW;
    const y = padT + (n - 1 - c.yi) * cellH;
    const gap = 1.5;

    ctx.fillStyle = costToFill(c.pathCost, c.found);
    ctx.fillRect(x + gap, y + gap, cellW - gap * 2, cellH - gap * 2);

    // RAM bubble radius scaled cleanly inside cell
    const ramFrac = Math.sqrt(Math.max(0.05, c.peakMemory / maxRam));
    const maxR = Math.min(cellW, cellH) * 0.36;
    const r = Math.max(2, ramFrac * maxR);

    ctx.fillStyle = 'rgba(11, 16, 24, 0.58)';
    ctx.strokeStyle = 'rgba(230, 244, 248, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x + cellW / 2, y + cellH / 2, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (c === bestCell) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);
    }

    hitRects.push({ x, y, w: cellW, h: cellH, cell: c });
  }

  // Axis captions
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#a78bfa';
  ctx.textAlign = 'right';
  ctx.fillText('Hi 5HT', padL - 4, padT + 9);
  ctx.fillText('Lo 5HT', padL - 4, padT + plotH - 2);

  ctx.fillStyle = '#58e3a1';
  ctx.textAlign = 'left';
  ctx.fillText('Lo DA', padL, cssH - 6);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#98a2b3';
  ctx.fillText('Baseline DA (click cell)', padL + plotW / 2, cssH - 6);
  ctx.fillStyle = '#58e3a1';
  ctx.textAlign = 'right';
  ctx.fillText('Hi DA', padL + plotW, cssH - 6);

  ctx.restore();
  return hitRects;
}
