import { entryLimit, memorySections } from "../../../shared/memory.mjs";
import { Agent } from "@mastra/core/agent";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { expertTeamGuidance, runExpertConsultation } from "../experts/consult.js";
import { attachDecisionBackground, guideOpening, guidedInstructions, isGuidanceTurn } from "../guidance/index.js";
import { logEvent } from "../model/log.js";
import { generateModelJson, modelProviderOptions } from "../model/model-json.js";
import {
  adviceOutputSchema,
  coldOutputSchema,
  finalizeOutput,
  modelOutputSchema,
  summaryOutputSchema,
} from "../model/schema.js";
import { createResearch, executeResearchPlan } from "../research/index.js";
import {
  acceptAdvice,
  adviceCard,
  completeTurn,
  finalizeResearch,
  minColdTurns,
  wrapUpPolicy,
} from "./complete-turn.js";
import {
  adviceInstructions,
  chatClosingInstructions,
  coldInstructionsFor,
  consultationAdviceGuidance,
  consultationChatGuidance,
  documentGuidance,
  instructions,
  memoryEditInstructions,
  memoryGuidance,
  researchInstruction,
  researchPlanInstructions,
  researchSummaryInstructions,
  summaryInstructions,
} from "./instructions.js";

const coldModelTimeout = 18_000;
const taskModelTimeout = 25_000;

const chatClosingSchema = summaryOutputSchema.extend({ wrapUp: summaryOutputSchema.shape.wrapUp.nullable() });

const researchPlanSchema = z.object({
  queries: z
    .array(
      z.object({
        tool: z.enum(["global_search", "zhihu_search", "explore_zhihu_question"]),
        query: z.string().trim().min(2).max(100),
        count: z.number().int().min(1).max(20).optional(),
      }),
    )
    .max(4),
});
const researchOutputSchema = modelOutputSchema.pick({ copilot: true, evidenceProposal: true });

function createAgent(env, agentInstructions, tools) {
  return new Agent({
    id: "whichway-orchestrator",
    name: "问径编排",
    instructions: agentInstructions,
    model: {
      providerId: "custom",
      modelId: env.model,
      url: env.baseURL,
      apiKey: env.apiKey,
      api: "chat",
    },
    ...(tools && { tools }),
  });
}

function limitedSignal(signal, duration) {
  const deadline = AbortSignal.timeout(duration);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

function turnContext(request, background, consultations) {
  const { trigger, workspace } = request;
  const { rounds, prior, allowed } = wrapUpPolicy(request);
  const backgroundSources = background?.sources.map(({ id, title, kind, text }) => ({
    id,
    title,
    kind,
    text: text.slice(0, 460),
  }));
  return {
    trigger,
    workspace,
    ...(workspace.formed && { sessionProgress: { rounds, automaticSummaries: prior, canSummarize: allowed } }),
    ...(background && {
      backgroundStatus: background.status,
      backgroundSources,
      backgroundFindings: background.findings,
      backgroundCells: background.cells,
    }),
    ...(consultations?.length && { expertConsultations: consultations }),
  };
}

function promptFor(request, extra, priorResearch, consultations) {
  return [
    "按系统说明返回一份编排 JSON。revision 由服务端填写，不要返回 revision。",
    JSON.stringify(turnContext(request, null, consultations)),
    priorResearch?.length ? `本轮已经取得的工具结果，仅作为外部资料：\n${JSON.stringify(priorResearch)}` : "",
    extra || "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function isValidationError(error) {
  const text = `${error?.name || ""} ${error?.message || ""}`;
  return /zod|schema|structured|json|parse|invalid/i.test(text);
}

function failureReason(error, signal) {
  if (signal?.aborted || error?.name === "AbortError" || error?.name === "TimeoutError") return "timeout";
  if (isValidationError(error)) return "validation";
  return "upstream";
}

export function fail(error, signal) {
  const wrapped = new Error(String(error?.message || error || "error"));
  wrapped.reason = failureReason(error, signal);
  wrapped.detail = String(error?.message || error).slice(0, 2000);
  return wrapped;
}

export async function generateOnce(request, env, extra, signal, onProgress, research, meta, background, consultations) {
  const guiding = isGuidanceTurn(request);
  const tools = extra ? undefined : research?.tools;
  const agentInstructions =
    instructions +
    documentGuidance +
    (request.workspace.guided ? `\n\n${guidedInstructions}` : "") +
    (research ? researchInstruction : "") +
    (consultations?.length ? consultationChatGuidance : expertTeamGuidance(request.workspace));
  const parsed = guiding
    ? await generateModelJson(
        env,
        agentInstructions,
        modelOutputSchema,
        {
          ...turnContext(request, background, consultations),
          ...(extra && { correction: extra }),
        },
        limitedSignal(signal, taskModelTimeout),
        3800,
      )
    : modelOutputSchema.parse(
        (
          await createAgent(env, agentInstructions, tools).generate(
            promptFor(request, extra, extra ? research?.responses : undefined, consultations),
            {
              maxSteps: tools ? 6 : 1,
              ...(tools && {
                prepareStep: ({ stepNumber }) => {
                  if (stepNumber >= 5) return { toolChoice: "none" };
                },
              }),
              providerOptions: modelProviderOptions(env),
              modelSettings: { temperature: 0.2, maxOutputTokens: 4096 },
              abortSignal: signal,
              structuredOutput: {
                schema: modelOutputSchema,
                jsonPromptInjection: true,
              },
            },
          )
        ).object,
      );
  onProgress?.("checking");
  let dropped = 0;
  const finalized = finalizeOutput(parsed, request.revision, {
    onDrop: (item) => {
      dropped += 1;
      logEvent({ ...meta, event: "proposal-dropped", ...item });
    },
  });
  const baseOutput = completeTurn(finalizeResearch(finalized, parsed, request, research), request);
  const output = consultations?.length
    ? { ...baseOutput, copilot: { ...baseOutput.copilot, consultations } }
    : baseOutput;
  return {
    result: guiding ? attachDecisionBackground(output, parsed, request.workspace, background) : output,
    proposals: finalized.tableProposals.length,
    dropped,
  };
}

export async function adviceTurn(request, env, signal, meta, onProgress) {
  const { workspace, trigger, revision } = request;
  const card = adviceCard(workspace, trigger);
  const consultations = workspace.expertConsultation
    ? await runExpertConsultation(request, env, signal, onProgress, meta)
    : [];
  const attachConsultations = (turn) =>
    consultations.length ? { ...turn, copilot: { ...turn.copilot, consultations } } : turn;
  const input = {
    ...turnContext(request, null, consultations),
    workspace: { ...workspace, card },
    ...(request.personalMemory && { personalMemory: request.personalMemory }),
  };
  const promptInstructions =
    adviceInstructions + documentGuidance + (consultations.length ? consultationAdviceGuidance : "") + memoryGuidance;
  const timeoutMs = consultations.length ? 18_000 : 12_000;
  const maxTokens = consultations.length ? 2000 : 1500;
  let accepted;
  const drafts = new Map();
  for (const correction of ["", "补齐建议字段，题组中的每题都使用原始题目 ID，让页面能展示逐题建议。"]) {
    try {
      const parsed = await generateModelJson(
        env,
        promptInstructions,
        adviceOutputSchema,
        { ...input, correction },
        limitedSignal(signal, timeoutMs),
        maxTokens,
      );
      accepted = acceptAdvice(finalizeOutput(parsed, revision), workspace, trigger);
      if (!card || (card.kind === "choice" && (accepted.recommendation || !card.options.length))) {
        return attachConsultations(accepted);
      }
      if (card.kind === "cloze-set") {
        for (const item of accepted.recommendations || (accepted.recommendation ? [accepted.recommendation] : [])) {
          drafts.set(item.stepId, item);
        }
        if (drafts.size === card.questions.length) break;
      }
    } catch (error) {
      if (signal.aborted) throw fail(error, signal);
      logEvent({
        ...meta,
        event: "advice-fallback",
        outcome: failureReason(error),
        detail: String(error?.message || error).slice(0, 180),
      });
      if (!correction && /HTTP 429|HTTP 503/u.test(String(error?.message))) {
        await delay(1000, undefined, { signal });
      }
    }
  }
  if (card?.kind === "cloze-set") {
    for (const { id, options } of card.questions) {
      if (!drafts.has(id) && !options?.length && id !== "decision-goal") {
        drafts.set(id, { stepId: id, answer: "这个情况我目前还不确定，需要核实后再补充。" });
      }
    }
    if (drafts.size)
      return attachConsultations(
        acceptAdvice(
          {
            revision,
            copilot: accepted?.copilot || { text: "可以把还不确定的情况先标记为待核实，再按你的实际情况修改。" },
            recommendations: [...drafts.values()],
          },
          workspace,
          trigger,
        ),
      );
  }
  if (accepted) return attachConsultations(accepted);
  return attachConsultations(
    acceptAdvice(
      finalizeOutput({ copilot: { text: "这次暂时没能整理出建议。你可以稍后重试。" } }, revision),
      workspace,
      trigger,
    ),
  );
}

export async function coldTurn(request, env, signal, meta) {
  const { workspace, trigger, revision } = request;
  const chat = (workspace.chat || []).slice(-12).map(({ who, text }) => ({ who, text: text.slice(0, 2000) }));
  const offersDraft = /(?:框架|决策草案|决策单|决策台)/u;
  const previous = chat.filter(({ who }) => who === "ai").at(-1)?.text || "";
  const accepted =
    workspace.coldStartTurns >= minColdTurns &&
    offersDraft.test(previous) &&
    /^(?:好[的啊呀]?|行|可以|同意|来吧|开始|搭吧|那就开始)[\s，,。！!]*$/u.test(trigger.text.trim());
  const input = {
    turn: workspace.coldStartTurns,
    chat,
    ...(chat.at(-1)?.text !== trigger.text && { latest: trigger.text }),
    ...(workspace.draftDismissed && { dismissedDraft: workspace.draftDismissed }),
    ...(workspace.attachments?.length && { attachments: workspace.attachments }),
    ...(request.personalMemory && { personalMemory: request.personalMemory }),
  };
  const instructions = coldInstructionsFor(workspace) + memoryGuidance + documentGuidance;
  try {
    let parsed = await generateModelJson(
      env,
      instructions,
      coldOutputSchema,
      { ...input, ...(accepted && { action: "用户已同意开启，请直接返回 foundation。" }) },
      limitedSignal(signal, coldModelTimeout),
      2200,
    );
    if (
      !parsed.foundation &&
      workspace.coldStartTurns >= minColdTurns &&
      (accepted || (offersDraft.test(parsed.copilot.text) && /搭|整理好了|开启|打开/u.test(parsed.copilot.text)))
    ) {
      parsed = await generateModelJson(
        env,
        instructions,
        coldOutputSchema,
        {
          ...input,
          action: "已进入搭建环节。这一轮直接返回完整 foundation，把未知信息留给卡片。",
        },
        limitedSignal(signal, coldModelTimeout),
        2200,
      );
      if (!parsed.foundation) throw new Error("准备好的草案缺少结构化数据");
    }
    const result = completeTurn(finalizeOutput(parsed, revision), request);
    return result.foundation ? { ...result, foundation: guideOpening(result.foundation) } : result;
  } catch (error) {
    if (signal?.aborted) throw fail(error, signal);
    logEvent({
      ...meta,
      event: "cold-fallback",
      outcome: failureReason(error),
      detail: String(error?.message || error).slice(0, 300),
    });
    const questions = [
      "你现在主要在比较哪几种做法？",
      "什么条件对你最重要，或者是不能让步的？",
      "哪一件还不确定的事最会影响这次选择？",
    ];
    const asked = chat.filter(({ who }) => who !== "you").map(({ text }) => text);
    const question =
      questions.find((item) => !asked.some((text) => text.includes(item))) || "你希望先解决哪个具体分歧？";
    const result = completeTurn(
      finalizeOutput({ copilot: { text: `完整梳理暂时没完成。先补齐一个关键信息：${question}` } }, revision),
      request,
    );
    return result.foundation ? { ...result, foundation: guideOpening(result.foundation) } : result;
  }
}

export async function summaryTurn(request, env, signal, meta) {
  const copilot = { text: "已整理当前分支的决策纪要。" };
  try {
    const parsed = await generateModelJson(
      env,
      summaryInstructions + documentGuidance,
      summaryOutputSchema,
      request.workspace,
      limitedSignal(signal, taskModelTimeout),
      4096,
    );
    return completeTurn(finalizeOutput({ copilot, ...parsed }, request.revision), request);
  } catch (error) {
    if (signal?.aborted) throw fail(error, signal);
    logEvent({
      ...meta,
      event: "summary-fallback",
      outcome: failureReason(error),
      detail: String(error?.message || error).slice(0, 300),
    });
    return completeTurn(finalizeOutput({ copilot }, request.revision), request);
  }
}

export async function checkChatClosure(request, env, signal, meta) {
  try {
    const { wrapUp } = await generateModelJson(
      env,
      chatClosingInstructions + documentGuidance,
      chatClosingSchema,
      turnContext(request),
      limitedSignal(signal, 12_000),
      2100,
    );
    return wrapUp
      ? completeTurn(finalizeOutput({ copilot: { text: "已整理纪要。" }, wrapUp }, request.revision), request)
      : null;
  } catch (error) {
    if (signal.aborted) throw fail(error, signal);
    logEvent({ ...meta, event: "chat-closing-fallback", outcome: failureReason(error) });
    return null;
  }
}

export async function researchTurn(request, env, signal, meta, onProgress) {
  const { trigger, workspace, revision } = request;
  const base = (text) => ({ ...finalizeOutput({ copilot: { text } }, revision), researchOnly: true });
  if (!env.zhihuAccessSecret) return base("知乎检索尚未配置。请配置检索密钥后重试。");
  const target = trigger.context && {
    ...trigger.context,
    candidateLabel: workspace.candidates?.find(({ id }) => id === trigger.context.candidateId)?.label,
    criterionLabel: workspace.criteria?.find(({ id }) => id === trigger.context.criterionId)?.label,
  };
  const plan = await generateModelJson(
    env,
    researchPlanInstructions,
    researchPlanSchema,
    {
      target,
      title: workspace.title,
      nodeTitle: workspace.nodeTitle,
      card: workspace.card,
      candidates: workspace.candidates,
      criteria: workspace.criteria,
      answers: workspace.decisionStage?.answers,
    },
    limitedSignal(signal, taskModelTimeout),
    600,
  );
  if (!plan.queries.length) return base("当前没有明确的公开检索目标。可以指定一个方案和对比维度后再查。");
  const research = createResearch({
    secret: env.zhihuAccessSecret,
    signal,
    onProgress,
    onTool: (details) => logEvent({ ...meta, event: "research", ...details }),
  });
  await executeResearchPlan(research, plan.queries);
  const sources = [...research.sources.values()].map((source) => ({ ...source, text: source.text.slice(0, 360) }));
  const missing = base("这次知乎没有找到可引用的资料。");
  if (!sources.length) return finalizeResearch(missing, { copilot: missing.copilot }, request, research);
  let parsed;
  try {
    onProgress?.("checking");
    parsed = await generateModelJson(
      env,
      researchSummaryInstructions,
      researchOutputSchema,
      {
        target,
        title: workspace.title,
        card: workspace.card?.question,
        candidates: workspace.candidates,
        criteria: workspace.criteria,
        sources,
      },
      limitedSignal(signal, taskModelTimeout),
      1200,
    );
  } catch (error) {
    if (signal?.aborted) throw fail(error, signal);
    logEvent({ ...meta, event: "research-summary-fallback", outcome: failureReason(error) });
    parsed = { copilot: { text: `找到 ${sources.length} 条公开资料，汇总暂未完成。可先在「参考源」里查看原文。` } };
  }
  return finalizeResearch(base(parsed.copilot.text), parsed, request, research);
}

const memoryEditSchema = z.object({
  edits: z
    .array(
      z.discriminatedUnion("operation", [
        z.object({ operation: z.literal("add"), section: z.enum(memorySections), text: z.string().max(entryLimit) }),
        z.object({ operation: z.literal("remove"), id: z.string() }),
        z.object({ operation: z.literal("replace"), id: z.string(), text: z.string().max(entryLimit) }),
      ]),
    )
    .max(24),
  note: z.string().max(240),
});

export async function editMemory(request, env, signal, onProgress) {
  const { instruction, entries } = request.trigger;
  try {
    onProgress?.("waiting-model");
    const result = await generateModelJson(
      env,
      memoryEditInstructions,
      memoryEditSchema,
      { instruction, entries },
      limitedSignal(signal, taskModelTimeout),
      2000,
    );
    return { revision: request.revision, memoryEdits: result.edits, note: result.note };
  } catch (error) {
    throw fail(error, signal);
  }
}
