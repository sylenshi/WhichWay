import assert from "node:assert/strict";
import test from "node:test";
import { buildDailySeries, donutSegments, localDayLabel, niceMax, tokenChart } from "./charts.js";

const row = (day_index, input, cached, output, calls = 1, cost = input + output) => ({
  day_index,
  input,
  cached,
  output,
  calls,
  cost,
});

test("daily series fills missing days and combines tiers", () => {
  const series = buildDailySeries(
    [row(100, 10, 2, 3), row(100, 5, 1, 2, 2, 20), row(102, 7, 0, 1)],
    100,
    3,
  );
  assert.deepEqual(series, [
    { dayIndex: 100, input: 15, cached: 3, output: 5, calls: 3, cost: 33 },
    { dayIndex: 101, input: 0, cached: 0, output: 0, calls: 0, cost: 0 },
    { dayIndex: 102, input: 7, cached: 0, output: 1, calls: 1, cost: 8 },
  ]);
});

test("nice axis maxima stay on readable 1/2/5 steps", () => {
  assert.equal(niceMax(0), 1);
  assert.equal(niceMax(7), 10);
  assert.equal(niceMax(13), 20);
  assert.equal(niceMax(51), 100);
  assert.equal(niceMax(820), 1000);
});

test("stacked bars put input at the bottom and keep every segment inside the plot", () => {
  const chart = tokenChart([{ dayIndex: 1, input: 10, cached: 5, output: 5, calls: 1, cost: 20 }]);
  assert.equal(chart.max, 20);
  const [bar] = chart.bars;
  const [input, cached, output] = bar.segments;
  assert.equal(input.y + input.height, chart.margin.top + chart.plotHeight);
  assert.equal(input.y, cached.y + cached.height);
  assert.equal(cached.y, output.y + output.height);
  assert.equal(output.y, chart.margin.top);
  assert.equal(bar.width, chart.plotWidth * 0.56);
  assert.deepEqual(chart.ticks.map(({ value }) => value), [0, 5, 10, 15, 20]);
});

test("donut segments cover the full circle in order", () => {
  const { total, circumference, segments } = donutSegments([
    { name: "accounts", bytes: 30 },
    { name: "credit_events", bytes: 70 },
    { name: "empty", bytes: 0 },
  ]);
  assert.equal(total, 100);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].fraction, 0.3);
  assert.equal(segments[0].dashoffset, 0);
  assert.equal(segments[1].dashoffset, -circumference * 0.3);
  assert.equal(segments.reduce((sum, item) => sum + item.fraction, 0), 1);
  assert.ok(segments.every((item) => item.dasharray.split(" ").every((part) => Number(part) >= 0)));
  assert.deepEqual(donutSegments([]).segments, []);
});

test("day labels reconstruct the browser local date from the server day index", () => {
  const tz = -new Date().getTimezoneOffset() * 60_000;
  const dayIndex = Math.floor((Date.parse("2026-12-13T12:00:00Z") + tz) / 86_400_000);
  assert.equal(localDayLabel(dayIndex, tz), "12/13");
});
