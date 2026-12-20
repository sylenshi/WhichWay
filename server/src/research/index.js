import { publicQuery } from "../model/privacy.js";
import { createHash } from "node:crypto";
import { createTool } from "@mastra/core/tools";
import { z } from "zod";

import { createRefiner, modelSource } from "./refine.js";
import { providers, searchWeb } from "./providers.js";

export function hasSearch(env) {
  return Boolean(env.zhihuAccessSecret || Object.keys(providers).some((name) => env.searchKeys?.[name]));
}

function siteKind(host) {
  if (zhihuHost.test(host)) return "知乎";
  if (/(^|\.)tieba\.baidu\.com$/.test(host)) return "百度贴吧";
  if (host === "mp.weixin.qq.com") return "微信公众号";
  if (/(^|\.)xiaohongshu\.com$/.test(host)) return "小红书";
  if (/(^|\.)bilibili\.com$/.test(host)) return "哔哩哔哩";
  return "公开网页";
}

const baseUrl = "https://developer.zhihu.com";
const zhihuHost = /(^|\.)zhihu\.com$/i;
const segmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
const querySchema = z.string().trim().min(2).max(100);
const hostSchema = z
  .string()
  .trim()
  .max(253)
  .regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i);
// 条数按公开检索上限：站内搜索最多 10，全网搜索最多 20，同一问题的回答取一页 20。
const searchCount = { zhihu: 10, global: 20, answers: 20, recommendations: 10 };
const lookupBudget = 8;
const errorMessage = {
  unconfigured: "公开检索尚未配置。",
  unauthorized: "公开检索鉴权或授权失败。",
  limited: "公开检索触发频率限制或额度已用完。",
  timeout: "公开检索响应超时。",
  unavailable: "公开检索暂时无法返回资料。",
  invalid_question: "请提供一个知乎问题链接或一个明确的主题。",
  budget: "本轮查询次数已用完。",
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
      : String(item.date || "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return {
    id: `source-${createHash("sha256").update(canonical.href).digest("hex").slice(0, 16)}`,
    title: plainText(item.Title, 160) || (question ? `${question.title} · 回答 ${index + 1}` : link.hostname),
    kind: question ? "知乎回答" : siteKind(link.hostname),
    url: link.href,
    text,
    ...(date && date !== "1970-01-01" && { date }),
    ...(item.AuthorName && { author: plainText(item.AuthorName, 80) }),
    retrievedAt,
  };
}

export function createResearch({ env, secret, keys = {}, signal, onProgress, onTool, fetcher = fetch }) {
  const refine = env ? createRefiner({ env, signal, onTool }) : null;
  const plannedTools = {};
  const lookups = new Map();
  const failed = new Map();
  const sources = new Map();
  const responses = [];
  const retrievedAt = new Date().toISOString();

  // Share in-flight work and stop sending new queries to a failed provider for this round.
  function once(provider, id, run) {
    if (lookups.has(id)) return lookups.get(id);
    if (failed.has(provider)) return { error: failed.get(provider) };
    if (lookups.size >= lookupBudget) return { error: "budget" };
    const started = Date.now();
    const job = run().then((result) => {
      if (result.error) failed.set(provider, result.error);
      const count = result.items?.length || 0;
      onTool?.({
        tool: "provider",
        provider,
        outcome: result.error || (count ? "ok" : "empty"),
        count,
        durationMs: Date.now() - started,
      });
      return result;
    });
    lookups.set(id, job);
    return job;
  }

  async function request(path, params) {
    if (!secret) return { error: "unconfigured" };
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return once("zhihu", url.href, async () => {
      const timeout = AbortSignal.timeout(8_000);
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
    });
  }

  function lookup(name, input) {
    const { query, count, host } = input;
    if (name === "zhihu")
      return request("/api/v1/content/global_search", {
        Query: query,
        Count: count,
        ...(host && { Filter: 'host=="' + host + '"' }),
      });
    const id = JSON.stringify([name, query, count, host]);
    return once(name, id, () => {
      const timeout = AbortSignal.timeout(8000);
      return searchWeb(name, keys[name], input, fetcher, signal ? AbortSignal.any([signal, timeout]) : timeout);
    });
  }

  async function web({ query, host, count }) {
    const limit = clampCount(count, searchCount.global, searchCount.global);
    host = host?.toLowerCase();
    const order = /政策|政府|法规|论文|学术|新闻/.test(query)
      ? ["yuanbao", "zhipu", "doubao", "zhihu"]
      : ["doubao", "zhipu", "yuanbao", "zhihu"];
    const available = order.filter((name) => (name === "zhihu" ? secret : keys[name]));
    if (!available.length) return { error: "unconfigured" };
    const ranked = new Map();
    let answered = false;
    let error;
    // 每次先查两个渠道。按各自的排名融合，避免慢接口改变引用顺序。
    while (available.length && !ranked.size && !signal?.aborted) {
      const batch = available.splice(0, 2);
      const results = await Promise.all(batch.map((name) => lookup(name, { query, count: limit, host })));
      for (const result of results) {
        if (result.error) {
          if (!error || result.error === "budget") error = result.error;
          continue;
        }
        answered = true;
        const seen = new Set();
        for (const [i, item] of result.items.slice(0, limit).entries()) {
          const source = sourceFrom(item, retrievedAt);
          if (!source || seen.has(source.id)) continue;
          const domain = new URL(source.url).hostname;
          if (host && domain !== host && !domain.endsWith("." + host)) continue;
          seen.add(source.id);
          const entry = ranked.get(source.id) || { source, score: 0 };
          entry.score += 1 / (61 + i);
          if (source.text.length > entry.source.text.length) entry.source = source;
          ranked.set(source.id, entry);
        }
      }
    }
    if (!ranked.size && error) {
      if (!answered || error === "budget") return { error };
      return { sources: [], partial: true, message: "部分渠道未能完成检索，其余渠道未找到匹配资料。" };
    }
    const sorted = [...ranked.values()].sort((a, b) => b.score - a.score);
    return { sources: sorted.slice(0, limit).map((entry) => entry.source) };
  }

  function readSources(items, question) {
    return items.map((item, index) => sourceFrom(item, retrievedAt, question, index)).filter(Boolean);
  }

  function saveSources(items) {
    const found = new Map();
    for (const source of items) {
      if (!source) continue;
      const saved = sources.get(source.id) || source;
      sources.set(saved.id, saved);
      found.set(saved.id, saved);
    }
    return [...found.values()];
  }

  function tool(id, description, inputSchema, run) {
    async function execute(input, planned) {
      if (!publicQuery(input.query || input.topic) || !publicQuery(input.host))
        return { status: "skipped", message: "请改用不含个人信息的公开关键词。", sources: [] };
      const started = Date.now();
      onProgress?.("researching");
      const { error, ...data } = await run(input);
      if (!planned && data.sources) {
        const found = refine ? await refine(data.sources, [input.query || input.topic || "同题回答"]) : data.sources;
        data.sources = saveSources(found).map((source) => modelSource(source, 900));
      }
      const result = error
        ? { status: error, message: errorMessage[error], ...data }
        : { status: data.sources?.length ? "ok" : "empty", ...data };
      if (!planned) responses.push({ tool: id, ...result });
      onTool?.({
        tool: id,
        outcome: result.status,
        ...(result.partial && { partial: true }),
        count: data.sources?.length || 0,
        durationMs: Date.now() - started,
      });
      return result;
    }
    plannedTools[id] = (input) => execute(input, true);
    return createTool({ id, description, inputSchema, execute: (input) => execute(input, false) });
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
        if (result.error && hasSearch({ searchKeys: keys })) return web({ query, count: limit, host: "zhihu.com" });
        return result.error ? result : { sources: readSources(result.items.slice(0, limit)) };
      },
    ),
    global_search: tool(
      "global_search",
      "跨网站检索原始公告、招聘要求、公开数据或社区经验。可传官方域名 host 限定结果，引用时核对实际发布方。query 只传公开关键词。count 为返回条数，最大 20；不传则用 20。",
      z.object({
        query: querySchema,
        host: hostSchema.optional(),
        count: z.number().int().min(1).max(searchCount.global).optional(),
      }),
      web,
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
          if (result.error && hasSearch({ searchKeys: keys })) {
            const fallback = await web({ query: topic, host: "zhihu.com", count: answerLimit });
            return { ...fallback, message: "已改用站内搜索，未展开同一问题的回答。" };
          }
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

  // 等全部查询完成，按计划顺序合并，避免接口响应先后影响精排和读取预算。
  async function executePlan(queries) {
    queries = queries.filter(({ query, host }) => publicQuery(query) && publicQuery(host));
    let finished = 0;
    const results = await Promise.all(
      queries.map(async ({ tool, query, count, host }) => {
        const input = { ...(host && tool === "global_search" && { host }), ...(count && { count }) };
        const result = await (tool === "explore_zhihu_question"
          ? plannedTools.explore_zhihu_question({ topic: query, ...input })
          : plannedTools[tool]({ query, ...input }));
        finished += 1;
        onProgress?.("researching", { label: "查询进度", text: `已完成 ${finished} / ${queries.length} 项查询` });
        return result;
      }),
    );

    const unique = new Map();
    for (const result of results) {
      for (const source of result.sources || []) {
        if (!unique.has(source.id) || unique.get(source.id).text.length < source.text.length)
          unique.set(source.id, source);
      }
    }
    const items = [...unique.values()];
    if (refine && items.length) onProgress?.("research-filtering", { label: "待筛选", text: `${items.length} 条公开资料` });
    const ranked = refine
      ? await refine(
          items,
          queries.map((q) => q.query),
        )
      : items;
    saveSources(ranked);
    for (const result of results) {
      if (!result.sources) continue;
      const ids = new Set(result.sources.map((s) => s.id));
      result.sources = ranked.filter((s) => ids.has(s.id));
      if (!result.sources.length) result.status = "empty";
    }
    results.forEach((result, i) => responses.push({ tool: queries[i].tool, ...result }));
    return results;
  }
  return {
    tools, responses, sources, executePlan,
    get exhausted() {
      return lookups.size >= lookupBudget ||
        (!(secret && !failed.has("zhihu")) && !Object.keys(providers).some((name) => keys[name] && !failed.has(name)));
    },
  };
}

export function executeResearchPlan(research, queries) {
  return research.executePlan(queries);
}
