import test from "node:test";
import assert from "node:assert/strict";
import { wrapBoardDocument } from "./board-document.js";

test("a fragment is wrapped in a sandboxed document", () => {
  const html = wrapBoardDocument("<svg id='fork'></svg>");
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /<svg id='fork'><\/svg>/);
  assert.match(html, /whichway-board-height/);
});

test("a full document keeps its markup and gains a height reporter", () => {
  const html = wrapBoardDocument(
    "<!doctype html><html><head><title>画板</title></head><body><canvas id='c'></canvas></body></html>",
  );
  assert.match(html, /<canvas id='c'>/);
  assert.match(html, /Content-Security-Policy/);
  assert.equal((html.match(/whichway-board-height/g) || []).length, 1);
});
