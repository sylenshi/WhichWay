import test from "node:test";
import assert from "node:assert/strict";
import { generateModelJson } from "./model-json.js";
import { modelOutputSchema } from "./schema.js";
import { generateOnce } from "../orchestration/turns.js";
import { createResearch } from "../research/index.js";

const env = {
  model: "step-5",
  apiKey: "test",
  baseURL: "https://model.example/v1",
  tier: "strong",
  reasoningEffort: "high",
};

test("直接请求统一输出下限，兼容纯文本 copilot 并继续校验", async (t) => {
  const bodies = [];
  let copilot = "继续";
  t.mock.method(globalThis, "fetch", async (_, options) => {
    bodies.push(JSON.parse(options.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify({ copilot }) } }] });
  });
  const call = (limit) => generateModelJson(env, "", modelOutputSchema, {}, undefined, limit);
  for (const limit of [undefined, 330, 4096, 6500, 12000]) {
    assert.deepEqual((await call(limit)).copilot, { text: "继续" });
  }
  assert.deepEqual(
    bodies.map((body) => body.max_tokens),
    [4096, 4096, 4096, 6500, 12000],
  );
  assert.ok(bodies.every((body) => !("temperature" in body)));
  copilot = "";
  await assert.rejects(call(), { name: "ZodError" });
});

test("Mastra 实际发出的请求省略温度，保留思考强度和输出下限", async (t) => {
  const bodies = [];
  const research = createResearch({
    secret: "test",
    fetcher: async () => Response.json({ Code: 0, Data: { Items: [] } }),
  });
  for (let i = 0; i < 7; i++) await research.tools.global_search.execute({ query: "查询" + i });
  t.mock.method(globalThis, "fetch", async (_, options) => {
    bodies.push(JSON.parse(options.body));
    if (bodies.length === 1) {
      const call = {
        id: "lookup",
        type: "function",
        function: { name: "global_search", arguments: JSON.stringify({ query: "最后一次" }) },
      };
      return Response.json({
        id: "test",
        model: env.model,
        created: 1,
        choices: [
          { index: 0, message: { role: "assistant", content: null, tool_calls: [call] }, finish_reason: "tool_calls" },
        ],
      });
    }
    const content = JSON.stringify({ copilot: { text: "继续" } });
    return Response.json({
      id: "test",
      model: env.model,
      created: 1,
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    });
  });
  await generateOnce(
    { revision: "1", workspace: { formed: true }, trigger: { type: "chat", text: "比较" } },
    env,
    "",
    AbortSignal.timeout(5000),
    undefined,
    research,
  );
  assert.equal(bodies.length, 2);
  assert.equal(research.exhausted, true);
  assert.equal(bodies[1].tool_choice, "none");
  for (const body of bodies) {
    assert.equal(body.max_tokens, 4096);
    assert.equal(body.reasoning_effort, "high");
    assert.ok(!("temperature" in body));
  }
});
