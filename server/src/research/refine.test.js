import assert from "node:assert/strict";
import test from "node:test";
import { resolveEnv, modelFor } from "../model/env.js";
import { modelProviderOptions } from "../model/model-json.js";
import { createResearch, executeResearchPlan } from "./index.js";
import { readWeb } from "./providers.js";
import { createRefiner, modelSource } from "./refine.js";

const config = {
  WHICHWAY_AI_BASE_URL: "https://standard.example/v1/chat/completions/",
  WHICHWAY_AI_API_KEY: "standard-key",
  WHICHWAY_AI_MODEL: "standard",
  WHICHWAY_AI_LIGHT_BASE_URL: "https://light.example/v1",
  WHICHWAY_AI_LIGHT_API_KEY: "light-key",
  WHICHWAY_AI_LIGHT_MODEL: "fast",
  WHICHWAY_AI_LIGHT_REASONING_EFFORT: "off",
  WHICHWAY_AI_STRONG_MODEL: "deep",
};
const env = modelFor(resolveEnv(config), "strong");
const source = (id, text = "查询结果" + id) => ({ id, url: "https://example.org/" + id, text });
const row = (id, grade = "A", copy) => id + grade + "4" + (copy ? "=" + copy : "");
function mockModel(t, rows) {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, headers: options.headers, body });
    return Response.json({ choices: [{ message: { content: JSON.stringify({ rows }) } }] });
  });
  return calls;
}

test("模型三档独立，旧配置可用，切换服务不复用其他服务的密钥", () => {
  assert.equal(env.model, "deep");
  assert.deepEqual(modelProviderOptions(env), { custom: { reasoningEffort: "high" } });
  assert.equal(modelFor(env, "standard").chatURL, "https://standard.example/v1/chat/completions");
  assert.equal(modelFor(env, "standard").model, "standard");
  assert.equal(modelFor(resolveEnv({ WHICHWAY_AI_MODEL: "legacy" }), "light").model, "legacy");
  assert.throws(() => resolveEnv({ ...config, WHICHWAY_AI_LIGHT_API_KEY: "" }), /LIGHT_API_KEY/);
  assert.equal(resolveEnv(config, { WHICHWAY_AI_MODEL: "override" }).model, "override");
});

test("计划并行查询后只调用一次轻量档，重复摘要合并，六条中最多剔除一条", async (t) => {
  const calls = mockModel(t, [row(1, "D"), row(2, "D"), row(3, "B"), row(4), row(5, "C"), row(6, "D")]);
  const progress = [];
  const research = createResearch({
    onProgress: (stage, detail) => { if (detail) progress.push([stage, detail.text]); },
    env,
    secret: "test",
    fetcher: async (url) => {
      const ids = url.searchParams.get("Query") === "实习要求" ? [1, 2, 3] : [4, 5, 6, 7];
      return Response.json({
        Code: 0,
        Data: {
          Items: ids.map((i) => ({
            Url: source(i).url,
            ContentText: [1, 7].includes(i) ? "内容完全一致".repeat(30) : "实习经历" + i,
          })),
        },
      });
    },
  });
  await executeResearchPlan(
    research,
    ["实习要求", "实习体验"].map((query) => ({ query, tool: "zhihu_search" })),
  );
  assert.deepEqual(progress, [
    ["researching", "已完成 1 / 2 项查询"],
    ["researching", "已完成 2 / 2 项查询"],
    ["research-filtering", "7 条公开资料"],
  ]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://light.example/v1/chat/completions");
  assert.equal(calls[0].headers.Authorization, "Bearer light-key");
  assert.equal(calls[0].body.model, "fast");
  assert.deepEqual(calls[0].body.thinking, { type: "disabled" });
  const saved = [...research.sources.values()];
  assert.deepEqual(
    saved.map((s) => s.url),
    [4, 3, 5, 1, 2].map((i) => source(i).url),
  );
  assert.equal(saved[0].sourceType, "个人亲历");
  assert.equal(modelSource(saved[3]).text.length, 60);
  assert.ok(research.responses.every((r) => r.sources.every((s) => research.sources.has(s.id))));
});

test("近似转载要求内容重合，金额变化和反方经历不合并，少于五条不删 D", async (t) => {
  mockModel(t, [row(1), row(2, "B", 1), row(3, "B", 1), row(4, "D", 1)]);
  const common = "硕士研究生招生公告相关说明".repeat(15);
  const items = [
    source(1, common + "收费1000元"),
    source(2, common + "收费1000元。"),
    source(3, common + "收费10000元"),
    source(4, "我不同意".repeat(40)),
  ];
  const result = await createRefiner({ env, keys: {} })(items, ["学费"]);
  assert.deepEqual(
    result.map((s) => s.id),
    [1, 3, 4],
  );
});

test("返回虚构或重复编号时整批回退，取消信号继续抛出", async (t) => {
  mockModel(t, [row(1), row(1), row(7)]);
  const items = [source(1), source(2), source(3)];
  assert.deepEqual(await createRefiner({ env, keys: {} })(items, ["工作"]), items);
  await assert.rejects(createRefiner({ env, keys: {}, signal: AbortSignal.abort() })(items, ["工作"]), {
    name: "AbortError",
  });
});

function reader(requests) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.id === 1) return Response.json({}, { headers: { "Mcp-Session-Id": "session" } });
    if (!body.id) return new Response(null, { status: 202 });
    requests.push({ url, ...body.params });
    const original = body.params.arguments.url;
    const page = {
      url: original.endsWith("/2") ? "https://wrong.example.org/" : original,
      content: "背景".repeat(700) + "学费每年一万元",
    };
    return Response.json({ result: { content: [{ text: JSON.stringify(JSON.stringify(page)) }] } });
  };
}

test("对话工具复用精排结果，每轮仅读三页，错链保留摘要，原文选取后段命中内容", async (t) => {
  const calls = mockModel(t, [row(1), row(2), row(3), row(4)]);
  const requests = [];
  const read = reader(requests);
  const research = createResearch({
    env,
    secret: "test",
    keys: { zhipu: "test" },
    fetcher: async (url, options) => {
      if (url.hostname === "developer.zhihu.com")
        return Response.json({
          Code: 0,
          Data: { Items: [1, 2, 3, 4].map((i) => ({ Url: source(i).url, ContentText: "学费摘要" + i })) },
        });
      return read(url, options);
    },
  });
  const lookup = () => research.tools.zhihu_search.execute({ query: "学费" });
  const [first, second] = await Promise.all([lookup(), lookup()]);
  assert.deepEqual(first.sources, second.sources);
  assert.equal(calls.length, 1);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url.pathname, "/api/mcp/web_reader/mcp");
  assert.equal(requests[0].name, "webReader");
  assert.match(first.sources[0].excerpt, /学费每年/);
  assert.ok(first.sources[0].excerpt.length <= 900);
  assert.equal(first.sources[1].excerpt, undefined);
  assert.equal(first.sources[1].text, "学费摘要2");
  assert.equal(first.sources[3].excerpt, undefined);
  for (const url of ["http://127.0.0.1", "http://[::1]", "https://example.org/?token=private", "http://localhost"]) {
    assert.equal(await readWeb("key", url, read), null);
  }
  assert.equal(requests.length, 3);
});

test("精排服务故障时保留原顺序和摘要，且不触发额外网页读取", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const events = [];
  const requests = [];
  const refine = createRefiner({
    env,
    keys: { zhipu: "test" },
    fetcher: reader(requests),
    onTool: (event) => events.push(event),
  });
  const items = [source(3), source(2), source(1)];
  assert.deepEqual(await refine(items, ["学费"]), items);
  assert.equal(events[0].outcome, "fallback");
  assert.equal(requests.length, 0);
});
