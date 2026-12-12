import test from "node:test";
import assert from "node:assert/strict";
import { boardPrompt, canvasSchema, foundationSnapshot, normalizeBoard } from "./index.js";

test("a tradeoff diagram keeps both decision conditions and next steps", () => {
  const board = {
    title: "实习验证窗口",
    layout: "fork",
    focus: { title: "到期复盘是否继续" },
    checks: [{ title: "能否拿到完整任务" }, { title: "本组是否有留用名额" }],
    steps: [
      { when: "两项均有进展", title: "留下", detail: "争取完整交付物。" },
      { when: "关键条件落空", title: "边留边准备离开" },
    ],
  };
  assert.deepEqual(canvasSchema.parse({ ...board, document: "<svg/>" }), board);
  assert.equal(canvasSchema.safeParse({ ...board, steps: [{ title: "留下" }] }).success, false);
  assert.equal(canvasSchema.safeParse({ ...board, layout: "timeline", steps: [{ title: "先核实" }] }).success, true);
});

test("a board document is kept and a bare string is dropped", () => {
  assert.deepEqual(normalizeBoard({ title: "两条路的拉力", document: "<svg id='fork'></svg>" }), {
    title: "两条路的拉力",
    document: "<svg id='fork'></svg>",
  });
  assert.equal(normalizeBoard({ title: "空的", document: "不是标记" }), null);
  assert.equal(normalizeBoard({ title: "", document: "<p>没有标题</p>" }), null);
});

test("a foundation becomes a board snapshot without inventing chat", () => {
  const snapshot = foundationSnapshot({
    title: "先辞还是边找",
    goal: "看清时间线和现金流",
    nodeTitle: "离职时机",
    card: { kind: "choice", question: "观察期设几个月？", explanation: "", options: [] },
    table: {
      candidates: [{ id: "leave", label: "先离职", explanation: "" }],
      criteria: [{ id: "cash", label: "现金流", hardLine: true }],
      cells: [{ candidateId: "leave", criterionId: "cash", summary: "只够两个月", status: "部分满足" }],
    },
  });
  assert.equal(snapshot.title, "先辞还是边找");
  assert.equal(snapshot.formed, true);
  assert.equal(snapshot.candidates[0].label, "先离职");
  assert.deepEqual(snapshot.chat, []);
  assert.equal(snapshot.card.question, "观察期设几个月？");
});

test("the board prompt separates what the page already shows from source notes", () => {
  const prompt = boardPrompt(
    foundationSnapshot({
      title: "先辞还是边找",
      goal: "看清时间线和现金流",
      nodeTitle: "离职时机",
      card: { kind: "choice", question: "观察期设几个月？", explanation: "", options: [] },
      table: {
        candidates: [{ id: "leave", label: "先离职", explanation: "" }],
        criteria: [],
        cells: [],
      },
    }),
  );
  assert.match(prompt, /已经在主页面上/);
  assert.match(prompt, /不要贴原文/);
  assert.match(prompt, /观察期设几个月/);
  assert.match(prompt, /"goal":"看清时间线和现金流"/);
  const payload = JSON.parse(prompt.slice(prompt.indexOf("{")));
  assert.equal(payload.page.title, "先辞还是边找");
  assert.deepEqual(payload.page.stages, ["离职时机"]);
  assert.equal(payload.page.card.question, "观察期设几个月？");
});
