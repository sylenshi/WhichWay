import { currentDecisionStage } from "./decision-stage.js";
import { isLiveWorkspace } from "../state/live-turn.js";

export function hasInterruptedCard(w) {
  if (
    !isLiveWorkspace(w) ||
    !w.formed ||
    w.archived ||
    w.closure ||
    w.guidancePending ||
    w.activeCard ||
    w.pendingQuestions?.length
  )
    return false;
  if (w.pendingNodeTitle) return Boolean(w.decision?.choiceId);
  return Boolean(w.awaitingNextCard && !w.decision && currentDecisionStage(w).answers.length);
}

// 每个标签页只为同一版本自动续接一次。只记录版本与分支，不存回答。
export function claimRecovery(w) {
  const key = "whichway-card-recovery:" + w.id;
  const version = JSON.stringify([w.revision, w.headDecisionId, w.draftBaseId]);
  try {
    if (sessionStorage.getItem(key) === version) return false;
    sessionStorage.setItem(key, version);
    return true;
  } catch {
    // 无法跨刷新去重时保留手动入口。
    return false;
  }
}

export async function requestNextCard(request, { workspace, signal, stillCurrent, onReconnect }) {
  let result;
  try {
    result = await request();
  } catch (error) {
    if (
      !["connection-lost", "service-unavailable"].includes(error.code) ||
      signal.aborted ||
      !stillCurrent() ||
      !claimRecovery(workspace)
    )
      throw error;
    onReconnect();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    signal.throwIfAborted();
    if (!stillCurrent()) throw error;
    result = await request();
  }
  if (!result?.card && !result?.wrapUp) throw new Error("未收到下一张决策卡，请重试。");
  return result;
}
