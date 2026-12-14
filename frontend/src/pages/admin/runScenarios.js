import { productState, reducer } from "../../state/index.js";
import {
  requestOrchestration,
  snapshotWorkspace,
  triggerFrom,
  orchestrationErrorMessage,
} from "../../lib/orchestrate.js";
import { scenarios } from "./scenarios.js";

export function newBatch() {
  return {
    started: Date.now(),
    rows: scenarios.map(({ name, turns }) => ({ name, count: turns.length, times: [], first: null })),
  };
}

// Each scenario uses a fresh workspace. Only its finished snapshot enters the account.
export async function runScenario(scenario, row, signal, progress, request = requestOrchestration) {
  let state = reducer(productState(), { type: "NEW_WORKSPACE" });
  const current = () => state.workspaces.find((w) => w.id === state.activeWorkspaceId);
  const send = (type, payload) => {
    state = reducer(state, { type, payload });
  };
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  async function turn(type, payload) {
    send(type, payload);
    const workspace = current();
    const revision = String(workspace.revision || 0);
    const openPanel = row.times.length === 0 && type === "SEND_CHAT";
    const trigger = triggerFrom(type, openPanel ? { text: payload, openPanel } : payload, workspace);
    let preview = false;
    function apply(result) {
      if (result?.revision !== revision) throw new Error("回复版本不匹配");
      if (!preview) {
        send("APPLY_TURN", { ...result, openPanel, speak: type === "SEND_CHAT" });
        if (row.first == null && snapshotWorkspace(current()).card) {
          row.first = elapsed();
          progress();
        }
      } else if (result.copilot?.sources?.length) {
        send("OPENING_EVIDENCE", { ...result, openPanel });
      }
    }
    const result = await request(
      { revision, trigger, workspace: snapshotWorkspace(workspace) },
      AbortSignal.any([signal, AbortSignal.timeout(310000)]),
      {
        onTurn(draft) {
          apply(draft);
          preview = true;
        },
      },
    );
    apply(result);
    if (!current().formed) throw new Error("未生成决策面板");
  }

  for (const [index, text] of scenario.turns.entries()) {
    const before = elapsed();
    try {
      const questions = current().pendingQuestions;
      if (index === 1 && questions?.length) {
        const answers = questions.map((q, j) => ({ stepId: q.id, value: j ? "其他条件暂未确定。" : text }));
        await turn("ANSWER_QUESTION_BATCH", { answers });
      } else {
        await turn("SEND_CHAT", text);
      }
      if (!index && current().guidancePending) await turn("START_DECISION_GUIDANCE");
    } catch (error) {
      signal.throwIfAborted();
      row.error = orchestrationErrorMessage(error);
      send("APPEND_CHAT", { revision: String(current().revision || 0), text: "这次未能回复。" + row.error });
    }
    row.times.push(elapsed() - before);
    progress();
    if (row.error) break;
  }
  if (!row.error && row.first == null) row.error = "未生成决策卡";
  row.ms = elapsed();
  row.workspaceId = current().id;
  return { ...current(), title: "【跑测】" + scenario.name };
}

export function appendScenario(state, batch, workspace) {
  const group = "跑测 " + new Date(batch.started).toLocaleString("zh-CN", { hour12: false });
  const next = reducer(state, { type: "NEW_WORKSPACE", payload: { workspaceId: workspace.id, group } });
  if (next === state) throw new Error("决策编号重复");
  return {
    ...next,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaces: next.workspaces.map((w) => (w.id === workspace.id ? { ...workspace, group } : w)),
    drive: next.drive.map((d) => (d.projectId === workspace.id ? { ...d, name: workspace.title } : d)),
    adminBatch: structuredClone(batch),
  };
}
