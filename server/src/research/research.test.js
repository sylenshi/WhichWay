import test from "node:test";
import assert from "node:assert/strict";
import { createResearch } from "./index.js";
import { finalizeResearch } from "../orchestration/index.js";

const ok = (items) => Response.json({ Code: 0, Data: { Items: items } });

test("topic exploration follows the recommended question and deduplicates repeat lookups", async () => {
  const requests = [];
  const research = createResearch({
    secret: "test-secret",
    fetcher: async (url, options) => {
      assert.equal(url.origin, "https://developer.zhihu.com");
      assert.equal(options.headers.Authorization, "Bearer test-secret");
      assert.match(options.headers["X-Request-Timestamp"], /^\d{10}$/);
      requests.push(url);
      if (url.pathname.endsWith("question_recommendations")) {
        return ok([
          { Title: "实习要做哪些准备？", Url: "https://www.zhihu.com/question/321" },
          { Title: "实习期间离职怎么办？", Url: "https://www.zhihu.com/question/123?utm_source=foo" },
        ]);
      }
      return ok([
        { Summary: "<em>带教</em>经验", Url: "https://www.zhihu.com/question/123/answer/456?utm_source=one" },
        { Summary: "同一条回答", Url: "https://www.zhihu.com/question/123/answer/456?utm_source=two" },
      ]);
    },
  });
  const tool = research.tools.explore_zhihu_question;
  const result = await tool.execute({ topic: "实习 离职" });
  assert.equal(result.status, "ok");
  assert.equal(requests[0].searchParams.get("Query"), "实习 离职");
  assert.equal(requests[0].searchParams.get("Count"), "10");
  assert.equal(requests[1].searchParams.get("QuestionUrl"), "https://www.zhihu.com/question/123");
  assert.equal(requests[1].searchParams.get("Limit"), "20");
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].text, "带教经验");
  assert.equal(result.sources[0].kind, "知乎回答");
  assert.equal(research.sources.size, 1);
  const direct = await tool.execute({ questionUrl: "https://www.zhihu.com/question/123/answer/456" });
  assert.equal(direct.sources[0].id, result.sources[0].id);
  assert.equal(requests.length, 2);
  assert.equal((await tool.execute({ questionUrl: "https://example.com/question/123" })).status, "invalid_question");
  assert.equal(requests.length, 2);
});

test("search distinguishes empty results, authentication failure and quota limits", async () => {
  const round = () => createResearch({
    secret: "test-secret",
    fetcher: async (url) => {
      if (url.searchParams.get("Query") === "无结果") return ok([]);
      if (url.pathname.endsWith("zhihu_search")) return Response.json({ Code: 20001 });
      return Response.json({ Code: 30001 });
    },
  });
  const research = round();
  assert.equal((await research.tools.zhihu_search.execute({ query: "无结果" })).status, "empty");
  assert.equal((await research.tools.zhihu_search.execute({ query: "面试经验" })).status, "unauthorized");
  assert.equal((await research.tools.global_search.execute({ query: "招聘公告" })).status, "unauthorized");
  assert.equal((await round().tools.global_search.execute({ query: "招聘公告" })).status, "limited");
  const missing = createResearch({ fetcher: () => assert.fail("unconfigured lookup must stay local") });
  assert.equal((await missing.tools.zhihu_search.execute({ query: "面试经验" })).status, "unconfigured");
});

test("知乎站内搜索失败后直接返回错误，不再自动回退全网搜索", async () => {
  const calls = [];
  const research = createResearch({
    secret: "test-secret",
    keys: { doubao: "test-a" },
    fetcher: async (url) => {
      calls.push(url.hostname);
      return Response.json({ Code: 20001 });
    },
  });
  const result = await research.tools.zhihu_search.execute({ query: "面试经验" });
  assert.equal(result.status, "unauthorized");
  assert.deepEqual(calls, ["developer.zhihu.com"]);
});

test("同轮不重试限流渠道，其他渠道仍能返回，下一轮恢复尝试", async () => {
  const events = [];
  let attempts = 0;
  const round = () => createResearch({
    keys: { doubao: "test", stepfun: "test" },
    onTool: (event) => events.push(event),
    fetcher: async (url) => {
      if (url.hostname === "api.stepfun.com") {
        attempts++;
        return new Response(null, { status: 429 });
      }
      return Response.json({ Result: { WebResults: [{ Url: "https://example.com/a", Summary: "公开资料" }] } });
    },
  }).tools.global_search;
  const search = round();
  for (const query of ["实习", "校招", "实习"]) assert.equal((await search.execute({ query })).status, "ok");
  assert.equal(attempts, 1);
  assert.deepEqual(events.filter(e => e.provider === "stepfun").map(e => e.outcome), ["limited"]);
  assert.equal(events.filter(e => e.provider === "doubao").length, 2);
  await round().execute({ query: "实习" });
  assert.equal(attempts, 2);
});

test("一个渠道失败且其他渠道无匹配时，标记部分检索为空", async () => {
  const events = [];
  const search = createResearch({
    keys: { doubao: "test", stepfun: "test", yuanbao: "test" },
    secret: "test",
    onTool: (event) => events.push(event),
    fetcher: async (url) => {
      if (url.hostname === "api.stepfun.com") return new Response(null, { status: 503 });
      if (url.hostname === "developer.zhihu.com") return ok([]);
      if (url.hostname === "api.wsa.cloud.tencent.com") return Response.json({ Response: { Pages: [] } });
      return Response.json({ Result: { WebResults: [] } });
    },
  }).tools.global_search;
  const result = await search.execute({ query: "招生目录" });
  assert.equal(result.status, "empty");
  assert.equal(result.partial, true);
  assert.equal(events.filter(e => e.provider && e.outcome === "empty").length, 3);
});

test("search asks for the api maximum and clamps a smaller count", async () => {
  const seen = [];
  const research = createResearch({
    secret: "test-secret",
    fetcher: async (url) => {
      seen.push(`${url.pathname} ${url.searchParams.get("Count")}`);
      const n = seen.length;
      return ok([{ Title: "资料", ContentText: `摘要${n}`, Url: `https://example.com/${n}` }]);
    },
  });
  assert.equal((await research.tools.zhihu_search.execute({ query: "实习薪资" })).status, "ok");
  assert.equal((await research.tools.zhihu_search.execute({ query: "实习竞争", count: 3 })).sources.length, 1);
  assert.equal((await research.tools.global_search.execute({ query: "产品实习招聘" })).status, "ok");
  assert.deepEqual(seen, [
    "/api/v1/content/zhihu_search 10",
    "/api/v1/content/zhihu_search 3",
    "/api/v1/content/global_search 20",
  ]);
});

test("one research round can run several distinct searches before the lookup budget", async () => {
  let calls = 0;
  const research = createResearch({
    secret: "test-secret",
    fetcher: async () => {
      calls += 1;
      return ok([{ Title: "资料", ContentText: `摘要${calls}`, Url: `https://example.com/budget-${calls}` }]);
    },
  });
  for (let i = 0; i < 8; i += 1) {
    assert.equal(research.exhausted, false);
    assert.equal((await research.tools.global_search.execute({ query: `角度${i}行情` })).status, "ok");
  }
  assert.equal(research.exhausted, true);
  assert.equal((await research.tools.global_search.execute({ query: "超出预算" })).status, "budget");
  assert.equal(calls, 8);
});

test("research only attaches fetched sources to the requested cell and awaits confirmation", () => {
  const request = {
    trigger: { type: "research", context: { candidateId: "a", criterionId: "x" } },
    workspace: { formed: true, candidates: [{ id: "a" }, { id: "b" }], criteria: [{ id: "x" }] },
  };
  const actual = { id: "source-real", url: "https://example.com/real" };
  const consulted = { id: "source-consulted", url: "https://example.com/consulted" };
  const research = {
    responses: [{ status: "ok" }],
    sources: new Map([
      [actual.id, actual],
      [consulted.id, consulted],
    ]),
  };
  const base = { copilot: { text: "找到了相关依据" }, tableProposals: [{ summary: "自动改表" }] };
  const parsed = {
    copilot: { sourceIds: ["source-invented", actual.id, actual.id] },
    evidenceProposal: {
      candidateId: "a",
      criterionId: "x",
      summary: "招聘要求",
      sourceIds: ["source-invented", actual.id],
    },
  };
  const accepted = finalizeResearch(base, parsed, request, research);
  assert.deepEqual(accepted.evidenceProposal.sourceIds, [actual.id]);
  assert.deepEqual(accepted.evidenceProposal.consultedSourceIds, [consulted.id]);
  assert.deepEqual(accepted.copilot.sources, [actual, consulted]);
  // 角标只认话里实际参考、且确实检索到的来源；编造的 ID 和重复项都不算。
  assert.deepEqual(accepted.copilot.citedIds, [actual.id]);
  assert.deepEqual(accepted.tableProposals, []);
  assert.equal(accepted.researchOnly, true);
  const unrelated = { ...parsed, evidenceProposal: { ...parsed.evidenceProposal, candidateId: "b" } };
  assert.equal(finalizeResearch(base, unrelated, request, research).evidenceProposal, undefined);
  const uncited = finalizeResearch(base, { copilot: { sourceIds: ["source-invented"] } }, request, research);
  // 没有话里引用的来源时不出角标，参考源仍然全量带回。
  assert.deepEqual(uncited.copilot.sources, [actual, consulted]);
  assert.equal("citedIds" in uncited.copilot, false);
  const many = new Map(
    Array.from({ length: 12 }, (_, index) => {
      const id = `source-${index}`;
      return [id, { id, url: `https://example.com/${index}` }];
    }),
  );
  const deep = finalizeResearch(
    base,
    {
      copilot: { text: "找到了", sourceIds: ["source-0"] },
      evidenceProposal: { candidateId: "a", criterionId: "x", summary: "边界", sourceIds: ["source-0"] },
    },
    request,
    { responses: [{ status: "ok" }], sources: many },
  );
  assert.equal(deep.copilot.sources.length, 12);
  assert.deepEqual(deep.evidenceProposal.consultedSourceIds, [
    "source-1",
    "source-2",
    "source-3",
    "source-4",
    "source-5",
    "source-6",
    "source-7",
    "source-8",
  ]);
});
