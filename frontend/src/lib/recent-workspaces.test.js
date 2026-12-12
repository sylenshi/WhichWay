import test from "node:test";
import assert from "node:assert/strict";
import { formatRecentTime, sortRecentWorkspaces } from "./recent-workspaces.js";
import { initialState, reducer, assembleProduct } from "../state/index.js";

test("recent time covers minute, hour, day, month and year boundaries", () => {
  const now = Date.parse("2026-11-30T12:00:00+08:00");
  const hour = 3600000;
  for (const [elapsed, label] of [
    [0, "刚刚"],
    [3 * 60000, "刚刚"],
    [3 * 60000 + 1, "3分钟前"],
    [4 * 60000, "4分钟前"],
    [hour - 1, "59分钟前"],
    [hour, "1小时前"],
    [23 * hour, "23小时前"],
    [24 * hour, "1天前"],
    [30 * 24 * hour, "30天前"],
    [31 * 24 * hour, "10月30日"],
  ]) {
    assert.equal(formatRecentTime(now - elapsed, now), label);
  }
  assert.equal(formatRecentTime("2025-12-01T12:00:00+08:00", now), "12月1日");
  assert.equal(formatRecentTime("2025-11-29T12:00:00+08:00", now), "2025年11月29日");
  assert.equal(formatRecentTime(null, now), "");
  assert.equal(formatRecentTime("invalid", now), "");
  assert.equal(formatRecentTime(now + hour, now), "刚刚");
});

test("recent workspace management persists without altering decision content", () => {
  let state = reducer(initialState, { type: "NEW_WORKSPACE" });
  const id = state.activeWorkspaceId;
  const original = state.workspaces.find((item) => item.id === id);
  const manage = (operation, value, ids = [id]) => {
    state = reducer(state, { type: "MANAGE_WORKSPACES", payload: { ids, operation, value } });
  };
  manage("rename", "新的标题");
  manage("pin", true);
  manage("group", "升学");
  const saved = assembleProduct(JSON.parse(JSON.stringify(state)));
  const item = saved.workspaces.find((entry) => entry.id === id);
  assert.equal(item.title, "新的标题");
  assert.equal(item.pinned, true);
  assert.equal(item.group, "升学");
  assert.equal(item.updatedAt, original.updatedAt);
  assert.deepEqual(item.chat, original.chat);
  assert.equal(state.drive.find((entry) => entry.projectId === id).name, "新的标题");
  assert.equal(
    reducer(state, { type: "SWITCH_WORKSPACE", payload: id }).workspaces.find((entry) => entry.id === id).updatedAt,
    original.updatedAt,
  );
  state = saved;
  const showcase = state.workspaces.find((entry) => entry.showcase);
  manage("delete", undefined, [showcase.id]);
  assert.ok(state.workspaces.some((entry) => entry.id === showcase.id));
  manage("archive");
  assert.equal(state.workspaces.find((entry) => entry.id === id).archived, true);
  assert.notEqual(state.activeWorkspaceId, id);
  manage("delete");
  assert.equal(
    state.workspaces.some((entry) => entry.id === id),
    false,
  );
  assert.equal(
    state.drive.some((entry) => entry.projectId === id),
    false,
  );
});

test("projects are sorted by activity regardless of legacy pin metadata", () => {
  const input = [
    { id: "old", pinned: true, updatedAt: "2026-11-01" },
    { id: "new", updatedAt: "2026-11-30" },
  ];
  assert.deepEqual(
    sortRecentWorkspaces(input).map((item) => item.id),
    ["new", "old"],
  );
  assert.equal(input[0].id, "old");
});

test("empty groups persist, renaming updates memberships and removing a group preserves projects", () => {
  let state = assembleProduct();
  const id = state.activeWorkspaceId;
  state = reducer(state, { type: "MANAGE_WORKSPACE_GROUP", payload: { operation: "create", name: "职业规划" } });
  state = assembleProduct(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(state.workspaceGroups, ["职业规划"]);
  state = reducer(state, { type: "MANAGE_WORKSPACES", payload: { ids: [id], operation: "group", value: "职业规划" } });
  const before = state.workspaces.find((item) => item.id === id);
  state = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "rename", name: "职业规划", value: "求职计划" },
  });
  assert.equal(state.workspaces.find((item) => item.id === id).group, "求职计划");
  assert.deepEqual(state.workspaceGroups, ["求职计划"]);
  const duplicate = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "create", name: "求职计划" },
  });
  assert.equal(duplicate, state);
  state = reducer(state, { type: "MANAGE_WORKSPACE_GROUP", payload: { operation: "delete", name: "求职计划" } });
  const after = state.workspaces.find((item) => item.id === id);
  assert.equal(after.group, "");
  assert.equal(after.updatedAt, before.updatedAt);
  assert.deepEqual(after.chat, before.chat);
  assert.deepEqual(state.workspaceGroups, []);
});

test("manual group ordering persists and invalid reorder requests preserve existing groups", () => {
  let state = { ...assembleProduct(), workspaceGroups: ["甲", "乙", "丙"] };
  state = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "sort", value: "manual", groups: ["乙", "甲", "丙"] },
  });
  state = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "reorder", groups: ["丙", "乙", "甲"] },
  });
  state = assembleProduct(JSON.parse(JSON.stringify(state)));
  assert.deepEqual(state.workspaceGroups, ["丙", "乙", "甲"]);
  assert.equal(state.workspaceGroupSort, "manual");
  assert.equal(
    reducer(state, { type: "MANAGE_WORKSPACE_GROUP", payload: { operation: "reorder", groups: ["甲", "甲", "乙"] } }),
    state,
  );
  state = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "sort", value: "updated", groups: state.workspaceGroups },
  });
  assert.equal(state.workspaceGroupSort, "updated");
});

test("creating a decision in a group keeps its membership and normal project resources", () => {
  let state = assembleProduct();
  state = reducer(state, { type: "NEW_WORKSPACE", payload: { group: "城市规划演变" } });
  const id = state.activeWorkspaceId;
  const item = state.workspaces.find((workspace) => workspace.id === id);
  assert.equal(item.group, "城市规划演变");
  assert.ok(state.workspaceGroups.includes("城市规划演变"));
  assert.ok(state.drive.some((project) => project.projectId === id));
  assert.equal(
    assembleProduct(JSON.parse(JSON.stringify(state))).workspaces.find((workspace) => workspace.id === id).group,
    "城市规划演变",
  );
  state = reducer(state, { type: "NEW_WORKSPACE" });
  assert.equal(state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId).group, undefined);
});
