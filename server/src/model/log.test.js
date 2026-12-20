import test from "node:test";
import assert from "node:assert/strict";
import { countLogEntries, trimLogLines } from "./log.js";

const lines = (count) => Array.from({ length: count }, (_, index) => `{"n":${index}}`).join("\n") + "\n";

test("log entries are counted per line and an empty file has none", () => {
  assert.equal(countLogEntries(""), 0);
  assert.equal(countLogEntries(lines(3)), 3);
});

test("trimming keeps the newest lines and leaves a short log untouched", () => {
  assert.equal(trimLogLines(lines(1500), 1000), lines(1500).split("\n").slice(-1001).join("\n"));
  assert.equal(trimLogLines(lines(10), 1000), lines(10));
  assert.equal(trimLogLines("", 1000), "");
});
