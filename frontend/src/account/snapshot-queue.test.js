import assert from "node:assert/strict";
import { test } from "node:test";
import { createSaveQueue, enqueueSnapshot, requeueFailedSnapshot } from "./snapshot-queue.js";

const snapshot = (...workspaces) => ({ workspace: { workspaces } });

test("pending saves keep the last version before each deletion, merging ordinary edits", () => {
  const { pending } = createSaveQueue();
  const a = { id: "a", title: "初稿" };
  const b = { id: "b", archived: true };
  const archived = snapshot({ ...a, title: "最终标题", archived: true }, b);
  enqueueSnapshot(pending, snapshot(a, b));
  enqueueSnapshot(pending, archived);
  enqueueSnapshot(pending, snapshot(b));
  enqueueSnapshot(pending, snapshot());
  assert.deepEqual(pending, [archived, snapshot(b), snapshot()]);
});

test("retry preserves a failed pre-deletion save but lets a later edit supersede it", () => {
  const { pending } = createSaveQueue();
  const archived = snapshot({ id: "a", archived: true });
  enqueueSnapshot(pending, snapshot());
  requeueFailedSnapshot(pending, archived);
  requeueFailedSnapshot(pending, snapshot({ id: "a" }));
  assert.deepEqual(pending, [archived, snapshot()]);
});
