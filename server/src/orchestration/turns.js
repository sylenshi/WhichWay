import { capEffort, declinesResearch } from "./routing.js";
import { timeInstructions } from "../model/time.js";
import { enrichOpening, searchOpening } from "./opening.js";
import { coldTurns, maxColdTurns } from "./cold-start.js";
import { modelSource } from "../research/refine.js";
import { modelFor } from "../model/env.js";
import { chargeModelCall, mastraUsage } from "../billing/index.js";
import { entryLimit, memorySections } from "../model/memory-config.js";
import { Agent } from "@mastra/core/agent";
import { createTool } from "@mastra/core/tools";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  attachDecisionBackground,
  firstFactCard,
  personalGap,
  guideOpening,
  guidedInstructions,
  isGuidanceTurn,
} from "../guidance/index.js";
import { logEvent } from "../model/log.js";
import { generateModelJson, modelProviderOptions, outputLimit } from "../model/model-json.js";
import {
  adviceOutputSchema,
  coldOutputSchema,
  finalizeOutput,
  modelOutputSchema,
  summaryOutputSchema,
} from "../model/schema.js";
import { createResearch, executeResearchPlan, hasSearch } from "../research/index.js";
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
  coldInstructionsFor,
  coldResearchInstructions,
  documentGuidance,
  factInstructions,
  instructions,
  memoryEditInstructions,
  memoryGuidance,
  researchInstruction,
  researchPlanInstructions,
  researchSummaryInstructions,
  summaryInstructions,
} from "./instructions.js";

const coldModelTimeout = 30_000;
const taskModelTimeout = 25_000;

const questionSchema = modelOutputSchema.pick({ copilot: true });
const guidedSchema = modelOutputSchema.pick({
  copilot: true,
  card: true,
  nodeTitle: true,
  nextStageTitle: true,
  wrapUp: true,
  tableProposals: true,
  findings: true,
});

const factSchema = guidedSchema.omit({ wrapUp: true, nodeTitle: true });

const researchPlanSchema = z.object({
  queries: z
    .array(
      z.object({
        tool: z.enum(["global_search", "zhihu_search", "explore_zhihu_question"]),
        query: z.string().trim().min(2).max(100),
        host: z
          .string()
          .regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i)
          .max(253)
          .optional(),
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
    instructions: agentInstructions + "\n" + timeInstructions(),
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

async function generateAgentJson(env, instructions, schema, prompt, signal, meta, { tools, ...steps } = {}) {
  const started = Date.now();
  const generated = await createAgent(env, instructions, tools).generate(prompt, {
    maxSteps: 1,
    ...steps,
    providerOptions: modelProviderOptions(env),
    modelSettings: { maxOutputTokens: outputLimit() },
    abortSignal: signal,
    structuredOutput: { schema, jsonPromptInjection: true },
  });
  const usage = mastraUsage(generated);
  logEvent({
    ...meta,
    event: "agent-generation",
    inputTokens: usage.input,
    outputTokens: usage.output,
    finishReason: generated.finishReason,
    tier: env.tier,
    effort: env.reasoningEffort,
    steps: generated.steps?.length,
    durationMs: Date.now() - started,
  });
  chargeModelCall(env.tier, usage, { model: env.model });
  return schema.parse(generated.object);
}

function limitedSignal(signal, duration) {
  const deadline = AbortSignal.timeout(duration);
  return signal ? AbortSignal.any([signal, deadline]) : deadline;
}

export function compactWorkspace(w, t) {
  if (t.type === "summary" || t.advice || t.type === "choice-confirm") return w;
  const refs = new Set(w.cells?.flatMap((c) => c.sourceIds || []));
  const sources = w.sources
    ?.filter((s, i) => refs.has(s.id) || i >= w.sources.length - 8)
    .map((s) => modelSource(s, 360));
  return { ...w, sources, chat: w.chat?.slice(-6) };
}

function turnContext(request, background) {
  const { trigger, workspace } = request;
  const { rounds, prior, allowed } = wrapUpPolicy(request);
  const backgroundSources = background?.sources.map((source) => modelSource(source, 460));
  return {
    trigger,
    workspace: compactWorkspace(workspace, trigger),
    ...(workspace.formed && { sessionProgress: { rounds, automaticSummaries: prior, canSummarize: allowed } }),
    ...(background && {
      backgroundStatus: background.status,
      backgroundSources,
      backgroundFindings: background.findings,
      backgroundCells: background.cells,
    }),
  };
}

function promptFor(request, extra, priorResearch) {
  return [
    "按系统说明返回一份编排 JSON。revision 由服务端填写，不要返回 revision。",
    JSON.stringify(turnContext(request)),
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

export async function generateOnce(request, env, extra, signal, onProgress, research, meta, background) {
  const guiding = isGuidanceTurn(request);
  const tools = extra ? undefined : research?.tools;
  const answeringFacts =
    guiding &&
    ["fact-batch", "cloze-answer", "choice-answer"].includes(request.trigger.type) &&
    !wrapUpPolicy(request).allowed;
  const simpleFacts =
    answeringFacts &&
    !background &&
    !request.workspace.attachments?.length &&
    !(request.trigger.answers || [request.trigger]).some(({ focus }) => focus === "decision-goal") &&
    !/计算(?!机)|结余|税前|薪水|月薪|年薪|还贷/.test(
      [
        request.workspace.goal,
        request.trigger.value,
        ...(request.trigger.answers || []).map(({ value }) => value),
      ].join(" "),
    );
  const agentInstructions =
    (answeringFacts ? factInstructions : instructions) +
    (request.workspace.attachments?.length ? documentGuidance : "") +
    (request.workspace.guided ? `\n\n${guidedInstructions}` : "") +
    (research ? researchInstruction : "");
  let parsed;
  if (guiding || (!tools && !research && env.tier === "standard")) {
    parsed = await generateModelJson(
      simpleFacts && env.tier === "standard" ? capEffort(env, "low") : env,
      agentInstructions,
      answeringFacts ? factSchema : guiding ? guidedSchema : modelOutputSchema,
      {
        ...turnContext(request, background),
        ...(extra && { correction: extra }),
      },
      limitedSignal(signal, taskModelTimeout),
    );
  } else {
    parsed = await generateAgentJson(
      env,
      agentInstructions,
      modelOutputSchema,
      promptFor(request, extra, extra ? research?.responses : undefined),
      signal,
      meta,
      tools && {
        tools,
        maxSteps: 6,
        prepareStep: ({ stepNumber }) => {
          if (stepNumber >= 5 || research.exhausted)
            return { toolChoice: "none" };
        },
      },
    );
  }
  onProgress?.("checking");
  let dropped = 0;
  const finalized = finalizeOutput(parsed, request.revision, {
    onDrop: (item) => {
      dropped += 1;
      logEvent({ ...meta, event: "proposal-dropped", ...item });
    },
  });
  const output = completeTurn(finalizeResearch(finalized, parsed, request, research), request);
  return {
    result: guiding ? attachDecisionBackground(output, parsed, request.workspace, background) : output,
    proposals: finalized.tableProposals.length,
    dropped,
  };
}

export async function adviceTurn(request, env, signal, meta) {
  const { workspace, trigger, revision } = request;
  const card = adviceCard(workspace, trigger);
  const input = {
    ...turnContext(request),
    workspace: { ...workspace, card },
    ...(request.personalMemory && { personalMemory: request.personalMemory }),
  };
  const promptInstructions = adviceInstructions + documentGuidance + memoryGuidance;
  const timeoutMs = 12_000;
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
      );
      accepted = acceptAdvice(finalizeOutput(parsed, revision), workspace, trigger);
      if (!card || (card.kind === "choice" && (accepted.recommendation || !card.options.length))) {
        return accepted;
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
      return acceptAdvice(
        {
          revision,
          copilot: accepted?.copilot || { text: "可以把还不确定的情况先标记为待核实，再按你的实际情况修改。" },
          recommendations: [...drafts.values()],
        },
        workspace,
        trigger,
      );
  }
  if (accepted) return accepted;
  return acceptAdvice(
    finalizeOutput({ copilot: { text: "这次暂时没能整理出建议。你可以稍后重试。" } }, revision),
    workspace,
    trigger,
  );
}

export async function coldTurn(request, env, signal, meta, onProgress, onDraft) {
  const { workspace, trigger, revision } = request;
  const chat = (workspace.chat || [])
    .slice(-12)
    .map(({ who, text, sentAt }) => ({ who, sentAt, text: text.slice(0, 2000) }));
  const turns = coldTurns(workspace);
  const forceDraft = trigger.openPanel || turns >= maxColdTurns;
  const offersDraft = /(?:框架|决策草案|决策单|决策台)/u;
  const previous = chat.filter(({ who }) => who === "ai").at(-1)?.text || "";
  const accepted =
    turns >= minColdTurns &&
    offersDraft.test(previous) &&
    /^(?:好[的啊呀]?|行|可以|同意|来吧|开始|搭吧|那就开始)[\s，,。！!]*$/u.test(trigger.text.trim());
  const input = {
    turn: turns,
    ...(trigger.openPanel && { openPanel: true }),
    chat,
    ...(chat.at(-1)?.text !== trigger.text && { latest: trigger.text }),
    ...(workspace.draftDismissed && { dismissedDraft: workspace.draftDismissed }),
    ...(workspace.attachments?.length && { attachments: workspace.attachments }),
    ...(request.personalMemory && { personalMemory: request.personalMemory }),
  };
  const first = turns < minColdTurns && !forceDraft;
  const gap =
    !first && !workspace.attachments?.length && !request.personalMemory
      ? personalGap([...chat.filter(({ who }) => who === "you").map(({ text }) => text), trigger.text].join("\n"))
      : null;
  const instructions =
    (first
      ? "只返回 copilot.text。只选一个未知变量，问一句简短的话。禁止用“和”“以及”“分别”合并多个问题，不生成草案，不作假设，不重问已知事实。"
      : coldInstructionsFor(workspace)) +
    (gap ? "\n本轮已由系统准备个人事实题，省略 firstFact。" : "") +
    (request.personalMemory ? memoryGuidance : "") +
    (workspace.attachments?.length ? documentGuidance : "");
  const offline = declinesResearch(trigger.text);
  const canSearch = !offline && Boolean(env.searchKeys?.doubao || env.searchKeys?.yuanbao);
  const schema = first ? questionSchema : coldOutputSchema;
  const turnInput = { ...input, ...((forceDraft || accepted) && { action: "请直接返回完整 foundation，不再追问。" }) };
  let lookup;
  try {
    let parsed;
    if (canSearch) {
      const agentSignal = limitedSignal(signal, coldModelTimeout);
      let attempted = false;
      const globalSearch = createTool({
        id: "global_search",
        description: "检索会影响当前决策的公开事实，例如当期官方招生、招聘要求与截止时间。",
        inputSchema: z.object({ query: z.string().trim().min(2).max(48) }),
        execute: async ({ query }) => {
          if (attempted) return { status: "budget", message: "本轮开场最多检索一次。" };
          attempted = true;
          lookup = await searchOpening(query, env, agentSignal, meta, onProgress);
          return lookup;
        },
      });
      try {
        parsed = await generateAgentJson(
          env, instructions + coldResearchInstructions, schema, JSON.stringify(turnInput), agentSignal, meta,
          {
            tools: { global_search: globalSearch },
            maxSteps: 2,
            prepareStep: ({ stepNumber }) => stepNumber >= 1 ? { toolChoice: "none" } : undefined,
          },
        );
      } catch (error) {
        if (signal?.aborted) throw error;
        logEvent({ ...meta, event: "cold-agent-fallback", outcome: failureReason(error, agentSignal) });
      }
    }
    const sourceInput = lookup ? { publicResearch: lookup } : {};
    const replyInstructions = lookup ? instructions + coldResearchInstructions : instructions;
    parsed ??= await generateModelJson(
      env, replyInstructions, schema, { ...turnInput, ...sourceInput }, limitedSignal(signal, coldModelTimeout),
    );
    const promised = offersDraft.test(parsed.copilot.text) && /搭|整理好了|开启|打开/u.test(parsed.copilot.text);
    if (!parsed.foundation && (forceDraft || accepted || (turns >= minColdTurns && promised))) {
      parsed = await generateModelJson(
        env,
        replyInstructions,
        coldOutputSchema,
        {
          ...input,
          ...sourceInput,
          action: "已进入搭建环节。这一轮直接返回完整 foundation，把未知信息留给卡片。",
        },
        limitedSignal(signal, coldModelTimeout),
      );
      if (!parsed.foundation) throw new Error("准备好的草案缺少结构化数据");
    }
    const draft = parsed.foundation;
    if (draft && offline) draft.publicQuery = "";
    const output = finalizeOutput(parsed, revision);
    if (draft) {
      const { title, goal, table } = output.foundation;
      output.foundation = guideOpening({ title, goal, table });
    }
    const result = completeTurn(output, request);
    const sources = lookup?.sources;
    if (sources?.length) {
      const ids = new Set(sources.map(({ id }) => id));
      const citedIds = result.copilot.text === output.copilot.text
        ? [...new Set(parsed.copilot.sourceIds)].filter((id) => ids.has(id))
        : [];
      result.copilot = { ...result.copilot, sources, ...(citedIds.length && { citedIds }) };
    }
    if (!result.foundation) return result;
    if ((onDraft || gap || draft?.firstFact) && result.foundation.goal && result.foundation.table?.criteria?.length) {
      result.foundation = {
        ...result.foundation,
        card: firstFactCard(
          { goal: result.foundation.goal, criteria: result.foundation.table.criteria },
          gap || draft?.firstFact,
        ),
        instantCard: true,
      };
    }
    if (draft?.publicQuery || sources?.length)
      onDraft?.({
        ...result,
        foundation: { ...result.foundation, personalSummary: draft?.personalSummary || result.foundation.goal },
      });
    return enrichOpening(result, draft, env, signal, meta, onProgress, lookup);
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
    if (!result.foundation) return result;
    const personalSummary = chat.find((m) => m.who === "you")?.text.slice(0, 120);
    return { ...result, foundation: { ...guideOpening(result.foundation), personalSummary } };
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

export async function researchTurn(request, env, signal, meta, onProgress) {
  const { trigger, workspace, revision } = request;
  const base = (text) => ({ ...finalizeOutput({ copilot: { text } }, revision), researchOnly: true });
  if (!hasSearch(env)) return base("公开检索尚未配置。");
  const target = trigger.context && {
    ...trigger.context,
    candidateLabel: workspace.candidates?.find(({ id }) => id === trigger.context.candidateId)?.label,
    criterionLabel: workspace.criteria?.find(({ id }) => id === trigger.context.criterionId)?.label,
  };
  const plan = await generateModelJson(
    capEffort(modelFor(env, "standard"), "medium"),
    researchPlanInstructions,
    researchPlanSchema,
    {
      target,
      goal: workspace.goal,
      title: workspace.title,
      nodeTitle: workspace.nodeTitle,
      card: workspace.card,
      candidates: workspace.candidates,
      criteria: workspace.criteria,
      answers: workspace.decisionStage?.answers,
    },
    limitedSignal(signal, taskModelTimeout),
  );
  if (!plan.queries.length) return base("当前没有明确的公开检索目标。可以指定一个方案和对比维度后再查。");
  const research = createResearch({
    env,
    secret: env.zhihuAccessSecret,
    keys: env.searchKeys,
    signal,
    onProgress,
    onTool: (details) => logEvent({ ...meta, event: "research", ...details }),
  });
  await executeResearchPlan(research, plan.queries);
  const sources = [...research.sources.values()].map((source) => modelSource(source));
  const missing = base("这次没有找到可引用的资料。");
  if (!sources.length) return finalizeResearch(missing, { copilot: missing.copilot }, request, research);
  let parsed;
  try {
    onProgress?.("checking");
    const deadline = limitedSignal(signal, taskModelTimeout);
    const summarize = () =>
      generateModelJson(
        capEffort(env, "high"),
        researchSummaryInstructions,
        researchOutputSchema,
        {
          target,
          goal: workspace.goal,
          title: workspace.title,
          card: workspace.card?.question,
          candidates: workspace.candidates,
          criteria: workspace.criteria,
          sources,
        },
        deadline,
      );
    try {
      parsed = await summarize();
    } catch (error) {
      if (deadline.aborted || !/Model HTTP (429|502|503|504)$/.test(error.message)) throw error;
      logEvent({ ...meta, event: "research-summary-retry", outcome: "upstream" });
      await delay(800, undefined, { signal: deadline });
      parsed = await summarize();
    }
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
    );
    return { revision: request.revision, memoryEdits: result.edits, note: result.note };
  } catch (error) {
    throw fail(error, signal);
  }
}
