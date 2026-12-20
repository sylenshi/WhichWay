import { withPrivateMemory } from "../model/privacy.js";
import { needsResearch, routeModel } from "./routing.js";
import { withDecisionTime } from "../model/time.js";
import { decisionCanvas } from "../board/canvas.js";
import { initialPanel } from "./initial-panel.js";
import { drawBoard, drawTradeoffCanvas, foundationSnapshot } from "../board/index.js";
import {
  attachDecisionBackground,
  collectDecisionBackground,
  goalCard,
  firstFactCard,
  isGuidanceTurn,
  resolveGuidanceGoal,
} from "../guidance/index.js";
import { loadEnv, modelFor } from "../model/env.js";
import { logEvent, turnLog } from "../model/log.js";
import { finalizeOutput } from "../model/schema.js";
import { createResearch } from "../research/index.js";
import { generateReferenceDetail } from "../visualization/index.js";
import { completeTurn, wrapUpPolicy } from "./complete-turn.js";
import {
  adviceTurn,
  coldTurn,
  compareMemory,
  editMemory,
  fail,
  generateOnce,
  researchTurn,
  summaryTurn,
} from "./turns.js";

export const ORCHESTRATE_TIMEOUT_MS = 300_000;

async function attachBoard(request, result, signal, meta, early) {
  if (result.foundation) {
    const board = await drawBoard(
      { ...foundationSnapshot(result.foundation), memoryContext: request.workspace?.memoryContext, chat: request.workspace?.chat || [] },
      signal,
      meta,
    );
    return { ...result, board };
  }
  if (early) return { ...result, board: await early };
  return { ...result, board: null };
}

export async function orchestrate(request, signal, meta, options) {
  return withPrivateMemory(request, () =>
    turnLog.run(meta, () => withDecisionTime(request, () => runTurn(request, signal, meta, options))));
}

async function runTurn(
  request,
  signal = AbortSignal.timeout(ORCHESTRATE_TIMEOUT_MS),
  meta = {},
  { onProgress, onDraft, includeLegacyBoard = true } = {},
) {
  const standard = loadEnv();
  const env = routeModel(request, standard);
  if (request.trigger.type === "memory-compare") return compareMemory(request, standard, signal);
  if (request.trigger.type === "memory-edit") return editMemory(request, standard, signal, onProgress);
  if (request.trigger.type === "cell-detail") {
    return {
      revision: request.revision,
      markdown: await generateReferenceDetail(request.workspace, request.trigger.context, signal, meta),
    };
  }
  if (request.trigger.type === "decision-canvas")
    return decisionCanvas(request, standard, signal, meta, onProgress);
  if (request.trigger.type === "tradeoff-canvas") {
    return {
      revision: request.revision,
      board: request.workspace.formed ? await drawTradeoffCanvas(request.workspace, standard, signal, meta) : null,
    };
  }
  const latestAnswer = request.trigger.answers?.at(-1) || request.trigger;
  onProgress?.("organizing", {
    text: request.trigger.choiceLabel || latestAnswer.value || request.workspace.goal || request.workspace.title,
    label: request.trigger.choiceLabel
      ? "刚确认的选择"
      : latestAnswer.value
        ? "刚补充的信息"
        : request.workspace.goal
          ? "决策目标"
          : "当前决策",
  });
  if (!request.workspace.formed && request.trigger.type === "chat") {
    const markPanel = (turn) => turn.foundation
      ? { ...turn, foundation: { ...turn.foundation, guided: true, initialPanel: true } }
      : turn;
    const result = markPanel(await coldTurn(request, env, signal, meta, onProgress,
      onDraft && ((draft) => onDraft(markPanel(draft)))));
    return includeLegacyBoard && result.foundation ? attachBoard(request, result, signal, meta) : result;
  }
  if (request.trigger.type === "guide-start" && request.trigger.initialPanel && request.workspace.formed &&
      !request.workspace.nodes?.length && !request.workspace.decisionStage?.answers?.length) {
    return initialPanel(request, standard, signal, meta, onProgress);
  }
  if (request.trigger.type === "summary") return summaryTurn(request, env, signal, meta);
  if (request.trigger.advice) {
    onProgress?.("waiting-model");
    return adviceTurn(request, env, signal, meta);
  }
  if (request.trigger.type === "research")
    return researchTurn(request, env, signal, meta, onProgress).catch((error) => {
      throw fail(error, signal);
    });
  if (wrapUpPolicy(request).forced) {
    request = await resolveGuidanceGoal(request, env, signal, meta);
    onProgress?.("summarizing", { label: "决策目标", text: request.workspace.goal });
    const summary = await summaryTurn(request, modelFor(standard, "strong"), signal, meta);
    return { ...summary, ...(request.workspace.goal && { goal: request.workspace.goal }) };
  }
  const guiding = isGuidanceTurn(request);
  if (guiding) {
    request = await resolveGuidanceGoal(request, env, signal, meta);
    if (!request.workspace.goal && request.trigger.choiceId !== "__wait__") {
      return {
        ...finalizeOutput({ copilot: { text: "先明确这次决定的目标。" }, card: goalCard() }, request.revision),
        nextStageTitle: "明确决策目标",
      };
    }
  }
  const w = request.workspace;
  if (
    guiding &&
    request.trigger.type === "guide-start" &&
    w.goal &&
    w.criteria?.length &&
    !w.decisionStage?.answers?.length &&
    !w.nodes?.length &&
    !w.background && !w.memoryContext
  ) {
    return {
      ...finalizeOutput(
        { copilot: { text: "先核实一个会影响选择的条件。" }, card: firstFactCard(w) },
        request.revision,
      ),
      goal: w.goal,
      nextStageTitle: "核实关键条件",
    };
  }
  const background =
    guiding && needsResearch(request) ? await collectDecisionBackground(request, env, signal, meta, onProgress) : null;
  if (
    guiding ||
    ["cloze-answer", "fact-batch", "choice-answer", "choice-confirm", "resume"].includes(request.trigger.type)
  )
    onProgress?.("planning", {
      text: request.workspace.goal,
      label: "用来判断下一题的目标",
    });
  const recoverGuidance = () => {
    const parsed = { copilot: { text: "已保留本轮资料，可以继续核实关键条件。" } };
    const output = completeTurn(finalizeOutput(parsed, request.revision), request);
    return attachDecisionBackground(output, parsed, request.workspace, background);
  };
  const canResearch =
    !guiding &&
    needsResearch(request) &&
    !request.workspace.attachments?.length &&
    ["chat", "cloze-answer", "fact-batch", "choice-answer", "choice-confirm"].includes(request.trigger.type);
  logEvent({ ...meta, event: "research-policy", toolChoice: canResearch ? "auto" : "none",
    reason: guiding ? "guidance" : canResearch ? "evidence" : request.workspace.attachments?.length ? "attachment" : "no-intent" });
  const research = canResearch
    ? createResearch({
        env,
        secret: env.zhihuAccessSecret,
        keys: env.searchKeys,
        signal,
        onProgress,
        onTool: (details) => logEvent({ ...meta, event: "research", ...details }),
      })
    : null;
  const early = includeLegacyBoard && request.workspace?.formed ? drawBoard(request.workspace, signal, meta) : null;
  const attachVisuals = ({ result }) =>
    includeLegacyBoard && !result.researchOnly && !result.wrapUp
      ? attachBoard(request, result, signal, meta, early)
      : result;
  const generationStart = Date.now();
  try {
    const turn = await generateOnce(request, env, "", signal, onProgress, research, meta, background);
    logEvent({
      ...meta,
      event: "model",
      attempt: 1,
      outcome: "ok",
      durationMs: Date.now() - generationStart,
      proposals: turn.proposals,
      dropped: turn.dropped,
    });
    return attachVisuals(turn);
  } catch (error) {
    const first = fail(error, signal);
    logEvent({
      ...meta,
      event: "model",
      attempt: 1,
      outcome: first.reason,
      durationMs: Date.now() - generationStart,
      detail: first.detail,
    });
    if (first.reason !== "validation") {
      if (guiding && !signal.aborted) return recoverGuidance();
      throw first;
    }
    const retryStarted = Date.now();
    try {
      onProgress?.("retrying");
      const turn = await generateOnce(
        request,
        env,
        `上次输出没有通过校验。请只返回一个符合字段说明的 JSON 对象。错误：${first.detail}`,
        signal,
        onProgress,
        research,
        meta,
        background,
      );
      logEvent({
        ...meta,
        event: "model",
        attempt: 2,
        outcome: "ok",
        durationMs: Date.now() - retryStarted,
        proposals: turn.proposals,
        dropped: turn.dropped,
      });
      return attachVisuals(turn);
    } catch (retryError) {
      const second = fail(retryError, signal);
      logEvent({
        ...meta,
        event: "model",
        attempt: 2,
        outcome: second.reason,
        durationMs: Date.now() - retryStarted,
        detail: second.detail,
      });
      if (guiding && !signal.aborted) return recoverGuidance();
      throw second;
    }
  }
}

export { coldInstructionsFor } from "./instructions.js";
export { acceptAdvice, completeTurn, finalizeResearch, oneStepCard } from "./complete-turn.js";
