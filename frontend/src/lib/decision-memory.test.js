import test from "node:test";
import assert from "node:assert/strict";
import { memorySettings, selectMemory, withDecisionMemory } from "./decision-memory.js";
import {
  applyMemoryEdits,
  mergeMemoryEntries,
  memoryEditInput,
  normalizeMemoryProfile,
  readMemoryImport,
} from "./memory-profile.js";
import { reviewedChanges, reviewRows } from "./memory-review.js";
import { snapshotWorkspace, referenceDetailRequest } from "./orchestrate.js";
import { decisionSnapshot } from "./decision-history.js";
import { canvasInputKey } from "../decision/canvas-data.js";
import { assembleProduct, productState, reducer } from "../state/index.js";

const job = {
  title: "面试求职 Offer",
  formed: true,
  candidates: [{ id: "a", name: "实习" }],
  criteria: [{ id: "b", name: "通勤" }],
  cells: { a: { b: { summary: "地铁" } } },
};
const city = { id: "city", section: "偏好", text: "只考虑杭州", date: "2023-01-01" };
const minutes = { id: "limit", section: "偏好", text: "通勤最多45分钟", origin: "resume", evidence: "原文仅供核对" };
const profile = { revision: 1, entries: [city, minutes] };

test("长项目不能挤掉通勤限制，画像不带来源片段，按完整条目限制长度", () => {
  const projects = Array.from({ length: 5 }, (_, i) => ({
    id: String(i),
    section: "项目",
    text: String(i) + "甲".repeat(1595),
  }));
  const mixed = {
    ...profile,
    entries: [...projects, ...profile.entries, { id: "h", section: "偏好", text: "喜欢滑雪" }],
  };
  const enriched = withDecisionMemory(job, mixed);
  const { memoryContext } = snapshotWorkspace(enriched);
  assert.ok(memoryContext.entries.some((entry) => entry.text === minutes.text));
  assert.ok(memoryContext.entries.some((entry) => entry.section === "项目"));
  assert.ok(memoryContext.entries.every((entry) => !entry.evidence && !entry.id && entry.text !== "喜欢滑雪"));
  assert.ok(JSON.stringify(memoryContext.entries).length <= 8000);
  assert.equal(
    referenceDetailRequest(enriched, { candidateId: "a", criterionId: "b" }, []).workspace.memoryContext,
    memoryContext,
  );
  assert.equal(decisionSnapshot(enriched).memoryContext, undefined);
  assert.doesNotMatch(JSON.stringify(memoryEditInput(mixed.entries)), /原文仅供核对/);
});

test("更新、禁用、排除和本次纠正影响新请求及画板缓存，旧分支与账号画像保持原样", () => {
  const draft = withDecisionMemory(job, profile);
  const next = withDecisionMemory(draft, { revision: 2, entries: [{ ...city, text: "只考虑上海" }] });
  assert.equal(next.memoryContext.entries[0].text, "只考虑上海");
  assert.notEqual(canvasInputKey(next), canvasInputKey(draft));
  const workspace = { ...draft, memorySettings: { excluded: ["city"], corrections: { limit: "通勤最多20分钟" } } };
  assert.deepEqual(withDecisionMemory(workspace, profile).memoryContext.entries, [
    { section: "偏好", text: "通勤最多20分钟", corrected: true },
  ]);
  assert.equal(profile.entries[1].text, "通勤最多45分钟");
  for (const flag of [{ memorySettings: { disabled: true } }, { archived: true }, { showcase: "decision" }])
    assert.equal(withDecisionMemory({ ...draft, ...flag }, profile).memoryContext, undefined);
  assert.equal(withDecisionMemory(workspace, { entries: [] }).memoryContext, undefined);
  assert.deepEqual(memorySettings({ excluded: [false, "a", "a"] }).excluded, ["a"]);
});

test("时间明确时采用更新条件，无日期的冲突与过期条件需核实", () => {
  const newer = { ...city, id: "new", text: "只考虑上海", date: "2025-01-01" };
  assert.equal(selectMemory(profile, job).find((r) => r.id === city.id).check, true);
  assert.deepEqual(
    selectMemory({ entries: [city, newer] }, job).map((r) => r.text),
    [newer.text],
  );
  const uncertain = selectMemory({ entries: [city, { ...newer, date: undefined }] }, job);
  assert.equal(uncertain.length, 2);
  assert.ok(uncertain.every((entry) => entry.check));
});

test("首发设置与旧画像可重载，版本检查保护撤销", () => {
  let s = reducer(
    { ...productState(), memoryProfile: profile },
    {
      type: "START_CONVERSATION",
      payload: { draftId: "conversation-draft-demo", text: "求职", memorySettings: { disabled: true } },
    },
  );
  s = assembleProduct(JSON.parse(JSON.stringify(s)));
  const current = () => s.workspaces.find((w) => w.id === s.activeWorkspaceId);
  assert.equal(withDecisionMemory(current(), s.memoryProfile).memoryContext, undefined);
  s = reducer(s, { type: "SET_DECISION_MEMORY", payload: { excluded: ["city"] } });
  assert.equal(selectMemory(s.memoryProfile, current()).length, 1);
  const update = (payload) => reducer(s, { type: "UPDATE_MEMORY_PROFILE", payload });
  s = update({ revision: 1, operation: "edit", edits: [{ operation: "remove", id: "limit" }] });
  assert.doesNotMatch(JSON.stringify(s), /原文仅供核对/);
  assert.equal(update({ revision: 1, operation: "undo", entries: profile.entries }), s);
  s = update({ revision: 2, operation: "undo", entries: profile.entries });
  assert.equal(s.memoryProfile.revision, 3);
  assert.equal(s.memoryProfile.entries[1].evidence, minutes.evidence);
  assert.equal(s.memoryProfile.entries[0].origin, undefined);
});

test("外部分类、同义提示、冲突与完全重复都在提交前处理", () => {
  const imported = readMemoryImport("个人偏好\n- 喜欢居家办公\n职业：产品经理\n# 未识别\n- 未分类内容");
  assert.deepEqual(
    imported.map((item) => item.section),
    ["偏好", "职业", "其他"],
  );
  const entries = mergeMemoryEntries([city], imported);
  const rows = reviewRows(
    entries,
    ["希望远程办公", "只考虑上海", "只考虑杭州"].map((text) => ({ operation: "add", section: "偏好", text })),
  );
  assert.ok(rows.every((row) => !row.selected));
  assert.match(rows[0].note, /相近/);
  assert.match(rows[1].note, /冲突/);
  assert.match(reviewedChanges(entries, [{ ...rows[2], selected: true }]).error, /完全相同/);
  const full = Array.from({ length: 120 }, (_, i) => ({ ...city, id: String(i), text: String(i) }));
  assert.match(reviewedChanges(full, [{ ...rows[1], selected: true }]).error, /120/);
});

test("差异必须核对，修改保留依据，无效批次不会部分应用", () => {
  const rows = reviewRows(
    [],
    [{ operation: "add", section: "项目", origin: "resume", text: "50%", evidence: "25%", warning: "差异" }],
  );
  assert.ok(reviewedChanges([], rows).error);
  rows[0].checked = true;
  rows[0].text = "25%";
  const result = applyMemoryEdits([], reviewedChanges([], rows).edits);
  const [item] = normalizeMemoryProfile({ entries: result }).entries;
  assert.equal(item.modified, true);
  assert.equal(item.evidence, "25%");
  const edits = [{ operation: "replace", id: item.id, text: "等待时长降低25%" }];
  assert.equal(applyMemoryEdits(result, edits)[0].evidence, "25%");
  assert.equal(applyMemoryEdits(result, [...edits, { operation: "remove", id: "absent" }]), result);
  assert.equal(
    applyMemoryEdits(profile.entries, [{ operation: "replace", id: city.id, text: minutes.text }]),
    profile.entries,
  );
});
