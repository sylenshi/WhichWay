import test from "node:test";
import assert from "node:assert/strict";
import { cellPreviewPosition } from "./cell-overlay-position.js";

test("preview opens near the pointer when there is room", () => {
  assert.deepEqual(cellPreviewPosition({ x: 100, y: 100 }, { width: 420, height: 500 }, { width: 1440, height: 900 }), {
    left: 112,
    top: 112,
  });
});

test("preview flips at the right and bottom edges without leaving the viewport", () => {
  const viewport = { width: 1440, height: 900 };
  const size = { width: 420, height: 500 };
  const position = cellPreviewPosition({ x: 1420, y: 880 }, size, viewport);
  assert.ok(position.left + size.width <= viewport.width - 12);
  assert.ok(position.top + size.height <= viewport.height - 12);
  assert.ok(position.left < 1420 && position.top < 880);
});

test("preview remains readable on a small viewport with a tall content panel", () => {
  const viewport = { width: 360, height: 480 };
  const size = { width: 336, height: 456 };
  for (const point of [
    { x: 0, y: 0 },
    { x: 180, y: 240 },
    { x: 359, y: 479 },
  ]) {
    const position = cellPreviewPosition(point, size, viewport);
    assert.ok(position.left >= 12 && position.top >= 12);
    assert.ok(position.left + size.width <= viewport.width - 12);
    assert.ok(position.top + size.height <= viewport.height - 12);
  }
});
