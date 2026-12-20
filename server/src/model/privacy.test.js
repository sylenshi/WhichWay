import test from "node:test";
import assert from "node:assert/strict";
import { withPrivateMemory, publicQuery, redactPersonal } from "./privacy.js";
import { requestSchema } from "./schema.js";
import { supportedResumeEntries } from "../resume/parse.js";
import { createResearch } from "../research/index.js";
import { compareMemory, coldTurn, summaryTurn } from "../orchestration/turns.js";

const text = "只考虑从文一西路出发的岗位";
const workspace = { memoryContext: { revision: 1, entries: [{ section: "偏好", text }] } };
const request = { workspace, trigger: { type: "chat", text: "求职" }, revision: "5" };

test("编排校验画像长度，剥离来源与简历原文", () => {
  const dirty = { ...workspace.memoryContext.entries[0], origin: "resume", evidence: "不能发送" };
  const parse = (entries) =>
    requestSchema.safeParse({ ...request, workspace: { memoryContext: { revision: 1, entries } } });
  assert.deepEqual(parse([dirty]).data.workspace, workspace);
  assert.equal(parse(Array(5).fill({ ...dirty, text: "一".repeat(1800) })).success, false);
  assert.equal(parse([{ ...dirty, section: "非法" }]).success, false);
});

test("检索工具和计划检索不外发私人原句，隔离并行请求", async () => {
  let calls = 0;
  const research = createResearch({
    secret: "fake",
    keys: { doubao: "mock" },
    signal: AbortSignal.timeout(2000),
    fetcher: async () => {
      calls++;
      return Response.json({});
    },
  });
  await Promise.all([
    withPrivateMemory(request, async () => {
      await research.executePlan([{ tool: "global_search", query: text }]);
      await research.tools.zhihu_search.execute({ query: text });
      await research.tools.explore_zhihu_question.execute({ topic: "手机号13800000000" });
      assert.equal(publicQuery("招聘 " + text), false);
      assert.equal(publicQuery("上海 校招 公告"), true);
    }),
    withPrivateMemory({ workspace: {} }, async () => {
      await Promise.resolve();
      assert.equal(publicQuery(text), true);
    }),
  ]);
  assert.equal(calls, 0);
});

test("简历先脱敏，核对原句、日期、数字和单位", () => {
  const raw = "姓名：测试者\n138 0000 0000\nmail@example.com\n110101199001011234\n2024年等待降低25%";
  assert.doesNotMatch(redactPersonal(raw), /测试者|138|mail|110101/);
  const evidence = "2024年等待降低25%";
  const items = supportedResumeEntries(
    raw,
    ["2023年等待降低25%", "降低50%", "降低25分钟", "降低25%"].map((value) => ({
      section: "项目",
      text: value,
      evidence,
    })),
  );
  assert.deepEqual(
    items.map((item) => !!item.warning),
    [true, true, true, false],
  );
});

test("开场和总结都读取筛选结果，语义查重仅返回有效配对", async (t) => {
  const prompts = [];
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    const { messages } = JSON.parse(body);
    prompts.push(JSON.parse(messages[1].content));
    const output =
      prompts.length === 3
        ? {
            matches: [
              { candidate: 1, against: 0, relation: "相近" },
              { candidate: 1, against: 1, relation: "冲突" },
              { candidate: 8, against: 0, relation: "冲突" },
            ],
          }
        : { copilot: { text: "准备中" }, foundation: null };
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] });
  });
  const env = { tier: "standard", chatURL: "https://model.example.org" };
  const signal = AbortSignal.timeout(3000);
  await coldTurn(request, env, signal, {});
  await summaryTurn({ ...request, trigger: { type: "summary" } }, env, signal, {});
  for (const input of prompts.slice(0, 2)) assert.deepEqual(input.memoryContext, workspace.memoryContext);
  const result = await compareMemory(
    { revision: "1", trigger: { existing: ["在家工作"], candidates: ["远程办公"] } },
    env,
    signal,
  );
  assert.deepEqual(result.matches, [{ candidate: 1, against: 0, relation: "相近" }]);
});
