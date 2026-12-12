import test from "node:test";
import assert from "node:assert/strict";
import { expertCategories, experts, formatExpertKernel, parseSavedExpertNames } from "../../../shared/experts.mjs";
import { requestSchema } from "../model/schema.js";
import { expertTeamGuidance, fallbackSelectExperts, runExpertConsultation } from "./consult.js";

test("all fifty experts define distinct, structured kernels across six categories", () => {
  assert.equal(experts.length, 50);
  assert.equal(new Set(experts.map(({ name }) => name)).size, 50);
  assert.equal(new Set(experts.map(({ kernel }) => kernel.perspective)).size, 50);
  assert.deepEqual(
    expertCategories.map((category) => experts.filter((expert) => expert.category === category).length),
    [8, 8, 9, 8, 9, 8],
  );
  for (const expert of experts) {
    assert.ok(expert.kernel?.perspective?.length > 10, expert.name);
    assert.ok(expert.kernel.focusCriteria.length >= 3, expert.name);
    assert.ok(expert.kernel.blindSpots.length >= 2, expert.name);
    assert.ok(expert.kernel.verificationFocus.length > 10, expert.name);
    const formatted = formatExpertKernel(expert);
    assert.match(formatted, new RegExp(expert.name));
    assert.match(formatted, /必查维度/);
    assert.match(formatted, /常查盲区/);
  }
});

test("all fifty experts can be saved and passed to the consultation request", () => {
  const team = experts.map(({ name }) => name);
  assert.deepEqual(parseSavedExpertNames(JSON.stringify(team)), team);
  const request = requestSchema.parse({
    revision: "1",
    trigger: { type: "chat", text: "帮我会诊" },
    workspace: { formed: true, expertConsultation: true, expertTeam: team },
  });
  assert.deepEqual(request.workspace.expertTeam, team);
});

test("routing finds the new specialists for six distinct needs", () => {
  for (const [text, name] of [
    ["我需要训练工作汇报、结构化表达和公开演讲", "表达与汇报教练"],
    ["实习转正评审什么时候开始？留用名额和转正考核怎么确认", "实习转正顾问"],
    ["秋招排期怎么做？提前批和秋招补录怎么安排", "秋招节奏顾问"],
    ["新岗位的直属经理怎么了解？想判断团队文化和重组风险", "组织与直属经理评估顾问"],
    ["想比较考研、保研和调剂的路径", "国内读研路径顾问"],
    ["我想找桥接岗位，比较转行路径和过渡岗位", "转行桥接岗位顾问"],
  ]) {
    const picked = fallbackSelectExperts({}, { text });
    assert.ok(
      picked.some((expert) => expert.name === name),
      name,
    );
    assert.ok(picked.length >= 2 && picked.length <= 3);
  }
});

test("parseSavedExpertNames deduplicates valid individual experts and drops legacy teams or garbage", () => {
  assert.deepEqual(
    parseSavedExpertNames(
      JSON.stringify(["职业规划师", "求职决策专家团", "不存在的专家", "职业规划师", "Offer 与薪酬顾问"]),
    ),
    ["职业规划师", "Offer 与薪酬顾问"],
  );
  assert.deepEqual(parseSavedExpertNames("not-json"), []);
});

test("fallbackSelectExperts prioritizes the user team and supplements to at least two complementary experts", () => {
  const withTeam = fallbackSelectExperts(
    {
      title: "Offer 选择",
      goal: "在两个互联网产品 Offer 里权衡总包和成长",
      expertTeam: ["Offer 与薪酬顾问", "职业规划师"],
    },
    { text: "这两个 Offer 怎么选？" },
  );
  assert.ok(withTeam.length >= 2 && withTeam.length <= 3);
  assert.ok(withTeam.some(({ name }) => name === "Offer 与薪酬顾问"));
  assert.ok(withTeam.some(({ name }) => name === "职业规划师"));

  const singleTeam = fallbackSelectExperts(
    {
      title: "论文选题",
      goal: "确定毕业论文题目和数据方案",
      expertTeam: ["科研方向顾问"],
    },
    { text: "哪个选题数据更好拿？" },
  );
  assert.ok(singleTeam.length >= 2);
  assert.equal(singleTeam[0].name, "科研方向顾问");

  const emptyTeam = fallbackSelectExperts(
    {
      title: "港新留学",
      goal: "比较香港和新加坡硕士学费与去向",
      expertTeam: [],
    },
    { text: "这两个学校怎么比？" },
  );
  assert.ok(emptyTeam.length >= 2);
  assert.equal(emptyTeam[0].name, "升学规划顾问");
});

test("runExpertConsultation short-circuits when disabled and expertTeamGuidance reflects active consultation", async () => {
  const off = await runExpertConsultation({
    workspace: { formed: true, expertConsultation: false },
    trigger: { type: "chat", text: "你好" },
  });
  assert.deepEqual(off, []);
  assert.equal(expertTeamGuidance({ expertConsultation: false }), "");
  const guidance = expertTeamGuidance({
    expertConsultation: true,
    title: "实习去留",
    expertTeam: ["实习实践顾问", "职业规划师"],
  });
  assert.match(guidance, /专家会诊/);
  assert.match(guidance, /实习实践顾问/);
});
