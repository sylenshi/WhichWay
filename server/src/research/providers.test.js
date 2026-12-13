import test from "node:test";
import assert from "node:assert/strict";
import { createResearch, executeResearchPlan, hasSearch } from "./index.js";

const url = "https://tieba.baidu.com/p/42";
const article = { Title: "面经", Url: url, Summary: "一轮面试", PublishTime: "2026-01-01T12:01:01" };
const doubao = (...rows) => Response.json({ Result: { WebResults: rows } });
const yuanbao = (...rows) => Response.json({ Response: { Pages: ["bad", ...rows.map((row) => JSON.stringify(row))] } });

test("合并不同引擎的同一贴吧原文，按原网站归因且复用查询", async () => {
  const calls = [];
  const keys = { doubao: "key-a", yuanbao: "key-b" };
  assert.ok(hasSearch({ searchKeys: keys }));
  const research = createResearch({
    keys,
    fetcher: async (endpoint, options) => {
      calls.push([endpoint.hostname, options.headers.Authorization, JSON.parse(options.body)]);
      if (endpoint.hostname === "open.feedcoopapi.com")
        return doubao({ ...article, Url: "https://other.example/" }, article);
      return yuanbao({ title: "面经", url: url + "?utm_medium=test", passage: "面试" });
    },
  });
  const entry = { tool: "global_search", query: "面试经历", host: "tieba.baidu.com", count: 5 };
  const [result] = await executeResearchPlan(research, [entry, entry]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1], "Bearer key-a");
  assert.equal(calls[0][2].Filter.Sites, entry.host);
  assert.equal(calls[1][1], "Bearer key-b");
  assert.equal(calls[1][2].Cnt, 10);
  assert.equal(calls[1][2].Site, entry.host);
  assert.equal(research.sources.size, 1);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].kind, "百度贴吧");
  assert.equal(result.sources[0].date, "2026-01-01");
  assert.equal(result.sources[0].url, url);
  assert.doesNotMatch(JSON.stringify(result), /key-|doubao|yuanbao|豆包|元宝|provider/i);
});

test("智谱独立配置可用，握手、会话头、SSE 和嵌套 JSON 均可处理", async () => {
  const calls = [];
  const research = createResearch({
    keys: { zhipu: "key" },
    fetcher: async (endpoint, options) => {
      const body = JSON.parse(options.body);
      calls.push({ endpoint, body, headers: options.headers });
      if (body.id === 1) return Response.json({}, { headers: { "Mcp-Session-Id": "session" } });
      if (!body.id) return new Response(null, { status: 202 });
      const text = JSON.stringify(JSON.stringify([{ title: "面经", link: url, content: "经验" }]));
      return new Response(
        "event: message\ndata: " + JSON.stringify({ id: 2, result: { content: [{ text }] } }) + "\n\n",
      );
    },
  });
  const result = await research.tools.global_search.execute({ query: "面试经历" });
  assert.equal(result.sources[0].kind, "百度贴吧");
  assert.deepEqual(
    calls.map((c) => c.body.method),
    ["initialize", "notifications/initialized", "tools/call"],
  );
  assert.equal(calls[1].headers["Mcp-Session-Id"], "session");
  assert.equal(calls[2].headers["MCP-Protocol-Version"], "2024-11-05");
  assert.equal(calls[2].body.params.name, "web_search_prime");
});

test("主渠道业务错误时切换到备用渠道，不透出接口错误详情", async () => {
  const calls = [];
  const research = createResearch({
    secret: "test",
    keys: { doubao: "a", yuanbao: "b" },
    fetcher: async (endpoint) => {
      calls.push(endpoint.hostname);
      if (endpoint.hostname === "open.feedcoopapi.com")
        return Response.json({ ResponseMetadata: { Error: { Code: "invalid_api_key" } } });
      if (endpoint.hostname === "api.wsa.cloud.tencent.com")
        return Response.json({ Response: { Error: { Code: "RequestLimitExceeded" } } });
      return Response.json({ Code: 0, Data: { Items: [{ Url: url, ContentText: "内容" }] } });
    },
  });
  const result = await research.tools.global_search.execute({ query: "政策" });
  assert.equal(calls.length, 3);
  assert.equal(calls[0], "api.wsa.cloud.tencent.com");
  assert.equal(result.status, "ok");
  assert.equal(result.sources[0].kind, "百度贴吧");
});

test("单个服务中断时保留有效资料，未配置时不请求", async () => {
  assert.equal(hasSearch({}), false);
  const research = createResearch({
    keys: { doubao: "a", yuanbao: "b" },
    fetcher: async (endpoint) => {
      if (endpoint.hostname === "open.feedcoopapi.com") throw new Error("offline");
      return yuanbao({ url, passage: "工作体验" });
    },
  });
  const result = await research.tools.global_search.execute({ query: "工作体验" });
  assert.equal(result.sources[0].text, "工作体验");
  assert.equal(result.status, "ok");
});
