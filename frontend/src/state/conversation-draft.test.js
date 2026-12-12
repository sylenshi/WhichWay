import test from "node:test";
import assert from "node:assert/strict";
import { assembleProduct, createConversationDraft, reducer } from "./index.js";

test("a new conversation draft creates no saved project until the first nonempty message", () => {
  const state = assembleProduct();
  const before = JSON.stringify(state);
  const draft = createConversationDraft();
  assert.equal(JSON.stringify(state), before);
  assert.equal(
    state.workspaces.some((item) => item.id === draft.id),
    false,
  );
  assert.equal(reducer(state, { type: "START_CONVERSATION", payload: { draftId: draft.id, text: "  " } }), state);
  const action = { type: "START_CONVERSATION", payload: { draftId: draft.id, text: "我想比较两个实习机会" } };
  const next = reducer(state, action);
  assert.equal(reducer(state, action).activeWorkspaceId, next.activeWorkspaceId);
  assert.equal(next.workspaces.length, state.workspaces.length + 1);
  const item = next.workspaces.find((workspace) => workspace.id === next.activeWorkspaceId);
  assert.equal(item.title, "我想比较两个实习机会");
  assert.deepEqual(
    item.chat.filter((entry) => entry.who === "you").map((entry) => entry.text),
    [action.payload.text],
  );
  assert.equal(item.revision, 1);
  assert.equal(next.drive.find((project) => project.projectId === item.id).name, item.title);
  assert.equal(reducer(next, action), next);
});

test("first send creates a named conversation in its group and persists the message", () => {
  let state = assembleProduct();
  state = reducer(state, { type: "MANAGE_WORKSPACE_GROUP", payload: { operation: "create", name: "城市规划" } });
  const draft = createConversationDraft("城市规划");
  const action = {
    type: "START_CONVERSATION",
    payload: { draftId: draft.id, group: draft.group, text: "准备城市规划课题汇报" },
  };
  const next = reducer(state, action);
  const saved = assembleProduct(JSON.parse(JSON.stringify(next)));
  const item = saved.workspaces.find((workspace) => workspace.id === next.activeWorkspaceId);
  assert.equal(item.group, "城市规划");
  assert.equal(item.title, action.payload.text);
  assert.equal(item.chat.filter((entry) => entry.who === "you").length, 1);
  const deleted = reducer(state, {
    type: "MANAGE_WORKSPACE_GROUP",
    payload: { operation: "delete", name: "城市规划" },
  });
  assert.equal(reducer(deleted, action), deleted);
});

test("a legacy decision keeps previously published comparison evidence", () => {
  const candidate = { id: "job-fit-old", name: "数据分析实习" };
  const criterion = { id: "job-fit-criterion", name: "岗位匹配" };
  const source = { id: "recruiting-page", title: "企业招聘页", url: "https://example.com/jobs" };
  const cell = { status: "部分满足", text: "已确认 SQL 要求。", sourceIds: [source.id] };
  const state = assembleProduct({
    activeWorkspaceId: "workspace-old",
    workspaces: [
      {
        id: "workspace-old",
        title: "求职岗位对照",
        formed: true,
        candidates: [candidate],
        criteria: [criterion],
        cells: { [candidate.id]: { [criterion.id]: cell } },
        sources: [source],
      },
    ],
  });
  const [saved] = state.workspaces.filter(({ id }) => id === "workspace-old");
  assert.equal(saved.candidates[0].name, candidate.name);
  assert.equal(saved.criteria[0].name, criterion.name);
  assert.equal(saved.cells[candidate.id][criterion.id].text, cell.text);
  assert.deepEqual(saved.cells[candidate.id][criterion.id].sourceIds, [source.id]);
  assert.equal(saved.sources[0].url, source.url);
});
