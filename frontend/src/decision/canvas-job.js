import { requestOrchestration, snapshotWorkspace } from "../lib/orchestrate.js";
import { mergeSources } from "../state/live-turn.js";
import { availableTemplates } from "./canvas-templates.js";

// 每轮独立持有预处理结果。只有 finish 收到更新后的工作区才允许生成画板。
export function canvasJob(onProgress, request = requestOrchestration) {
  const controller = new AbortController();
  const { signal } = controller;
  let preparation;
  let cardReady = false;
  const run = (body) => request(body, signal, {
    onProgress: (stage) => { if (!signal.aborted) onProgress(stage); },
  });
  return {
    signal,
    abort: () => controller.abort(),
    prepare(body) {
      preparation = run({
        ...body,
        trigger: { ...body.trigger, prepare: true, refresh: true },
      }).then((result) => {
        if (signal.aborted || result.action !== "prepared" || result.revision !== body.revision) return null;
        if (!cardReady) onProgress("prepared");
        return result;
      }).catch(() => null);
    },
    async finish(body, workspace) {
      cardReady = true;
      const plan = await preparation;
      signal.throwIfAborted();
      if (!plan || plan.revision !== body.revision) {
        if (preparation) onProgress("analyzing");
        return run(body);
      }
      const snapshot = snapshotWorkspace(mergeSources(workspace, plan.sources));
      const template = availableTemplates(snapshot).includes(plan.template) ? plan.template : undefined;
      if (!template) onProgress("analyzing");
      const result = await run({
        ...body,
        workspace: snapshot,
        // 模板失效时仅重新规划，不重复消耗本轮补查额度。
        trigger: { ...body.trigger, template, auto: false, refresh: true },
      });
      return { ...result, sources: [...(plan.sources || []), ...(result.sources || [])] };
    },
  };
}
