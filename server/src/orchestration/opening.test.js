import assert from "node:assert/strict";
import test from "node:test";
import { coldTurn } from "./turns.js";

const personalSummary = "你希望在三月前打磨简历，准备产品实习。";
const quote = "负责产品需求调研与分析";
const url = "https://jobs.example.org/intern";
const env = {
  reasoningEffort: "high",
  chatURL: "https://model.example.org",
  searchKeys: { doubao: "a", yuanbao: "b", stepfun: "c" },
  zhihuAccessSecret: "d",
};

test("a short second reply keeps the internship context and cannot open a draft", async (t) => {
  const chat = [
    { who: "you", text: "我在考虑要不要从腾讯的实习离职，以及下一段实习做什么" },
    { who: "ai", text: "你更想先聊去留，还是下一段的方向？" },
    { who: "you", text: "下一段的方向" },
  ];
  const text = "先看看你想换的是工作内容还是负责的范围。最近哪件事你还想继续做？";
  let messages;
  t.mock.method(globalThis, "fetch", async (_, options) => {
    messages = JSON.parse(options.body).messages;
    const output = {
      copilot: { text },
      foundation: {
        title: "下一段实习",
        goal: "找到方向",
        table: {
          candidates: [{ id: "a", label: "产品", explanation: "产品实习" }],
          criteria: [{ id: "b", label: "职责", hardLine: false }],
          cells: [],
        },
      },
    };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  const result = await coldTurn(
    { revision: "2", trigger: { type: "chat", text: chat.at(-1).text }, workspace: { formed: false, chat } },
    { ...env, searchKeys: {} }, AbortSignal.timeout(2000), {},
  );
  assert.deepEqual(JSON.parse(messages[1].content).chat, chat);
  assert.match(messages[0].content, /决策顾问/);
  assert.equal(result.copilot.text, text);
  assert.equal(result.foundation, null);
});

test("early searches get separate citation budgets and never need a second tool step", async (t) => {
  const baseURL = "https://model.example.org/v1";
  const agentEnv = { ...env, baseURL, chatURL: baseURL + "/chat/completions", model: "test", apiKey: "test" };
  const requests = [];
  const workspace = { formed: false, chat: [], sources: [] };
  const cited = new Set();
  let round = 0;
  t.mock.method(globalThis, "fetch", async (target, options) => {
    const body = JSON.parse(options.body);
    if (new URL(target).origin !== new URL(baseURL).origin) {
      const rows = Array.from({ length: 8 }, (_, i) => ({
        Title: "岗位说明", Url: url + "/" + round + "/" + i, Summary: quote,
      }));
      return Response.json(body.Count ? { Result: { WebResults: rows } } : { Response: { Pages: [] } });
    }
    requests.push(body);
    if (body.tools) return Response.json({
      id: "agent", model: "test", created: 1,
      choices: [{ index: 0, finish_reason: "tool_calls", message: {
        role: "assistant", content: null, tool_calls: [{
          id: "call", type: "function", function: { name: "global_search", arguments: JSON.stringify({
            query: round === 1 ? "实习方向" : "产品实习 招聘要求",
          }) },
        }],
      } }],
    });
    const { publicResearch } = JSON.parse(body.messages[1].content);
    const ids = publicResearch.sources.map(({ id }) => id);
    const copilot = { text: "可以先看岗位职责。", sourceIds: ["fake", ids[0], ...ids] };
    return Response.json({ choices: [{ message: { content: JSON.stringify({ copilot }) } }] });
  });
  for (const text of ["下一段实习做些什么？", "那产品实习的要求呢？"]) {
    round++;
    workspace.chat.push({ who: "you", text });
    const result = await coldTurn(
      { revision: String(round), trigger: { type: "chat", text }, workspace },
      agentEnv, AbortSignal.timeout(3000), {},
    );
    assert.equal(result.copilot.citedIds.length, 5);
    assert.equal(result.copilot.citedIds.includes("fake"), false);
    workspace.sources.push(...result.copilot.sources);
    result.copilot.citedIds.forEach((id) => cited.add(id));
  }
  assert.equal(cited.size, 10);
  assert.deepEqual(requests.map((r) => r.tool_choice), ["required", undefined, "required", undefined]);
});

for (const mode of ["search", "normalized", "draft", "skip", "offline", "private", "fallback"]) {
  test("cold-start Agent can choose one global search before drafting: " + mode, async (t) => {
    const baseURL = "https://model.example.org/v1";
    const agentEnv = { ...env, baseURL, chatURL: baseURL + "/chat/completions", model: "test", apiKey: "test" };
    const calls = [];
    const modelRequests = [];
    const query = "产品实习 招聘要求";
    const text = mode === "draft" ? "岗位涉及产品调研，可以先梳理一次调研经历。" : "岗位涉及产品调研。你更想准备哪类岗位？";
    const shouldSearch = ["search", "draft"].includes(mode);
    t.mock.method(globalThis, "fetch", async (target, options) => {
      const body = JSON.parse(options.body);
      if (new URL(target).origin !== new URL(baseURL).origin) {
        calls.push(new URL(target).hostname);
        assert.equal(body.Query, query);
        if (mode === "draft") {
          const rows = Array.from({ length: 8 }, (_, i) => ({ Title: "岗位要求", Url: url + "/" + i, Summary: quote }));
          return Response.json(body.Count ? { Result: { WebResults: rows } } : { Response: { Pages: [] } });
        }
        return body.Count
          ? Response.json({ Result: { WebResults: [{ Title: "岗位要求", Url: url, Summary: quote }] } })
          : Response.json({ Response: { Pages: [{ title: "岗位要求", url, passage: quote }] } });
      }
      modelRequests.push(body);
      const tools = body.tools?.map((tool) => tool.function.name) || [];
      const complete = (message, finish_reason = "stop") => Response.json({
        id: "cold-start", model: agentEnv.model, created: 1,
        choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason }],
      });
      if (mode === "fallback" && tools.length) return new Response(null, { status: 400 });
      if ((shouldSearch || mode === "private") && modelRequests.length === 1) {
        assert.deepEqual(tools, ["global_search"]);
        return complete({
          content: null,
          tool_calls: [{
            id: "opening-search", type: "function",
            function: { name: "global_search", arguments: JSON.stringify({ query: mode === "private" ? "手机号13800000000" : query }) },
          }],
        }, "tool_calls");
      }
      if (mode === "normalized") return complete({ content: "```json\n" + JSON.stringify({ copilot: text }) + "\n```" });
      const toolMessage = !tools.length && JSON.parse(body.messages[1].content).publicResearch;
      const sources = toolMessage?.sources || [];
      const sourceIds = [...(sources || []).map(({ id }) => id), "invented"];
      const output = { copilot: { text, sourceIds } };
      if (mode === "draft" && toolMessage) {
        output.copilot.sourceIds = sources.slice(-2).map(({ id }) => id);
        output.foundation = {
          title: "产品实习",
          goal: "拿到产品实习",
          personalSummary,
          publicQuery: query,
          table: {
            candidates: [{ id: "a", label: "简历", explanation: "打磨" }],
            criteria: [{ id: "b", label: "进度", hardLine: false }],
            cells: [],
          },
        };
      } else if (mode === "draft") {
        const candidates = JSON.parse(body.messages[1].content).sources;
        return complete({ content: JSON.stringify({ brief: {
          situation: "你正在准备实习。",
          finding: "岗位涉及产品调研。",
          nextStep: "可以整理调研经历。",
          references: candidates.map(({ id }) => ({ sourceId: id, quote })),
        } }) });
      }
      return complete({ content: JSON.stringify(output) });
    });

    const result = await coldTurn(
      {
        revision: "1",
        trigger: { type: "chat", text: mode === "offline" ? "产品实习，不用联网" : "我想做产品实习，怎么准备？" },
        workspace: { formed: false, coldStartTurns: mode === "draft" ? 3 : 1, chat: [] },
      },
      agentEnv, AbortSignal.timeout(3000), {},
    );
    if (mode === "draft") {
      assert.equal(result.copilot.text, text);
      assert.equal(result.foundation.brief.finding, "岗位涉及产品调研。");
      assert.equal(modelRequests.length, 3);
    } else {
      assert.equal(result.foundation, null);
      assert.equal(result.copilot.text, text);
    }
    assert.deepEqual(calls.sort(), shouldSearch ? ["api.wsa.cloud.tencent.com", "open.feedcoopapi.com"] : []);
    assert.equal(Boolean(modelRequests[0].tools?.length), mode !== "offline");
    if (shouldSearch) {
      if (mode === "search") assert.equal(modelRequests[0].tool_choice, "required");
      assert.equal(modelRequests[1].tools, undefined);
      assert.equal(modelRequests[1].response_format.type, "json_object");
      if (mode === "draft") {
        const ids = result.copilot.sources.map(({ id }) => id);
        assert.equal(ids.length, 8);
        assert.deepEqual(result.copilot.citedIds, [...ids.slice(-2), ...ids.slice(0, 3)]);
        assert.equal(result.foundation.brief.references.length, 5);
      } else {
        assert.deepEqual(result.copilot.sources.map((source) => source.url), [url]);
        assert.deepEqual(result.copilot.citedIds, [result.copilot.sources[0].id]);
      }
    } else {
      assert.equal(result.copilot.citedIds, undefined);
    }
    if (mode === "normalized") assert.equal(modelRequests.length, 1);
    if (mode === "fallback") assert.equal(modelRequests[1].tools, undefined);
  });
}

for (const mode of [
  "ok",
  "single",
  "stream",
  "offline",
  "limit",
  "invalid",
  "duplicate",
  "mismatch",
  "unknown",
  "excess",
  "unavailable",
  "private",
  "first",
]) {
  test("opening research and first card handoff " + mode, async (t) => {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (target, options) => {
      const body = JSON.parse(options.body);
      if (target !== env.chatURL) {
        calls.push(target.hostname);
        assert.equal(body.Query, "产品实习 招聘要求");
        if (mode === "unavailable") throw Error("offline");
        if (["limit", "duplicate", "unknown", "excess"].includes(mode)) {
          const items = Array.from({ length: body.Count || body.Cnt }, (_, i) => ({
            title: "岗位要求",
            url: url + "/" + target.hostname + "/" + i,
            passage: quote,
          }));
          return body.Count
            ? Response.json({
                Result: {
                  WebResults: items.map((item) => ({
                    Title: item.title,
                    Url: item.url,
                    Summary: item.passage,
                    PublishTime: "1970-01-01",
                  })),
                },
              })
            : Response.json({ Response: { Pages: items } });
        }
        if (body.Count)
          return Response.json({
            Result: {
              WebResults: [{ Title: "岗位要求", Url: url, Summary: mode === "mismatch" ? "日常实习" + quote : quote }],
            },
          });
        return Response.json({
          Response: { Pages: [{ title: "岗位要求", url, passage: mode === "mismatch" ? "日常实习" + quote : quote }] },
        });
      }
      const input = JSON.parse(body.messages[1].content);
      assert.equal(body.reasoning_effort, input.sources ? "low" : "high");
      const output = input.sources
        ? {
            brief: {
              situation: "你正在准备实习。",
              finding: "岗位涉及用户调研。",
              nextStep: "可梳理调研经历。",
              references: input.sources.slice(0, mode === "excess" ? 6 : 5).map(({ id }, index) => ({
                quote: mode === "invalid" ? "没有出现在检索摘要里的内容" : quote,
                sourceId: mode === "duplicate" ? input.sources[0].id : mode === "unknown" && index ? "fake" : id,
              })),
            },
          }
        : {
            copilot: { text: "你的目标是什么？" },
            foundation: {
              title: "暑期实习",
              goal: "拿到产品实习",
              personalSummary: mode === "mismatch" ? "暑期实习" : personalSummary,
              firstFact:
                mode === "stream"
                  ? { focus: "实习时长", question: "你能连续实习几个月？", explanation: "对照岗位要求。" }
                  : undefined,
              publicQuery: mode === "private" ? "手机号13800000000" : "产品实习 招聘要求",
              table: {
                candidates: [{ id: "a", label: "简历", explanation: "打磨" }],
                criteria: [{ id: "b", label: "进度", hardLine: false }],
                cells: [],
              },
            },
          };
      if (mode === "single" && input.sources) output.brief.references = output.brief.references[0];
      return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
    });
    let preview;
    const result = await coldTurn(
      {
        revision: "2",
        trigger: { type: "chat", text: mode === "offline" ? "产品实习，不用联网" : "产品实习" },
        workspace: { formed: false, coldStartTurns: mode === "first" ? 1 : 3, chat: [] },
      },
      env,
      AbortSignal.timeout(2000),
      {},
      undefined,
      mode === "stream"
        ? (draft) => {
            preview = draft;
            assert.equal(calls.length, 0);
          }
        : undefined,
    );
    assert.deepEqual(
      calls.sort(),
      ["private", "first", "offline"].includes(mode) ? [] : ["api.wsa.cloud.tencent.com", "open.feedcoopapi.com"],
    );
    if (mode === "first") return assert.equal(result.foundation, null);
    assert.equal(result.foundation.personalSummary, mode === "mismatch" ? "暑期实习" : personalSummary);
    if (mode === "stream") {
      assert.equal(preview.foundation.instantCard, true);
      assert.equal(preview.foundation.card.kind, "cloze-set");
      assert.equal(preview.foundation.card.questions[0].question, "你能连续实习几个月？");
      assert.equal(preview.foundation.brief, undefined);
      assert.ok(result.foundation.brief);
      return;
    }
    assert.equal(result.foundation.card, null);
    assert.equal(result.foundation.publicQuery, undefined);
    if (mode === "ok" || mode === "limit" || mode === "single") {
      assert.equal(result.copilot.sources.length, mode === "limit" ? 10 : 1);
      assert.equal(result.foundation.brief.references.length, mode === "limit" ? 5 : 1);
      assert.deepEqual(
        result.copilot.citedIds,
        result.foundation.brief.references.map((ref) => ref.sourceId),
      );
      assert.ok(result.copilot.sources.every((source) => !source.date));
    } else assert.equal(result.foundation.brief, undefined);
  });
}
