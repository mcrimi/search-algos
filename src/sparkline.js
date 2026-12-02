/**
 * Live Memory Meter sparkline renderer.
 * Plots active RAM footprint across search steps, highlights IDS/IDA* memory
 * resets, and tracks the live playback cursor.
 */
export function renderMemorySparkline(canvas, history, currentStep, maxScaleOverride = null) {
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
  const yMax = Math.max(peak, maxScaleOverride || 1, 10);

  const padTop = 6;
  const padBottom = 4;
  const plotH = cssH - padTop - padBottom;
  const toX = (i) => (n === 1 ? cssW : (i / (n - 1)) * cssW);
  const toY = (v) => padTop + plotH - (v / yMax) * plotH;

  // Draw vertical reset ticks (IDS / IDA* memory wipes)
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

  // Active filled curve up to currentStep
  const endIdx = Math.max(0, Math.min(n - 1, currentStep));
  const grad = ctx.createLinearGradient(0, padTop, 0, cssH);
  grad.addColorStop(0, 'rgba(64, 224, 200, 0.42)');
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

  // Active foreground stroke
  ctx.strokeStyle = '#40e0c8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= endIdx; i++) {
    const x = toX(i);
    const y = toY(history[i].current);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Playhead cursor dot
  const cx = toX(endIdx);
  const cy = toY(history[endIdx].current);
  ctx.fillStyle = '#f8d26b';
  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
