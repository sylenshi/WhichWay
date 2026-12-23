export function createSaveQueue(version = 0) {
  return { version, pending: [], request: null, failed: false };
}

// 普通编辑合并成最后一版。删除前的版本需要先落库，后台才能留存完整决策。
function removesDecision(before, after) {
  const ids = new Set(after.workspace.workspaces.map(item => item.id));
  return before.workspace.workspaces.some(item => !ids.has(item.id));
}

export function enqueueSnapshot(pending, snapshot) {
  const previous = pending.at(-1);
  if (previous && !removesDecision(previous, snapshot)) pending.pop();
  pending.push(snapshot);
}

export function requeueFailedSnapshot(pending, failed) {
  if (!pending.length || removesDecision(failed, pending[0])) pending.unshift(failed);
}
