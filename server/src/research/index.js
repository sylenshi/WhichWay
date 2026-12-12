import { createHash } from "node:crypto";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";

const baseUrl = "https://developer.zhihu.com";
const zhihuHost = /(^|\.)zhihu\.com$/i;
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
const querySchema = z.string().trim().min(2).max(100);
const hostSchema = z
  .string()
  .trim()
  .max(253)
  .regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i);
// 条数按知乎接口上限：站内搜索最多 10，全网搜索最多 20，同一问题的回答取一页 20。
const searchCount = { zhihu: 10, global: 20, answers: 20, recommendations: 10 };
const lookupBudget = 8;
const errorMessage = {
  unconfigured: "知乎检索尚未配置。",
  unauthorized: "知乎接口鉴权或授权失败。",
  limited: "知乎接口触发频率限制或额度已用完。",
  timeout: "知乎接口响应超时。",
  unavailable: "知乎接口暂时无法返回资料。",
  invalid_question: "请提供一个知乎问题链接或一个明确的主题。",
  budget: "本轮知乎查询次数已用完。",
};

function plainText(value, max) {
  return typeof value === "string"
    ? value
        .replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
}

function publicUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function questionUrl(value) {
  const url = publicUrl(value);
  const path = url?.pathname.match(/^\/question\/(\d+)(?:\/answer\/\d+)?\/?$/);
  return path && ["zhihu.com", "www.zhihu.com"].includes(url.hostname)
    ? `https://www.zhihu.com/question/${path[1]}`
    : null;
}

function clampCount(value, max, fallback) {
  const count = Number(value);
  if (!Number.isInteger(count)) return fallback;
  return Math.min(max, Math.max(1, count));
}

function rankQuestions(candidates, topic) {
  const keywords = [
    ...new Set(
      Array.from(segmenter.segment(topic.toLowerCase()), ({ segment, isWordLike }) =>
        isWordLike && segment.length > 1 ? segment : "",
      ).filter(Boolean),
    ),
  ];
  const score = (title) =>
    keywords.reduce((sum, word) => sum + (title.toLowerCase().includes(word) ? word.length : 0), 0);
  return candidates.sort((a, b) => score(b.title) - score(a.title));
}

function sourceFrom(item, retrievedAt, question, index) {
  const link = publicUrl(item?.Url);
  const text = plainText(question ? item?.Summary : item?.ContentText, 900);
  if (!link || link.href.length > 2_048 || !text) return null;
  const canonical = new URL(link);
  canonical.hash = "";
  for (const key of [...canonical.searchParams.keys()]) {
    if (/^utm_/i.test(key)) canonical.searchParams.delete(key);
  }
  const timestamp = Number(item.EditTime);
  const date =
    Number.isFinite(timestamp) && timestamp > 0 && timestamp < 10_000_000_000
      ? new Date(timestamp * 1000).toISOString().slice(0, 10)
      : undefined;
  return {
    id: `source-${createHash("sha256").update(canonical.href).digest("hex").slice(0, 16)}`,
    title: plainText(item.Title, 160) || (question ? `${question.title} · 回答 ${index + 1}` : link.hostname),
    kind: question ? "知乎回答" : zhihuHost.test(link.hostname) ? "知乎站内" : "公开网页",
    url: link.href,
    text,
    ...(date && { date }),
    ...(item.AuthorName && { author: plainText(item.AuthorName, 80) }),
    retrievedAt,
  };
}

export function createResearch({ secret, signal, onProgress, onTool, fetcher = fetch }) {
  const lookups = new Map();
  const sources = new Map();
  const responses = [];
  const retrievedAt = new Date().toISOString();

  async function request(path, params) {
    if (!secret) return { error: "unconfigured" };
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    if (lookups.has(url.href)) return lookups.get(url.href);
    if (lookups.size >= lookupBudget) return { error: "budget" };
    const timeout = AbortSignal.timeout(8_000);
    const job = (async () => {
      try {
        const res = await fetcher(url, {
          headers: {
            Authorization: `Bearer ${secret}`,
            "X-Request-Timestamp": String(Math.floor(Date.now() / 1000)),
            "Content-Type": "application/json",
          },
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        const payload = await res.json().catch(() => null);
        if (res.status === 401 || res.status === 403 || payload?.Code === 20001) return { error: "unauthorized" };
        if (res.status === 429 || [30001, 30002].includes(payload?.Code)) return { error: "limited" };
        if (!res.ok || payload?.Code !== 0 || !Array.isArray(payload.Data?.Items)) return { error: "unavailable" };
        return { items: payload.Data.Items };
      } catch {
        return { error: timeout.aborted ? "timeout" : "unavailable" };
      }
    })();
    lookups.set(url.href, job);
    return job;
  }

  function readSources(items, question) {
    const found = new Map();
    for (const [index, item] of items.entries()) {
      const source = sourceFrom(item, retrievedAt, question, index);
      if (!source) continue;
      const saved = sources.get(source.id) || source;
      sources.set(saved.id, saved);
      found.set(saved.id, saved);
    }
    return [...found.values()];
  }

  function tool(id, description, inputSchema, run) {
    return createTool({
      id,
      description,
      inputSchema,
      execute: async (input) => {
        const started = Date.now();
        onProgress?.("researching");
        const { error, ...data } = await run(input);
        const result = error
          ? { status: error, message: errorMessage[error], ...data }
          : { status: data.sources?.length ? "ok" : "empty", ...data };
        responses.push({ tool: id, ...result });
        onTool?.({
          tool: id,
          outcome: result.status,
          count: data.sources?.length || 0,
          durationMs: Date.now() - started,
        });
        return result;
      },
    });
  }

  const tools = {
    zhihu_search: tool(
      "zhihu_search",
      "搜索知乎站内的公开文章、问答和亲历经验。query 只传公开关键词。count 为返回条数，最大 10；不传则用 10。",
      z.object({
        query: querySchema,
        count: z.number().int().min(1).max(searchCount.zhihu).optional(),
      }),
      async ({ query, count }) => {
        const limit = clampCount(count, searchCount.zhihu, searchCount.zhihu);
        const result = await request("/api/v1/content/zhihu_search", { Query: query, Count: limit });
        return result.error ? result : { sources: readSources(result.items.slice(0, limit)) };
      },
    ),
    global_search: tool(
      "global_search",
      "搜索公开网页查找发布方的规则、公告或招聘要求。可传官方域名 host 限定结果，引用时核对实际发布方。query 只传公开关键词。count 为返回条数，最大 20；不传则用 20。",
      z.object({
        query: querySchema,
        host: hostSchema.optional(),
        count: z.number().int().min(1).max(searchCount.global).optional(),
      }),
      async ({ query, host, count }) => {
        const limit = clampCount(count, searchCount.global, searchCount.global);
        const result = await request("/api/v1/content/global_search", {
          Query: query,
          Count: limit,
          ...(host && { Filter: `host=="${host.toLowerCase()}"` }),
        });
        return result.error ? result : { sources: readSources(result.items.slice(0, limit)) };
      },
    ),
    explore_zhihu_question: tool(
      "explore_zhihu_question",
      "围绕同一个知乎问题比较不同回答。提供公开主题 topic（用短词突出核心争议）或已有的知乎问题链接 questionUrl，二选一。count 为回答条数，最大 20；不传则用 20。返回问题、回答摘要与各自链接。",
      z.object({
        topic: querySchema.optional(),
        questionUrl: z.string().trim().min(1).max(500).optional(),
        count: z.number().int().min(1).max(searchCount.answers).optional(),
      }),
      async ({ topic, questionUrl: inputUrl, count }) => {
        if (Boolean(topic) === Boolean(inputUrl)) return { error: "invalid_question" };
        const answerLimit = clampCount(count, searchCount.answers, searchCount.answers);
        let candidates = [];
        let question = null;
        if (topic) {
          const result = await request("/api/v1/user/question_recommendations", {
            Query: topic,
            Count: searchCount.recommendations,
          });
          if (result.error) return result;
          const recommended = result.items.slice(0, searchCount.recommendations).flatMap((item) => {
            const url = questionUrl(item?.Url);
            const title = plainText(item?.Title, 140);
            return url && title ? [{ title, url }] : [];
          });
          candidates = rankQuestions(recommended, topic);
          question = candidates[0];
          if (!question) return { candidates, sources: [] };
        } else {
          const url = questionUrl(inputUrl);
          if (!url) return { error: "invalid_question" };
          question = { title: "知乎问题", url };
        }
        const result = await request("/api/v1/content/question_answers", {
          QuestionUrl: question.url,
          Limit: answerLimit,
        });
        const details = { candidates, question };
        return result.error
          ? { ...details, error: result.error }
          : {
              ...details,
              sources: readSources(result.items.slice(0, answerLimit), question),
            };
      },
    ),
  };

  return { tools, responses, sources };
}

export function executeResearchPlan(research, queries) {
  return Promise.all(
    queries.map(({ tool, query, count }) => {
      const input = { ...(count && { count }) };
      return tool === "explore_zhihu_question"
        ? research.tools.explore_zhihu_question.execute({ topic: query, ...input })
        : research.tools[tool].execute({ query, ...input });
    }),
  );
}
