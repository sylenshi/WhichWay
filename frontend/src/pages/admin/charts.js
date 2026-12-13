export const DAY_MS = 86_400_000;

// 坐标轴上界取 1/2/5 × 10^n，避免刻度出现 137 这类难读的数值。
export function niceMax(value) {
  const target = Math.max(0, Number(value) || 0);
  if (!target) return 1;
  const power = 10 ** Math.floor(Math.log10(target));
  const fraction = target / power;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return step * power;
}

// 服务端按天 + 档位返回；前端补齐没有调用的日期，并把同一天的多档相加。
export function buildDailySeries(rows, firstIndex, count) {
  const start = Number.isFinite(Number(firstIndex)) ? Math.trunc(Number(firstIndex)) : 0;
  const length = Math.max(1, Math.min(366, Math.trunc(Number(count)) || 7));
  const byDay = new Map();
  for (const row of rows || []) {
    const dayIndex = Number(row.day_index);
    if (!Number.isFinite(dayIndex)) continue;
    const current = byDay.get(dayIndex) || { dayIndex, input: 0, cached: 0, output: 0, calls: 0, cost: 0 };
    for (const key of ["input", "cached", "output", "calls", "cost"]) current[key] += Number(row[key]) || 0;
    byDay.set(dayIndex, current);
  }
  return Array.from({ length }, (_, index) => {
    const dayIndex = start + index;
    return byDay.get(dayIndex) || { dayIndex, input: 0, cached: 0, output: 0, calls: 0, cost: 0 };
  });
}

// 堆叠柱状图布局：输入在底部，其上是缓存和输出；每段都保留数值供 title 提示。
export function tokenChart(series, { width = 760, height = 240 } = {}) {
  const margin = { top: 18, right: 16, bottom: 34, left: 54 };
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const max = niceMax(Math.max(0, ...series.map((day) => day.input + day.cached + day.output)));
  const slot = plotWidth / Math.max(1, series.length);
  const bars = series.map((day, index) => {
    let accumulated = 0;
    const segments = ["input", "cached", "output"].map((key) => {
      const segmentHeight = ((day[key] || 0) / max) * plotHeight;
      const segment = {
        key,
        value: day[key] || 0,
        height: segmentHeight,
        y: margin.top + plotHeight - accumulated - segmentHeight,
      };
      accumulated += segmentHeight;
      return segment;
    });
    return {
      ...day,
      x: margin.left + slot * index + (slot - slot * 0.56) / 2,
      width: slot * 0.56,
      segments,
    };
  });
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({ value: max * ratio, y: margin.top + plotHeight * (1 - ratio) }));
  return { width, height, margin, plotWidth, plotHeight, max, bars, ticks };
}

// SVG 圆环用 stroke-dasharray 绘制；dashoffset 为负值表示沿圆周依次排布。
export function donutSegments(items) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const cleaned = (items || [])
    .map((item) => ({ ...item, value: Math.max(0, Number(item.bytes) || 0) }))
    .filter((item) => item.value > 0);
  const total = cleaned.reduce((sum, item) => sum + item.value, 0);
  let offset = 0;
  const segments = cleaned.map((item, index) => {
    const fraction = total ? item.value / total : 0;
    const length = fraction * circumference;
    const visible = Math.max(0, length - Math.min(2, length * 0.15));
    const segment = {
      ...item,
      index,
      fraction,
      percent: fraction * 100,
      dasharray: `${visible} ${circumference - visible}`,
      dashoffset: offset === 0 ? 0 : -offset,
    };
    offset += length;
    return segment;
  });
  return { total, circumference, segments };
}

export function localDayLabel(dayIndex, tzOffsetMs) {
  const date = new Date(dayIndex * DAY_MS - tzOffsetMs);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
