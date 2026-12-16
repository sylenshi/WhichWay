import assert from "node:assert/strict";
import test from "node:test";
import { coldTurn } from "./turns.js";

const personalSummary = "你希望在三月前打磨简历，准备产品实习。";
const quote = "负责产品需求调研与分析";
const url = "https://jobs.example.org/intern";
const env = {
  reasoningEffort: "high",
  chatURL: "https://model.example.org",
  searchKeys: { doubao: "a", yuanbao: "b", zhipu: "c" },
  zhihuAccessSecret: "d",
};

for (const mode of ["search", "draft", "skip", "offline", "private", "fallback"]) {
  test("cold-start Agent can choose one global search before drafting: " + mode, async (t) => {
    const baseURL = "https://model.example.org/v1";
    const agentEnv = { ...env, baseURL, chatURL: baseURL + "/chat/completions", model: "test", apiKey: "test" };
    const calls = [];
    const modelRequests = [];
    const query = "产品实习 招聘要求";
    const text = "岗位涉及产品调研。你更想准备哪类岗位？";
    const shouldSearch = ["search", "draft"].includes(mode);
    t.mock.method(globalThis, "fetch", async (target, options) => {
      const body = JSON.parse(options.body);
      if (new URL(target).origin !== new URL(baseURL).origin) {
        calls.push(new URL(target).hostname);
        assert.equal(body.Query, query);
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
      const toolMessage = body.messages.find(({ role }) => role === "tool");
      const sources = toolMessage ? JSON.parse(toolMessage.content).sources : [];
      const sourceIds = [...(sources || []).map(({ id }) => id), "invented"];
      const output = { copilot: { text, sourceIds } };
      if (mode === "draft" && toolMessage) {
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
        const [{ id }] = JSON.parse(body.messages[1].content).sources;
        return complete({ content: JSON.stringify({ brief: {
          situation: "你正在准备实习。",
          finding: "岗位涉及产品调研。",
          nextStep: "可以整理调研经历。",
          references: [{ sourceId: id, quote }],
        } }) });
      }
      return complete({ content: JSON.stringify(output) });
    });

    const result = await coldTurn(
      {
        revision: "1",
        trigger: { type: "chat", text: mode === "offline" ? "产品实习，不用联网" : "能查一下产品实习的岗位要求吗？" },
        workspace: { formed: false, coldStartTurns: mode === "draft" ? 2 : 1, chat: [] },
      },
      agentEnv, AbortSignal.timeout(3000), {},
    );
    if (mode === "draft") {
      assert.equal(result.foundation.brief.finding, "岗位涉及产品调研。");
      assert.equal(modelRequests.length, 3);
    } else {
      assert.equal(result.foundation, null);
      assert.equal(result.copilot.text, text);
    }
    assert.deepEqual(calls.sort(), shouldSearch ? ["api.wsa.cloud.tencent.com", "open.feedcoopapi.com"] : []);
    assert.equal(Boolean(modelRequests[0].tools?.length), mode !== "offline");
    if (shouldSearch) {
      assert.equal(modelRequests[1].tool_choice, "none");
      assert.deepEqual(result.copilot.sources.map((source) => source.url), [url]);
      assert.deepEqual(result.copilot.citedIds, [result.copilot.sources[0].id]);
    } else {
      assert.equal(result.copilot.citedIds, undefined);
    }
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
              references: input.sources.slice(0, mode === "excess" ? 4 : 3).map(({ id }, index) => ({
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
        workspace: { formed: false, coldStartTurns: mode === "first" ? 1 : 2, chat: [] },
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
      assert.equal(result.foundation.brief.references.length, mode === "limit" ? 3 : 1);
      assert.deepEqual(
        result.copilot.citedIds,
        result.foundation.brief.references.map((ref) => ref.sourceId),
      );
      assert.ok(result.copilot.sources.every((source) => !source.date));
    } else assert.equal(result.foundation.brief, undefined);
  });
}
