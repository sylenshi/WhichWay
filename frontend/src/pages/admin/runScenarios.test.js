import test from "node:test";
import assert from "node:assert/strict";
import { productState, assembleProduct } from "../../state/index.js";
import { appendScenario, newBatch, runScenario } from "./runScenarios.js";
import { scenarios } from "./scenarios.js";

test("admin run uses real turn actions, merges the streamed opening once and restores results with account data", async () => {
  const batch = newBatch();
  const account = productState();
  const triggers = [];
  const request = async ({ revision, trigger }, signal, { onTurn }) => {
    assert.equal(signal.aborted, false);
    triggers.push(trigger.type);
    if (triggers.length > 1) return { revision, copilot: { text: "下一步" } };
    assert.equal(trigger.openPanel, true);
    const opening = {
      revision,
      copilot: { text: "开场回复" },
      foundation: {
        title: "求职",
        goal: "确定主线",
        nodeTitle: "实习或校招",
        card: { kind: "cloze-set", questions: [{ id: "q1", question: "每周有几天时间？" }] },
        table: { candidates: [], criteria: [], cells: [] },
      },
    };
    onTurn(opening);
    return { ...opening, copilot: { sources: [{ id: "opening-source", title: "开场补查" }] } };
  };
  const row = batch.rows[0];
  const ws = await runScenario(scenarios[0], row, new AbortController().signal, () => {}, request);
  assert.equal(row.error, undefined);
  assert.deepEqual(triggers, ["chat", "fact-batch", "chat"]);
  assert.equal(row.times.length, 3);
  assert.ok(Number.isFinite(row.first));
  assert.equal(ws.sources.filter((s) => s.id === "opening-source").length, 1);
  assert.equal(ws.chat.filter((m) => m.text === "下一步").length, 1);
  const next = appendScenario(account, batch, ws);
  const restored = assembleProduct(JSON.parse(JSON.stringify(next)));
  assert.equal(restored.activeWorkspaceId, account.activeWorkspaceId);
  assert.equal(restored.workspaces.length, account.workspaces.length + 1);
  assert.equal(restored.adminBatch.rows[0].workspaceId, ws.id);
  assert.ok(restored.workspaces.find((w) => w.id === ws.id).group.startsWith("跑测 "));
  batch.rows[1].times.push(10);
  assert.deepEqual(next.adminBatch.rows[1].times, []);
  assert.throws(() => appendScenario(next, batch, ws), /重复/);
});

test("failure stops the affected scenario, while leaving an interrupted run unsaved", async () => {
  const job = new AbortController();
  const fail = async () => {
    throw new Error("服务不可用");
  };
  const row = newBatch().rows[0];
  const failed = await runScenario(scenarios[0], row, job.signal, () => {}, fail);
  assert.match(failed.chat.at(-1).text, /服务不可用/);
  assert.equal(row.error, "服务不可用");
  assert.equal(row.times.length, 1);
  assert.equal(row.first, null);
  job.abort();
  await assert.rejects(
    runScenario(scenarios[0], newBatch().rows[0], job.signal, () => {}, fail),
    { name: "AbortError" },
  );
});
