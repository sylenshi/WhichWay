import { documentContextLimit, documentNameLimit } from "../documents/document-config.js";
import { contextLimit, entryLimit, memoryLimit, memorySections } from "./memory-config.js";
import { z } from "zod";

const statusSchema = z.enum(["满足", "部分满足", "不满足", "待核实"]);
export const maxReplyCitations = 5;
const sourceIdsSchema = z.array(z.string().min(1).max(100)).max(8);
const sourceSchema = z.object({
  id: z.string().min(1).max(100),
  title: z.string().min(1).max(180),
  kind: z.string().max(30),
  url: z.string().max(2_048).optional(),
  text: z.string().max(900),
  author: z.string().max(80).optional(),
  date: z.string().max(40).optional(),
  excerpt: z.string().max(900).optional(),
  sourceType: z.string().max(30).optional(),
  retrievedAt: z.string().max(40).optional(),
});

const evidenceProposalSchema = z.object({
  candidateId: z.string().min(1),
  criterionId: z.string().min(1),
  summary: z.string().trim().min(1).max(400),
  sourceIds: sourceIdsSchema.min(1),
});

// 模型漏掉或写错说明性文字时落回空串，不让整轮作废。
const looseText = z.string().catch("");
const optionalText = z.string().trim().optional().catch(undefined);
const optionalFocus = z.string().trim().max(40).optional().catch(undefined);
const optionalCardTitle = z.string().trim().min(1).max(24).optional().catch(undefined);

const answerOptionsSchema = z
  .array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      explanation: looseText,
    }),
  )
  .min(2);

const choiceCardSchema = z.object({
  kind: z.literal("choice"),
  title: optionalCardTitle,
  purpose: z.enum(["fact", "decision"]).optional(),
  scope: z.enum(["checkpoint", "outcome"]).optional().catch(undefined),
  custom: z.boolean().optional(),
  question: z.string().min(1),
  focus: optionalFocus,
  explanation: looseText,
  options: answerOptionsSchema,
});

const clozeSetSchema = z.object({
  kind: z.literal("cloze-set"),
  title: optionalCardTitle,
  questions: z
    .array(
      z.object({
        id: z.string().min(1),
        question: z.string().min(1),
        explanation: looseText,
        placeholder: looseText,
        focus: optionalFocus,
        options: answerOptionsSchema.optional(),
        custom: z.boolean().optional(),
      }),
    )
    .min(1),
});

const cardSchema = z.discriminatedUnion("kind", [choiceCardSchema, clozeSetSchema]);
const wrapUpSchema = z.object({
  state: z.enum(["ready", "waiting"]),
  markdown: z.string().trim().min(1),
  reviewCondition: z.string().trim().max(200).optional().catch(undefined),
  reviewDate: z.string().date().optional().catch(undefined),
});

const cellProposalSchema = z.object({
  candidateId: z.string().min(1),
  criterionId: z.string().min(1),
  summary: z.string(),
  status: statusSchema,
  reason: z.string(),
  nextCheck: z.string().trim().max(180).optional().catch(undefined),
  sourceIds: sourceIdsSchema.optional().catch(undefined),
});

const addCandidateProposalSchema = z.object({
  addCandidate: z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    explanation: z.string(),
  }),
  reason: z.string(),
});

const addCriterionProposalSchema = z.object({
  addCriterion: z.object({
    id: z.string().min(1),
    label: z.string().min(1),
    hardLine: z.boolean(),
  }),
  reason: z.string(),
});

export const tableProposalSchema = z.union([
  addCandidateProposalSchema,
  addCriterionProposalSchema,
  cellProposalSchema,
]);

const foundationSchema = z.object({
  title: z.string().trim().min(1),
  goal: z.string(),
  nodeTitle: z.string().min(1),
  card: cardSchema,
  table: z.object({
    candidates: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          explanation: z.string(),
        }),
      )
      .min(1),
    criteria: z
      .array(
        z.object({
          id: z.string().min(1),
          label: z.string().min(1),
          hardLine: z.boolean(),
        }),
      )
      .min(1),
    cells: z.array(
      z.object({
        candidateId: z.string().min(1),
        criterionId: z.string().min(1),
        summary: z.string(),
        status: statusSchema,
      }),
    ),
  }),
});

const findingsSchema = z
  .array(
    z.object({
      text: z.string().trim().min(1).max(320),
      sourceIds: sourceIdsSchema.min(1),
    }),
  )
  .max(4);

const optionRecommendation = z.object({ optionId: z.string().trim().min(1).max(100) });
const stepRecommendation = z.object({ stepId: z.string().min(1).max(100), answer: z.string().trim().min(1).max(600) });
const batchRecommendation = z.union([
  stepRecommendation,
  optionRecommendation.extend({ stepId: z.string().min(1).max(100) }),
]);

export const stageGuideSchema = z.object({
  current: z.string().trim().min(2).max(36),
  next: z.string().trim().min(2).max(90),
}).optional().catch(undefined);

export const modelOutputSchema = z.object({
  copilot: z.object({
    text: z.string().min(1),
    sourceIds: z.array(z.string().min(1).max(100)).max(48).optional().catch(undefined),
  }),
  nodeTitle: z.string().optional(),
  nextStageTitle: optionalText,
  stageGuide: stageGuideSchema,
  wrapUp: wrapUpSchema.nullable().optional(),
  card: cardSchema.nullable().optional(),
  recommendation: z.union([optionRecommendation, stepRecommendation]).nullable().optional().catch(undefined),
  recommendations: z.array(batchRecommendation).max(3).optional().catch(undefined),
  // 提议逐条清洗，一条不合格只丢这一条，所以这里只要求是数组。
  tableProposals: z.array(z.unknown()).optional(),
  foundation: foundationSchema.nullable().optional(),
  widgetBrief: z.string().max(160).nullable().optional(),
  evidenceProposal: evidenceProposalSchema.nullable().optional(),
  findings: findingsSchema.optional().catch(undefined),
});

export const coldOutputSchema = modelOutputSchema.pick({ copilot: true, foundation: true }).extend({
  foundation: foundationSchema.omit({ card: true, nodeTitle: true }).extend({
    personalSummary: z.string().trim().max(120).catch(""),
    firstFact: z.object({
      focus: z.string().trim().min(1).max(40),
      question: z.string().trim().min(4).max(120),
      explanation: z.string().trim().min(1).max(160),
    }).optional().catch(undefined),
    publicQuery: z.string().trim().max(48).catch(""),
  }).nullable().optional().catch(null),
});
export const adviceOutputSchema = modelOutputSchema.pick({
  copilot: true,
  recommendation: true,
  recommendations: true,
});
export const summaryOutputSchema = modelOutputSchema.pick({ wrapUp: true }).required().extend({ wrapUp: wrapUpSchema });
const timestamp = z.string().datetime({ offset: true }).optional().catch(undefined);
const stageAnswerSchema = z.object({
  answeredAt: timestamp,
  question: z.string().min(1),
  value: z.string().min(1),
  focus: z.string().optional(),
});

const contextSchema = z
  .object({
    candidateId: z.string(),
    criterionId: z.string(),
    candidateLabel: z.string().optional(),
    criterionLabel: z.string().optional(),
  })
  .nullable()
  .optional();

export const requestSchema = z.object({
  revision: z.string().min(1),
  personalMemory: z.string().max(contextLimit).optional(),
  trigger: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("chat"),
      text: z.string().min(1),
      context: contextSchema,
      openPanel: z.boolean().optional(),
      advice: z.boolean().optional(),
      adviceStepId: z.string().max(100).optional(),
    }),
    z.object({
      type: z.literal("memory-compare"),
      existing: z.array(z.string().max(240)).max(memoryLimit),
      candidates: z.array(z.string().max(240)).min(1).max(memoryLimit),
    }),
    z.object({
      type: z.literal("memory-edit"),
      instruction: z.string().trim().min(1).max(2000),
      entries: z
        .array(
          z.object({
            id: z.string().max(80),
            section: z.enum(memorySections),
            text: z.string().max(entryLimit),
            date: z.string().max(10).optional(),
          }),
        )
        .max(memoryLimit),
    }),
    z.object({
      type: z.literal("cloze-answer"),
      stepId: z.string(),
      question: z.string(),
      value: z.string().min(1),
    }),
    z.object({
      type: z.literal("choice-confirm"),
      choiceId: z.string().min(1),
      choiceLabel: z.string(),
      rationale: z.string().optional(),
      scope: z.enum(["checkpoint", "outcome"]).optional(),
    }),
    z.object({ type: z.literal("choice-answer"), ...stageAnswerSchema.shape }),
    z.object({ type: z.literal("fact-batch"), answers: z.array(stageAnswerSchema).min(1).max(3) }),
    z.object({ type: z.literal("research"), context: contextSchema }),
    z.object({ type: z.literal("cell-detail"), context: contextSchema.unwrap().unwrap() }),
    z.object({ type: z.literal("summary") }),
    z.object({ type: z.literal("tradeoff-canvas") }),
    z.object({
      type: z.literal("decision-canvas"),
      prepare: z.boolean().optional(),
      template: z.string().max(20).optional(),
      previous: z.string().max(20).optional(),
      priorTitle: z.string().max(180).optional(),
      refresh: z.boolean().optional(),
      auto: z.boolean().optional(),
      turn: z.string().max(200),
      question: z.string().trim().min(2).max(160).optional(),
      records: z
        .array(z.object({ id: z.string().max(120), text: z.string().max(600), title: z.string().max(200) }))
        .max(20)
        .optional(),
    }),
    z.object({ type: z.literal("guide-start"), initialPanel: z.boolean().optional() }),
    z.object({ type: z.literal("resume"), advanced: z.boolean().optional() }),
  ]),
  workspace: z.object({
    memoryContext: z.object({
      revision: z.number().int().nonnegative(),
      entries: z.array(z.object({
        section: z.enum(memorySections),
        text: z.string().trim().min(1).max(entryLimit),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        corrected: z.boolean().optional(),
        check: z.boolean().optional(),
      })).min(1).max(memoryLimit).refine((items) => JSON.stringify(items).length <= contextLimit),
    }).optional(),
    createdAt: timestamp,
    timeMentions: z.array(z.object({ expression: z.string().max(20), sentAt: timestamp })).max(12).optional().catch(undefined),
    title: z.string().optional(),
    goal: z.string().optional(),
    attachments: z
      .array(
        z.object({
          name: z.string().min(1).max(documentNameLimit),
          text: z.string().min(1).max(documentContextLimit),
          truncated: z.boolean(),
        }),
      )
      .max(2)
      .refine((items) => items.reduce((size, item) => size + item.text.length, 0) <= documentContextLimit)
      .optional(),
    formed: z.boolean().optional(),
    guided: z.boolean().optional(),
    background: z
      .object({
        status: z.enum(["ready", "empty", "unavailable"]).optional(),
        version: z.number().int().positive().optional(),
        queries: z.array(z.string().max(140)).max(24).optional(),
        findings: findingsSchema.optional(),
      })
      .optional(),
    nodeTitle: z.string().optional(),
    stageGuide: stageGuideSchema,
    coldStartTurns: z.number().int().min(0).optional(),
    decisionRounds: z.number().int().min(0).optional(),
    // 用户刚收起的开场草案长什么样：标题、第一阶段、第一题。
    draftDismissed: z.object({ title: looseText, stage: looseText, question: looseText }).optional().catch(undefined),
    decisionStage: z
      .object({
        id: z.string(),
        answers: z.array(stageAnswerSchema).max(4),
        factBatchSubmitted: z.boolean().optional(),
      })
      .optional(),
    nodes: z
      .array(
        z.object({
          id: z.string(),
          parentId: z.string().nullable().optional(),
          confirmedAt: timestamp,
          title: z.string(),
          choice: z.string().optional(),
          choiceId: z.string().optional(),
          scope: z.enum(["checkpoint", "outcome"]).optional(),
          rationale: z.string().optional(),
          answers: z.array(stageAnswerSchema).optional(),
          wrapUp: z
            .object({
              markdown: z.string().max(1800),
              reviewCondition: z.string().max(200).optional(),
              reviewDate: z.string().optional(),
              automatic: z.boolean().optional(),
            })
            .optional(),
        }),
      )
      .optional(),
    candidates: z.array(z.record(z.string(), z.any())).optional(),
    criteria: z.array(z.record(z.string(), z.any())).optional(),
    cells: z.array(z.record(z.string(), z.any())).optional(),
    sources: z.array(sourceSchema).max(48).optional(),
    card: z.any().nullable().optional(),
    chat: z.array(z.object({ who: z.string(), text: z.string(), sentAt: timestamp })).optional(),
  }),
});

const asText = (value) => (typeof value === "string" ? value : "");

// 逐条修补后校验。一条不合格只丢这一条，不拖累同一轮的话和卡。
export function sanitizeTableProposals(proposals) {
  const kept = [];
  const dropped = [];
  (Array.isArray(proposals) ? proposals : []).forEach((raw, index) => {
    const item = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null;
    const nested = (value) => Boolean(value) && typeof value === "object";
    const proposal = item && {
      ...item,
      reason: asText(item.reason),
      ...(nested(item.addCandidate) && {
        addCandidate: { ...item.addCandidate, explanation: asText(item.addCandidate.explanation) },
      }),
      ...(nested(item.addCriterion) && {
        addCriterion: { ...item.addCriterion, hardLine: item.addCriterion.hardLine === true },
      }),
    };
    const parsed = proposal ? tableProposalSchema.safeParse(proposal) : null;
    if (parsed?.success) kept.push(parsed.data);
    else {
      const issues = parsed?.error.issues || [{ path: [], message: "这一条不是对象" }];
      dropped.push({
        index,
        issues: issues.map(({ path, message }) => ({ path, message })),
        raw: JSON.stringify(raw)?.slice(0, 500),
      });
    }
  });
  // 新增方案和维度排在格子提议前，前端按顺序应用时才能找到它们。
  const rank = (proposal) => (proposal.addCandidate || proposal.addCriterion ? 0 : 1);
  return { proposals: kept.sort((left, right) => rank(left) - rank(right)), dropped };
}

const wrapUpLimit = 1800;
const stageTitleLimit = 40;
const foundationTitleLimit = 8;

// 超出上限时保留完整的行，不因为模型多写几句就整份作废。
function clipMarkdown(markdown) {
  if (markdown.length <= wrapUpLimit) return markdown;
  const lines = [];
  let length = 0;
  for (const line of markdown.split("\n")) {
    if (length + line.length + 1 > wrapUpLimit) break;
    lines.push(line);
    length += line.length + 1;
  }
  return lines.join("\n").trim() || markdown.slice(0, wrapUpLimit);
}

export function finalizeOutput(parsed, revision, { onDrop } = {}) {
  const { proposals, dropped } = sanitizeTableProposals(parsed.tableProposals);
  if (onDrop) dropped.forEach(onDrop);
  const stageTitle = parsed.nextStageTitle || "";
  return {
    revision: String(revision),
    copilot: {
      text: parsed.copilot.text,
    },
    nodeTitle: parsed.nodeTitle || "",
    ...(parsed.stageGuide && { stageGuide: parsed.stageGuide }),
    ...(stageTitle && { nextStageTitle: stageTitle.slice(0, stageTitleLimit) }),
    ...(parsed.wrapUp && { wrapUp: { ...parsed.wrapUp, markdown: clipMarkdown(parsed.wrapUp.markdown) } }),
    card: parsed.card ?? null,
    ...(parsed.recommendation && { recommendation: parsed.recommendation }),
    ...(parsed.recommendations?.length && { recommendations: parsed.recommendations }),
    tableProposals: proposals,
    foundation: parsed.foundation
      ? { ...parsed.foundation, title: parsed.foundation.title.slice(0, foundationTitleLimit) }
      : null,
  };
}
